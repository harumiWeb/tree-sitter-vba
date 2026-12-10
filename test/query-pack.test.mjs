import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { groupedMatches, flatCaptures, groupMultiset, queryShapes } from "./query-pack/adapter.mjs";
import { observePack, registryResources } from "./query-pack/runtime.mjs";
import { comparePack, canonicalPackArchive } from "../scripts/check-query-pack.mjs";
import { loadQueryResources } from "../examples/code-intelligence/consumer.mjs";
import { approve, digest, json, run } from "../scripts/cst-contract-diff.mjs";
import { parseCLI, positionedNodes } from "../scripts/check-cst-contract.mjs";
import { benchmark } from "../scripts/benchmark-extraction.mjs";
const root = resolve(import.meta.dirname, "..");
const source = "Sub A()\nEnd Sub\n",
  path = "example.bas";
const nodes = [
  { type: "sub_declaration", start: 0, end: 15, parent: null, field: null },
  { type: "identifier", field: "name", start: 4, end: 5, parent: 0 },
];
const query = "(sub_declaration name: (identifier) @symbol.name) @symbol.sub";
const output =
  "example.bas\n  pattern: 0\n    capture: symbol.sub, start: (0, 0), end: (1, 7)\n    capture: 0 - symbol.name, start: (0, 4), end: (0, 5), text: `A`\n";
const result = { status: 0, signal: null, error: null, stdout: output, stderr: "" };
const group = () => groupedMatches(result, source, nodes, path, query);
test("group adapter preserves duplicates and ignores capture/pattern emission order", () => {
  const g = group();
  assert.equal(g[0].root.type, "sub_declaration");
  assert.equal(groupMultiset([...g, ...g]).length, 2);
  const swapped = { ...g[0], captures: g[0].captures.slice().reverse(), pattern: 123 };
  assert.deepEqual(groupMultiset([swapped]), groupMultiset(g));
});
test("flat multiset equality cannot conceal a changed group partition", () => {
  const g = group(),
    captures = g[0].captures;
  const a = [...g, ...g],
    b = [
      { ...g[0], captures: [captures[0], captures[0]] },
      { ...g[0], captures: [captures[1], captures[1]] },
    ];
  assert.deepEqual(flatCaptures(a), flatCaptures(b));
  assert.notDeepEqual(groupMultiset(a), groupMultiset(b));
  const before = {
    observations: { "vba/x": { captures: flatCaptures(a), groups: groupMultiset(a) } },
  };
  const after = {
    observations: { "vba/x": { captures: flatCaptures(b), groups: groupMultiset(b) } },
  };
  assert.deepEqual(
    comparePack(before, after).map((d) => d.kind),
    ["query-pack-groups"],
  );
});
test("registry/resource/vocabulary additions and removals always require review", () => {
  const before = { registry: null, resources: { "queries/tags.scm": "old" }, observations: {} };
  const after = {
    registry: { format_version: 1 },
    resources: { "queries/tags.scm": "new", "queries/calls.scm": "hash" },
    vocabulary: { calls: ["call.site"] },
    observations: {},
  };
  for (const diffs of [comparePack(before, after), comparePack(after, before)]) {
    assert.ok(diffs.some((d) => d.kind === "query-pack-registry"));
    assert.ok(diffs.some((d) => d.kind === "query-pack-resources"));
    assert.ok(diffs.some((d) => d.kind === "query-pack-vocabulary"));
    assert.ok(diffs.every((d) => d.classification === "review"));
  }
});
test("canonical pack archives override autocrlf without normalizing verbatim CRLF", () => {
  const temp = mkdtempSync(join(tmpdir(), "pack-archive-eol-"));
  writeFileSync(join(temp, ".gitattributes"), "verbatim.bas -text\n");
  writeFileSync(join(temp, "normal.txt"), "normal\ntext\n");
  writeFileSync(join(temp, "verbatim.bas"), "' 日本語 😀\r\nSub A()\r\nEnd Sub\r\n");
  run("git", ["init", "--quiet"], { cwd: temp });
  run("git", ["-c", "core.autocrlf=false", "add", "."], { cwd: temp });
  run(
    "git",
    [
      "-c",
      "user.name=Archive test",
      "-c",
      "user.email=archive@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "fixed input",
    ],
    { cwd: temp },
  );
  run("git", ["config", "core.autocrlf", "true"], { cwd: temp });
  const sha = run("git", ["rev-parse", "HEAD"], { cwd: temp }).trim();
  const dest = join(temp, "archive");
  mkdirSync(dest);
  run("tar", ["-xf", "-", "-C", dest], { input: canonicalPackArchive(temp, sha) });
  for (const path of ["normal.txt", "verbatim.bas"])
    assert.deepEqual(
      readFileSync(join(dest, path)),
      run("git", ["show", sha + ":" + path], { cwd: temp, encoding: null }),
    );
});
for (const [name, mutate] of [
  ["empty", (r) => (r.stdout = "")],
  ["unknown", (r) => (r.stdout += "unknown row\n")],
  ["truncated", (r) => (r.stdout = r.stdout.slice(0, -1))],
  ["unknown pattern", (r) => (r.stdout = r.stdout.replace("pattern: 0", "pattern: 99"))],
  ["partial", (r) => (r.stdout = r.stdout.split("\n").slice(0, 3).join("\n") + "\n")],
  ["duplicate capture", (r) => (r.stdout += r.stdout.split("\n")[3] + "\n")],
  ["bad ID", (r) => (r.stdout = r.stdout.replace("capture: 0 -", "capture: 1 -"))],
  ["bad text", (r) => (r.stdout = r.stdout.replace("`A`", "`B`"))],
  ["compile failure", (r) => (r.status = 1)],
  ["signal", (r) => (r.signal = "SIGTERM")],
  ["warning", (r) => (r.stderr = "Query exceeded match limit")],
  ["bad span", (r) => (r.stdout = r.stdout.replace("end: (0, 5)", "end: (0, 500)"))],
])
  test(`strict grouped adapter rejects ${name}`, () => {
    const r = structuredClone(result);
    mutate(r);
    assert.throws(() => groupedMatches(r, source, nodes, path, query));
  });
