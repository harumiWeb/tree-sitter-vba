import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  approve,
  compareBlobs,
  compareSchema,
  difference,
  git,
  schema,
  run,
} from "../scripts/cst-contract-diff.mjs";
import {
  assertFresh,
  assertQueryDrift,
  byteAt,
  candidates,
  captureMultiset,
  compareContractFiles,
  compareObservations,
  parseCLI,
  positionedNodes,
} from "../scripts/check-cst-contract.mjs";

const node = {
  type: "call",
  named: true,
  fields: {
    callee: { required: true, multiple: false, types: [{ type: "identifier", named: true }] },
  },
};
const base = [node, { type: "identifier", named: true }];
const copy = (value) => structuredClone(value);
const changes = [
  ["node deletion", (a) => a.pop(), "schema-node"],
  ["field deletion", (a) => delete a[0].fields.callee, "schema-field"],
  ["required loosening", (a) => (a[0].fields.callee.required = false), "schema-required"],
  ["required tightening", (a) => (a[0].fields.callee.required = false), "schema-required", true],
  ["multiple expansion", (a) => (a[0].fields.callee.multiple = true), "schema-multiple"],
  [
    "type expansion",
    (a) => a[0].fields.callee.types.push({ type: "member", named: true }),
    "schema-types",
  ],
  ["type replacement", (a) => (a[0].fields.callee.types[0].type = "member"), "schema-types"],
  ["named change", (a) => (a[1].named = false), "schema-node"],
  ["children ownership", (a) => (a[0].children = copy(a[0].fields.callee)), "schema-children"],
  [
    "supertype addition",
    (a) => (a[1].subtypes = [{ type: "member", named: true }]),
    "schema-subtypes",
  ],
  ["root marker", (a) => (a[0].root = true), "schema-root"],
  ["extra marker", (a) => (a[1].extra = true), "schema-extra"],
];
for (const [label, mutate, kind, reverse] of changes)
  test(`blocks ${label}`, () => {
    const a = copy(base);
    mutate(a);
    const diffs = reverse ? compareSchema(a, base, "vba") : compareSchema(base, a, "vba");
    assert.ok(diffs.some((d) => d.kind === kind && d.classification === "breaking-candidate"));
    assert.equal(
      approve(
        { base: "a", input_digest: "b", diffs },
        { base: null, input_digest: null, entries: [] },
      ),
      1,
    );
  });
test("pure nodes and optional fields are additive, required fields are reviewed", () => {
  const a = copy(base);
  a.push({ type: "new", named: true });
  a[0].fields.optional = { ...copy(node.fields.callee), required: false };
  assert.ok(compareSchema(base, a, "vb6").every((d) => d.classification === "additive"));
  a[0].fields.optional.required = true;
  assert.ok(compareSchema(base, a, "vb6").some((d) => d.classification !== "additive"));
});
test("type/schema order is noise; runtime child order and position are not", () => {
  const a = copy(base);
  a[0].fields.callee.types.push({ type: "member", named: true });
  const b = copy(a).reverse();
  b[1].fields.callee.types.reverse();
  assert.deepEqual(compareSchema(a, b, "vba"), []);
  assert.ok(
    compareObservations(
      { "vba/a": { cst: "parent\n childA\n childB" } },
      { "vba/a": { cst: "parent\n childB\n childA" } },
    ).length,
  );
  assert.ok(
    compareObservations(
      { "vba/a": { cst: "0:0 - 1:0 child" } },
      { "vba/a": { cst: "0:1 - 1:0 child" } },
    ).length,
  );
});
test("schema unchanged capture rename/duplicate removal is observed", () => {
  assert.deepEqual(compareSchema(base, base, "vba"), []);
  const before = { "vba/a": { captures: [{ name: "function.call" }, { name: "function.call" }] } };
  for (const after of [
    { "vba/a": { captures: [{ name: "function.invocation" }] } },
    { "vba/a": { captures: [{ name: "function.call" }] } },
  ])
    assert.equal(compareObservations(before, after)[0].kind, "runtime-captures");
});
test("fixture deletion and rewritten expectations leave base runtime evidence", () => {
  const before = { "vba/normal": { candidates: { declarations: ["Old"] } } };
  assert.ok(compareObservations(before, {}).length);
  assert.ok(
    compareObservations(before, { "vba/normal": { candidates: { declarations: ["New"] } } }).length,
  );
});
test("exact approvals only: stale, wildcard, duplicate, unused and expired fail", () => {
  const diff = difference("capture", "vba", ["normal"], "a", "b");
  const report = { base: "a", input_digest: "b", diffs: [diff] };
  const entry = {
    id: diff.id,
    reason: "Intentional repair",
    migration: "Use b",
    expires: "2030-01-01",
  };
  const manifest = { base: "a", input_digest: "b", entries: [entry] };
  assert.equal(approve(report, manifest, "2026-12-10"), 0);
  for (const patch of [
    { base: "stale" },
    { input_digest: "stale" },
    { entries: [{ ...entry, id: "*" }] },
    { entries: [{ ...entry, id: "0".repeat(64) }] },
    { entries: [entry, entry] },
    { entries: [{ ...entry, expires: "2000-01-01" }] },
    { entries: [{ ...entry, node: "call" }] },
  ])
    assert.throws(() => approve(report, { ...manifest, ...patch }, "2026-12-10"));
  const modified = { ...report, diffs: [difference("capture", "vba", ["normal"], "a", "c")] };
  assert.throws(() => approve(modified, manifest, "2026-12-10"), /Unused/);
});
test("reject malformed schema and generation freshness mismatch", () => {
  for (const value of [
    null,
    [],
    {},
    [{ type: "x", named: "yes" }],
    [node, node],
    [{ ...node, surprise: true }],
    [{ ...node, fields: { x: { required: true, types: [] } } }],
  ])
    assert.throws(() => schema(value));
  assertFresh(Buffer.from("same\n"), Buffer.from("same\n"), "fixture");
  assert.throws(
    () => assertFresh(Buffer.from("tracked"), Buffer.from("generated"), "fixture"),
    /freshness/,
  );
});
test("empty tree, parse failure, query/spawn errors cannot become empty success", () => {
  assert.throws(() => parseCLI({ status: 0, stdout: "", stderr: "" }, false), /Empty/);
  assert.throws(() =>
    parseCLI({ status: 1, stdout: "0:0 - 1:0 source_file\n", stderr: "failure" }, false),
  );
  assert.throws(
    () => parseCLI({ status: null, error: new Error("spawn"), stdout: "" }, false),
    /spawn/,
  );
  assert.throws(() => run("this-cst-executable-does-not-exist", []), /ENOENT/);
  assert.throws(
    () =>
      run(process.execPath, [
        "-e",
        "process.stderr.write('Query compilation failed');process.exit(1)",
      ]),
    /Query compilation failed/,
  );
});
test("position adapter handles Unicode/CRLF and capture multisets retain duplicates", () => {
  const source = "' 日本😀\r\nSub Probe()\r\nEnd Sub\r\n";
  assert.equal(byteAt(source, 1, 4), Buffer.byteLength("' 日本😀\r\nSub "));
  const cst =
    "0:0 - 3:0    source_file\n1:0 - 2:7      sub_declaration\n1:4 - 1:9        name: identifier `Probe`\n";
  const nodes = positionedNodes(cst, source);
  assert.equal(nodes[2].parent, 1);
  const row = "    capture: 0 - function, start: (1, 4), end: (1, 9), text: `Probe`\n";
  const header = "fixture.bas\n  pattern: 0\n";
  const caps = captureMultiset(header + row + row, source, nodes, "fixture.bas");
  assert.equal(caps.length, 2);
  assert.deepEqual(caps[0], caps[1]);
  assert.equal(caps[0].type, "identifier");
  assert.throws(() => captureMultiset(" capture: unsupported", source, nodes));
  assert.throws(() => captureMultiset(header + row, source, [], "fixture.bas"));
});
test("explicit VB6 query entrypoint has only approved VBA-only omission", () =>
  assertQueryDrift(resolve(".")));
