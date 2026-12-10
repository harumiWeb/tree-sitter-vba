import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, cpSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  aggregate,
  evaluate,
  loadAnnotations,
  measure,
  validateAnnotations,
} from "./extraction/evaluate.mjs";
import { assertProcess } from "../scripts/benchmark-extraction.mjs";
import { extract } from "./extraction/extract.mjs";
import { worktreeStatus, absolutePath } from "./extraction/provenance.mjs";
import { digest, git } from "../scripts/cst-contract-diff.mjs";
const root = resolve(import.meta.dirname, ".."),
  ann = loadAnnotations(root);
const record = {
  fixture: "normal",
  dialect: "vba",
  role: "call",
  name: "Target",
  start: 40,
  end: 46,
  scope: "sub@22",
  branch: [],
};
test("exact multiset supports repeated names at different identities and duplicates as FP", () => {
  const b = { ...record, start: 60, end: 66 };
  assert.deepEqual(
    [measure([record, b], [record, b]).TP, measure([record, b], [record, b, record]).FP],
    [2, 1],
  );
  assert.equal(measure([record, b], [record]).FN, 1);
});
for (const [field, value] of [
  ["scope", "wrong"],
  ["branch", ["else@0"]],
  ["role", "property_let"],
  ["name", "Renamed"],
  ["start", 41],
  ["end", 45],
  ["dialect", "vb6"],
  ["fixture", "elsewhere"],
])
  test(`strict mismatch ${field} yields FP and FN`, () => {
    const m = measure([record], [{ ...record, [field]: value }]);
    assert.deepEqual([m.TP, m.FP, m.FN], [0, 1, 1]);
  });
test("site start detection and full span are distinct; partial name range never TP", () => {
  const actual = { ...record, end: record.end - 1 };
  assert.equal(measure([record], [actual], "detection").TP, 1);
  assert.equal(measure([record], [actual], "range").TP, 0);
  assert.equal(measure([record], [actual]).TP, 0);
});
test("empty negative and undefined rates are not perfect precision/recall", () => {
  const zero = measure([], []),
    missing = measure([record], []),
    extra = measure([], [record]);
  assert.deepEqual(
    [zero.precision, zero.recall, missing.precision, missing.recall, extra.precision, extra.recall],
    [null, null, null, 0, 0, null],
  );
  const m = aggregate([zero, missing, measure([record], [record])]);
  assert.deepEqual(m.micro, { precision: 1, recall: 0.5 });
  assert.deepEqual(m.macro.precision, { value: 1, defined: 1, null_excluded: 2 });
  assert.deepEqual(m.macro.recall, { value: 0.5, defined: 2, null_excluded: 1 });
});
test("opaque structured-name denominator includes all valid source sites", () => {
  const f = ann.fixtures.find((f) => f.id === "opaque");
  const sites = f.sites.map((s) => ({
    fixture: f.id,
    dialect: "vba",
    ...s,
    start: s.site.start,
    end: s.site.end,
    structure: "opaque",
    target: null,
    error_ancestor: false,
    recovery_within: [],
  }));
  const e = evaluate(f, "vba", { definitions: [], sites, query_definitions: [], query_calls: [] });
  assert.equal(e.metrics.site_detection.TP, 2);
  assert.equal(e.metrics.structured_name.FN, 2);
  assert.equal(e.diagnostics.opaque.length, 2);
});
test("source invalid site is excluded; healthy following valid call remains in denominator", () => {
  const f = ann.fixtures.find((f) => f.id === "recovery");
  const e = evaluate(f, "vba", {
    definitions: [],
    sites: [],
    query_definitions: [],
    query_calls: [],
  });
  assert.equal(e.metrics.structured_name.FN, 1);
  assert.equal(e.diagnostics.invalid.detection.FN, 1);
  assert.equal(e.diagnostics.invalid.expected[0].name, "Foo");
  assert.equal(e.metrics.structured_name.unmatched_expected[0].name, "AfterTarget");
});
const mutations = [
  ["bad source hash", (a) => (a.fixtures[0].source_sha256 = "0".repeat(64))],
  ["bad anchor", (a) => a.fixtures[0].sites[0].anchor.start++],
  [
    "split UTF8",
    (a) => {
      a.fixtures[0].negatives[0].anchor.end = 4;
    },
  ],
  ["invalid scope", (a) => (a.fixtures[0].sites[0].scope = "Wrong")],
  [
    "duplicate identity",
    (a) => a.fixtures[0].sites.push({ ...a.fixtures[0].sites[0], id: "duplicate" }),
  ],
  ["duplicate id", (a) => a.fixtures[0].sites.push(a.fixtures[0].sites[0])],
  ["invalid dialect", (a) => (a.fixtures[0].dialects = ["other"])],
  ["empty dialect", (a) => (a.fixtures[0].dialects = [])],
  ["bad branch", (a) => (a.fixtures[0].sites[0].branch = ["if@2"])],
  ["bad license", (a) => (a.fixtures[0].license = "unknown")],
  ["bad provenance", (a) => (a.fixtures[0].provenance.kind = "third-party")],
  ["unknown field", (a) => (a.fixtures[0].silent = true)],
  ["invalid validity", (a) => (a.fixtures[0].sites[0].validity = "maybe")],
  [
    "negative overlap",
    (a) => a.fixtures[0].negatives.push({ anchor: a.fixtures[0].sites[0].site, reason: "invalid" }),
  ],
];
for (const [name, mutate] of mutations)
  test(`annotation rejects ${name}`, () => {
    const a = structuredClone(ann);
    mutate(a);
    assert.throws(() => validateAnnotations(a, root));
  });