test("zero captures require valid filename framing, and no group", () =>
  assert.deepEqual(
    groupedMatches({ ...result, stdout: path + "\n" }, source, nodes, path, query),
    [],
  ));
test("coextensive roots are resolved by type and direct field, never range-only", () => {
  const s = "Foo(1)",
    ns = [
      { type: "call_statement", start: 0, end: 6, parent: null },
      { type: "call_expression", start: 0, end: 6, parent: 0, field: "callee" },
      { type: "identifier", start: 0, end: 3, parent: 1, field: "function" },
    ];
  const q = "(call_statement callee: (_) @call.callee) @call.site";
  const stdout =
    "x\n  pattern: 0\n    capture: 1 - call.site, start: (0, 0), end: (0, 6), text: `Foo(1)`\n    capture: 0 - call.callee, start: (0, 0), end: (0, 6), text: `Foo(1)`\n";
  const g = groupedMatches({ ...result, stdout }, s, ns, "x", q);
  assert.equal(g[0].captures[1].type, "call_expression");
  assert.throws(() =>
    groupedMatches(
      { ...result, stdout },
      s,
      ns.map((n) => ({ ...n, field: null })),
      "x",
      q,
    ),
  );
  assert.throws(() => groupedMatches({ ...result, stdout }, s, [...ns, { ...ns[1] }], "x", q));
});
test("strict shape subset rejects unknown, partial and predicate query syntax", () => {
  for (const q of [
    "",
    query + " garbage",
    query + ' (#eq? @symbol.name "A")',
    "(sub_declaration name: [",
  ])
    assert.throws(() => queryShapes(q));
});
test("real CLI grouped calls survive pattern reorder, raw controls and UTF8/CRLF", () => {
  const temp = mkdtempSync(join(tmpdir(), "query-pack-display-"));
  const values = [
    "`",
    "\\",
    '"',
    "日本😀\u0085\u2028\u2029",
    ...Array.from({ length: 32 }, (_, i) => i)
      .filter((i) => ![0, 10, 13].includes(i))
      .map((i) => String.fromCharCode(i)),
  ];
  const source =
    "' 日本語 😀\r\nSub Probe()\r\n    Call Target(" +
    values.map((v) => '"' + v.replaceAll('"', '""') + '"').join(" & ") +
    ")\r\nEnd Sub\r\n";
  const path = join(temp, "display.bas");
  writeFileSync(path, source);
  const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
  const q = readFileSync(join(root, "queries/calls.scm"), "utf8");
  const reversed =
    q
      .split("\n")
      .filter((s) => s.startsWith("("))
      .reverse()
      .join("\n") + "\n";
  for (const dialect of ["vba", "vb6"]) {
    const options = {
      cwd: join(root, dialect),
      encoding: "utf8",
      shell: false,
      env: {
        ...process.env,
        NO_COLOR: "1",
        CC: "gcc",
        CXX: "g++",
        TREE_SITTER_LIBDIR: join(root, "build/query-pack-libs"),
      },
    };
    const parsed = spawnSync(process.execPath, [cli, "parse", "--cst", path], options);
    const nodes = positionedNodes(parseCLI(parsed, false, source, path), source),
      observed = [];
    for (const [i, query] of [q, reversed].entries()) {
      const queryPath = join(temp, `calls-${i}.scm`);
      writeFileSync(queryPath, query);
      const raw = spawnSync(process.execPath, [cli, "query", queryPath, path], options);
      const groups = groupedMatches(raw, source, nodes, path, query);
      observed.push(groupMultiset(groups));
      assert.equal(
        groups[0].captures.find((c) => c.name === "call.site").text,
        source.split("\r\n")[2].trim(),
      );
    }
    assert.deepEqual(observed[0], observed[1]);
  }
});