test("schema comparator works without generation/dependencies from fixed Git blobs; invalid/missing base fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "cst-git-"));
  try {
    git(dir, "init");
    git(dir, "config", "user.email", "test@example.invalid");
    git(dir, "config", "user.name", "Contract test");
    for (const d of ["vba", "vb6"]) {
      mkdirSync(join(dir, d, "src"), { recursive: true });
      writeFileSync(join(dir, d, "src/node-types.json"), JSON.stringify(base));
    }
    git(dir, "add", ".");
    git(dir, "commit", "-m", "base");
    const sha = git(dir, "rev-parse", "HEAD").trim();
    assert.deepEqual(compareBlobs(dir, sha, sha).diffs, []);
    const cli = (...args) =>
      spawnSync(
        process.execPath,
        [resolve("scripts/cst-contract-diff.mjs"), "--repo", dir, ...args],
        { encoding: "utf8", shell: false },
      );
    const clean = cli("--base", sha, "--head", sha);
    assert.equal(clean.status, 0);
    assert.equal(JSON.parse(clean.stdout).exit_status, 0);
    const missing = cli("--head", sha);
    assert.equal(missing.status, 2);
    assert.equal(JSON.parse(missing.stdout).exit_status, 2);
    assert.throws(() => compareBlobs(dir, undefined, sha), /explicit full/);
    assert.throws(() => compareBlobs(dir, "0".repeat(40), sha));
    mkdirSync(join(dir, "test/contracts"), { recursive: true });
    writeFileSync(join(dir, "test/contracts/input.bas"), "Sub Original()\nEnd Sub\n");
    writeFileSync(join(dir, "test/contracts/expected.json"), JSON.stringify({ name: "Original" }));
    git(dir, "add", ".");
    git(dir, "commit", "-m", "fixture base");
    const fixtureBase = git(dir, "rev-parse", "HEAD").trim();
    writeFileSync(join(dir, "test/contracts/expected.json"), JSON.stringify({ name: "Rewrite" }));
    git(dir, "rm", "test/contracts/input.bas");
    git(dir, "add", ".");
    git(dir, "commit", "-m", "delete fixture and rewrite expectation");
    const coverage = compareContractFiles(dir, fixtureBase, git(dir, "rev-parse", "HEAD").trim());
    assert.equal(coverage.length, 2);
    assert.ok(coverage.every((d) => d.classification === "review" && d.before !== null));
    assert.ok(coverage.some((d) => d.after === null));
    writeFileSync(join(dir, "vba/src/node-types.json"), "invalid");
    git(dir, "add", ".");
    git(dir, "commit", "-m", "invalid");
    assert.throws(() => compareBlobs(dir, sha, git(dir, "rev-parse", "HEAD").trim()));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