test("annotation hash lock fails on changed bytes without parser execution", () => {
  const temp = mkdtempSync(join(tmpdir(), "extraction-annotation-"));
  try {
    mkdirSync(join(temp, "test"));
    cpSync(join(root, "test/extraction"), join(temp, "test/extraction"), { recursive: true });
    writeFileSync(
      join(temp, "test/extraction/annotations.json"),
      readFileSync(join(temp, "test/extraction/annotations.json"), "utf8") + " ",
    );
    assert.throws(() => loadAnnotations(temp), /hash lock/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
for (const result of [
  { status: 1, stdout: "", stderr: "compile failed" },
  { status: 0, signal: "SIGTERM", stdout: "", stderr: "" },
  { status: null, error: { message: "ENOENT" }, stdout: "", stderr: "" },
  { status: 0, stdout: null, stderr: "" },
])
  test(`process failure cannot become empty successful captures ${JSON.stringify(result)}`, () =>
    assert.throws(() => assertProcess(result, "query")));
test("actual CLI entrypoint missing CLI exits 2 and emits infra failure, never scores", () => {
  const p = spawnSync(
    process.execPath,
    ["scripts/benchmark-extraction.mjs", "--cli", join(tmpdir(), "absent-item148-cli.js")],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(p.status, 2);
  const r = JSON.parse(p.stdout);
  assert.equal(r.status, "infra-failure");
  assert.equal(r.summary, undefined);
});
test("ordered recovery ownership distinguishes ERROR ancestor/within and healthy successor", () => {
  const source = "Call Foo()\nCall Next()\n";
  const rows = [
    "0:0 - 2:0 source_file",
    "0:0 - 0:10   call_statement",
    "0:5 - 0:8     callee: identifier",
    "0:8 - 0:10     argument_list",
    "0:8 - 0:10       ERROR",
    "0:9 - 0:9         MISSING: identifier",
    "1:0 - 1:11   call_statement",
    "1:5 - 1:9     callee: identifier",
  ];
  // Test-only malformed tree injection; never an expected parser golden.
  const a = extract(
    rows.join("\n") + "\n",
    source,
    { tags: [], highlights: [] },
    "synthetic",
    "vba",
  );
  assert.equal(a.observed.sites[0].error_ancestor, false);
  assert.equal(a.observed.sites[0].error_descendant, true);
  assert.deepEqual(
    a.observed.sites[0].recovery_within.map((r) => r.kind),
    ["ERROR", "MISSING"],
  );
  assert.equal(a.observed.sites[1].recovery_within.length, 0);
  const outer =
    [
      "0:0 - 2:0 source_file",
      "0:0 - 0:10   ERROR",
      "0:0 - 0:10     call_statement",
      "0:5 - 0:8       callee: identifier",
    ].join("\n") + "\n";
  const b = extract(outer, source, { tags: [], highlights: [] }, "synthetic", "vba");
  assert.equal(b.observed.sites[0].error_ancestor, true);
  assert.equal(b.observed.sites[0].recovery_within.length, 0);
});
for (const [start, end, invalidCount, primaryFP] of [
  [24, 29, 1, 0],
  [25, 28, 1, 0],
  [26, 29, 1, 0],
  [24, 30, 1, 0],
  [25, 25, 1, 0],
  [28, 28, 1, 0],
  [29, 29, 0, 1],
  [24, 25, 0, 1],
  [29, 30, 0, 1],
  [24, 92, 1, 0],
])
  test(`invalid half-open overlap [${start},${end}) keeps healthy successor`, () => {
    const f = ann.fixtures.find((f) => f.id === "recovery");
    const sites = f.sites.map((s) => ({
      fixture: f.id,
      dialect: "vba",
      ...s,
      start: s.site.start,
      end: s.site.end,
      structure: "structured",
      target: { name: s.name, start: s.anchor.start, end: s.anchor.end },
      error_ancestor: false,
      recovery_within: [],
    }));
    sites[0] = { ...sites[0], start, end };
    const e = evaluate(f, "vba", {
      definitions: [],
      sites,
      query_definitions: [],
      query_calls: [],
    });
    assert.equal(e.diagnostics.invalid.observed.length, invalidCount);
    assert.equal(e.metrics.site_detection.FP, primaryFP);
    assert.equal(e.metrics.site_detection.TP, 1);
    assert.equal(e.metrics.site_detection.support.expected, 1);
    if (start === 24 && end === 29)
      assert.deepEqual(
        [e.diagnostics.invalid.full_range.FP, e.diagnostics.invalid.full_range.FN],
        [1, 1],
      );
    if (end === 92) assert.deepEqual(e.diagnostics.invalid.overlaps[0].valid, [f.sites[1].id]);
  });
test("a broad invalid-overlapping output never removes a missing valid expected site", () => {
  const f = ann.fixtures.find((f) => f.id === "recovery"),
    s = f.sites[0];
  const actual = {
    fixture: f.id,
    dialect: "vba",
    ...s,
    start: 24,
    end: 92,
    target: null,
    structure: "opaque",
    error_ancestor: false,
    recovery_within: [],
  };
  const e = evaluate(f, "vba", {
    definitions: [],
    sites: [actual],
    query_definitions: [],
    query_calls: [],
  });
  assert.equal(e.metrics.site_detection.FN, 1);
  assert.equal(e.metrics.structured_name.FN, 1);
  assert.equal(e.diagnostics.invalid.full_range.FP, 1);
  assert.equal(e.diagnostics.invalid.full_range.FN, 1);
});
test("input status derives dirty bytes from fixed Git blobs, not current porcelain or index", () => {
  const temp = mkdtempSync(join(tmpdir(), "extraction-status-"));
  try {
    writeFileSync(join(temp, "input.txt"), "a\n");
    writeFileSync(join(temp, "other.txt"), "x\n");
    git(temp, "init");
    git(temp, "add", "input.txt", "other.txt");
    git(
      temp,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-m",
      "initial",
    );
    const rev = git(temp, "rev-parse", "HEAD").trim(),
      files = { "input.txt": digest(readFileSync(join(temp, "input.txt"))) };
    const clean = worktreeStatus(temp, rev, files);
    assert.equal(clean.state, "clean");
    writeFileSync(join(temp, "other.txt"), "changed\n");
    git(temp, "add", "other.txt");
    assert.deepEqual(worktreeStatus(temp, rev, files), clean);
    writeFileSync(join(temp, "input.txt"), "b\n");
    files["input.txt"] = digest(readFileSync(join(temp, "input.txt")));
    const dirty = worktreeStatus(temp, rev, files);
    assert.equal(dirty.state, "dirty");
    assert.equal(dirty.changes.length, 1);
    assert.equal(dirty.index, "not-observed");
    assert.equal(dirty.changes[0].measured_sha256, files["input.txt"]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
test("portable absolute paths permit separator variants and reject aliases/traversal", () => {
  assert.equal(absolutePath("C:\\space folder\\query.scm"), "C:/space folder/query.scm");
  assert.equal(absolutePath("/tmp/query.scm"), "/tmp/query.scm");
  assert.equal(absolutePath("\\\\server\\share\\query.scm"), "//server/share/query.scm");
  for (const p of [
    "relative.scm",
    "C:relative.scm",
    "C:/a/../q.scm",
    "/tmp/./q.scm",
    "/tmp//q.scm",
    "/tmp/q.scm/",
    "/tmp/\0q",
  ])
    assert.throws(() => absolutePath(p));
});