test("source-first role/name/range/group/context controls run on pinned real CLI", () => {
  const r = observePack(root);
  assert.equal(Object.keys(r.observations).length, 17);
  for (const dialect of ["vba", "vb6"]) {
    const b = r.observations[`${dialect}/branches`];
    assert.deepEqual(
      b.symbols
        .filter((s) => s.role.startsWith("property_"))
        .map((s) => [s.role, s.context.branch]),
      [
        ["property_get", "if"],
        ["property_let", "elseif"],
        ["property_set", "else"],
      ],
    );
    assert.deepEqual(
      b.calls.map((c) => c.context.branch),
      ["if", "elseif", "else", "shared", "shared"],
    );
    assert.equal(
      new Set(b.symbols.filter((s) => s.role === "sub").map((s) => json(s.owner))).size,
      1,
    );
    assert.equal(b.symbols.filter((s) => s.role === "sub").length, 3);
    const co = r.observations[`${dialect}/coextensive`];
    assert.deepEqual(
      co.calls.map((c) => c.type),
      ["call_statement", "call_expression"],
    );
    assert.deepEqual(co.calls[0].site, co.calls[1].site);
    const invalid = r.observations[`${dialect}/invalid`];
    assert.equal(Object.values(invalid.calls[0].recovery).some(Boolean), true);
    assert.equal(Object.values(invalid.calls[1].recovery).some(Boolean), false);
    assert.notDeepEqual(invalid.calls[0].context.owner, invalid.calls[1].context.owner);
  }
  const vba = r.observations["vba/opaque-unicode"].calls[0];
  assert.equal(vba.opaque, true);
  assert.equal(vba.callee, null);
  const vb6 = r.observations["vb6/opaque-unicode"].calls[0];
  assert.equal(vb6.callee.text, "Foo");
});
test("an unapproved real CLI tag capture change remains a reviewed difference", () => {
  const temp = mkdtempSync(join(tmpdir(), "pack-unapproved-capture-"));
  const path = join(root, "test/query-pack/fixtures/declarations.bas");
  const source = readFileSync(path, "utf8");
  const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
  const options = {
    cwd: join(root, "vba"),
    encoding: "utf8",
    shell: false,
    env: {
      ...process.env,
      NO_COLOR: "1",
      CC: "gcc",
      CXX: "g++",
      TREE_SITTER_LIBDIR: join(root, "build/query-pack-libs"),
    },
  };
  const parsed = spawnSync(process.execPath, [cli, "parse", "--cst", path], options);
  const nodes = positionedNodes(parseCLI(parsed, false, source, path), source);
  const original = readFileSync(join(root, "queries/tags.scm"), "utf8");
  const changed = original.replaceAll("@definition.method", "@definition.function");
  assert.notEqual(original, changed);
  const observations = [original, changed].map((query, i) => {
    const queryPath = join(temp, `${i}.scm`);
    writeFileSync(queryPath, query);
    const result = spawnSync(process.execPath, [cli, "query", queryPath, path], options);
    const groups = groupedMatches(result, source, nodes, path, query);
    return {
      observations: {
        "vba/capture-change": { captures: flatCaptures(groups), groups: groupMultiset(groups) },
      },
    };
  });
  const diffs = comparePack(...observations);
  assert.ok(diffs.some((d) => d.kind === "query-pack-captures"));
  assert.ok(diffs.every((d) => d.classification === "review"));
  assert.equal(
    approve(
      { base: "base", input_digest: "input", diffs },
      { base: null, input_digest: null, entries: [] },
    ),
    1,
  );
});
test("six existing fixtures retain old captures and gain exactly three tags per dialect", () => {
  const baselinePath = join(mkdtempSync(join(tmpdir(), "pack-tags-")), "tags.scm");
  try {
    // Verbatim baseline from main 564e607; works in source archives without history.
    const baseline = readFileSync(join(root, "test/query-pack/legacy-tags.scm"));
    writeFileSync(baselinePath, baseline);
    const report = benchmark({ root }),
      ann = JSON.parse(readFileSync(join(root, "test/extraction/annotations.json")));
    const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
    const totals = {
      vba: { oldTP: 0, oldFN: 0, TP: 0, FP: 0, FN: 0 },
      vb6: { oldTP: 0, oldFN: 0, TP: 0, FP: 0, FN: 0 },
    };
    for (const row of report.results) {
      const f = ann.fixtures.find((f) => f.id === row.fixture),
        path = join(root, f.source),
        source = readFileSync(path, "utf8");
      const opts = {
        cwd: join(root, row.dialect),
        encoding: "utf8",
        shell: false,
        env: {
          ...process.env,
          CC: "gcc",
          CXX: "g++",
          NO_COLOR: "1",
          TREE_SITTER_LIBDIR: join(root, "build/query-pack-libs"),
        },
      };
      const raw = spawnSync(process.execPath, [cli, "query", baselinePath, path], opts);
      const old = flatCaptures(
        groupedMatches(raw, source, row.nodes, path, baseline.toString("utf8")),
      );
      const counts = new Map();
      for (const c of row.captures.tags) counts.set(json(c), (counts.get(json(c)) ?? 0) + 1);
      for (const c of old) {
        assert.ok(counts.get(json(c)) > 0);
        counts.set(json(c), counts.get(json(c)) - 1);
      }
      const defs = old.filter((c) => c.name === "name");
      totals[row.dialect].oldTP += defs.length;
      totals[row.dialect].oldFN += f.definitions.length - defs.length;
      for (const k of ["TP", "FP", "FN"])
        totals[row.dialect][k] += row.evaluation.metrics.tags_definitions[k];
    }
    for (const t of Object.values(totals))
      assert.deepEqual(t, { oldTP: 6, oldFN: 3, TP: 9, FP: 0, FN: 0 });
    console.log("TAGS_PACK_COMPARISON " + JSON.stringify(totals));
  } finally {
    rmSync(baselinePath);
  }
});
test("registry validation and actual npm pack preserve resource paths and byte hashes", async () => {
  const temp = mkdtempSync(join(tmpdir(), "query-pack-npm-"));
  const args = ["pack", "--ignore-scripts", "--json", "--pack-destination", temp];
  const packed =
    process.platform === "win32"
      ? run("cmd.exe", ["/d", "/s", "/c", "npm", ...args], { cwd: root })
      : run("npm", args, { cwd: root });
  const [{ filename }] = JSON.parse(packed);
  run("tar", ["-xzf", join(temp, filename), "-C", temp]);
  const actual = registryResources(join(temp, "package")),
    expected = registryResources(root);
  assert.deepEqual(actual, expected);
  for (const d of ["vba", "vb6"]) {
    const loaded = await loadQueryResources(
      (p) => readFileSync(join(temp, "package", p), "utf8"),
      d,
    );
    for (const [kind, text] of Object.entries(loaded))
      assert.equal(digest(text), actual.resources[actual.registry.dialects[d][kind]]);
  }
  await assert.rejects(() =>
    loadQueryResources(async () => {
      throw new Error("missing");
    }, "vba"),
  );
  // Deliberately preserve the packed artifact in TEMP for failure diagnosis.
});
