import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { benchmark } from "../scripts/benchmark-extraction.mjs";
import { loadAnnotations, evaluate, validateReport } from "./extraction/evaluate.mjs";
import { parseCLI, captureMultiset } from "../scripts/check-cst-contract.mjs";
import { digest } from "../scripts/cst-contract-diff.mjs";
const root = resolve(import.meta.dirname, ".."),
  ann = loadAnnotations(root);
// One owner executes the real CLI sequentially. No parser generation in tests.
const report = benchmark({ root });
test("six manual fixtures x both dialects; real tags/highlights/folds evidence and report", () => {
  assert.equal(report.results.length, 12);
  assert.equal(validateReport(report, ann), report);
  for (const row of report.results) {
    assert.equal(row.evaluation.diagnostics.negative.FP, 0);
    for (const k of ["tags", "highlights", "folds"]) assert.equal(row.raw[k].status, 0);
  }
});
test("conditional headers, branch bodies and shared scope are distinct exact identities", () => {
  for (const d of ["vba", "vb6"]) {
    const r = report.results.find((r) => r.dialect === d && r.fixture === "conditional");
    assert.deepEqual(
      r.evaluation.metrics.walker_definitions.matches.map((m) => m.expected.name),
      ["Same", "Same", "Changed"],
    );
    assert.equal(r.evaluation.metrics.site_detection.TP, 3);
    assert.deepEqual(
      r.observed.sites.map((s) => s.branch),
      [["if@0"], ["else@0"], ["shared@0"]],
    );
    assert.equal(new Set(r.observed.sites.map((s) => s.scope)).size, 1);
    // Record product query results separately; no threshold freezes today's gap.
    assert.ok(Array.isArray(r.evaluation.metrics.tags_definitions.unmatched_expected));
  }
});
test("Property roles and UTF8/CRLF Target occurrences stay separate", () => {
  for (const d of ["vba", "vb6"]) {
    const p = report.results.find((r) => r.dialect === d && r.fixture === "properties");
    assert.deepEqual(
      p.observed.definitions.map((r) => r.role),
      ["property_get", "property_let"],
    );
    const n = report.results.find((r) => r.dialect === d && r.fixture === "normal");
    assert.equal(n.evaluation.metrics.structured_name.TP, 3);
    assert.deepEqual(
      n.observed.sites.slice(0, 2).map((s) => s.target.start),
      [40, 60],
    );
  }
});
test("opaque syntax and semantic unresolved are separate; no inferred Foo for VBA", () => {
  const vba = report.results.find((r) => r.dialect === "vba" && r.fixture === "opaque");
  assert.equal(vba.observed.sites[0].structure, "opaque");
  assert.equal(vba.observed.sites[0].target, null);
  assert.equal(vba.evaluation.metrics.site_detection.TP, 2);
  assert.equal(vba.evaluation.metrics.structured_name.FN, 1);
  assert.equal(vba.evaluation.diagnostics.semantic_unresolved.length, 2);
});
test("incomplete call holds MISSING recovery within and keeps later healthy scope valid", () => {
  for (const d of ["vba", "vb6"]) {
    const r = report.results.find((r) => r.dialect === d && r.fixture === "recovery");
    assert.ok(r.recovery.some((x) => x.kind === "MISSING"));
    const bad = r.evaluation.diagnostics.invalid.observed[0];
    assert.ok(bad.recovery_within.length > 0);
    assert.equal(r.evaluation.metrics.structured_name.TP, 1);
    assert.ok(
      r.evaluation.diagnostics.recovery_outside_valid.some((x) => x.target.name === "AfterTarget"),
    );
  }
});
const normal = report.results.find((r) => r.dialect === "vba" && r.fixture === "normal");
const fixture = ann.fixtures.find((f) => f.id === "normal");
for (const [name, mutate, metric] of [
  ["missing", (o) => o.sites.shift(), "site_detection"],
  ["duplicate", (o) => o.sites.push(o.sites[0]), "site_detection"],
  ["extra", (o) => o.sites.push({ ...o.sites[0], start: 0, end: 1 }), "site_detection"],
  ["renamed", (o) => (o.sites[0].target.name = "Wrong"), "structured_name"],
  ["wrong scope", (o) => (o.sites[0].scope = "elsewhere"), "structured_name"],
  ["wrong branch", (o) => (o.sites[0].branch = ["else@0"]), "structured_name"],
  ["partial range", (o) => o.sites[0].end--, "full_site_range"],
  [
    "structured to opaque",
    (o) => {
      o.sites[0].structure = "opaque";
      o.sites[0].target = null;
    },
    "structured_name",
  ],
  [
    "renamed query capture selection (already covered by PR79)",
    (o) => (o.query_calls = []),
    "highlights_name",
  ],
])
  test(`failure injection observes ${name}`, () => {
    const o = structuredClone(normal.observed);
    mutate(o);
    const e = evaluate(fixture, "vba", o);
    assert.ok(e.metrics[metric].FP + e.metrics[metric].FN > 0);
    if (name === "structured to opaque") {
      assert.equal(e.metrics.site_detection.TP, 3);
      assert.equal(e.metrics.structured_name.FN, 1);
    }
  });
for (const [name, mutate] of [
  ["metric", (r) => r.results[0].evaluation.metrics.structured_name.TP++],
  ["summary", (r) => (r.summary.vba.structured_name.micro.recall = 0.99)],
  ["row", (r) => r.results.pop()],
  ["raw", (r) => (r.results[0].raw.tags.stdout = null)],
  ["provenance", (r) => (r.provenance.format_sha256 = "wrong")],
  [
    "missing query provenance with recomputed digest",
    (r) => {
      delete r.provenance.files["queries/tags.scm"];
      r.provenance.input_sha256 = digest(JSON.stringify(r.provenance.files));
    },
  ],
  [
    "wrong fixed SHA",
    (r) => {
      r.provenance.revision = "0".repeat(40);
    },
  ],
  [
    "invalid diagnostics",
    (r) => delete r.results.find((x) => x.fixture === "recovery").evaluation.diagnostics.invalid,
  ],
])
  test(`report validator rejects corrupted ${name}`, () => {
    const r = structuredClone(report);
    mutate(r);
    assert.throws(() => validateReport(r, ann));
  });
test("actual parser/query output corruption remains adapter failure", () => {
  const p = normal.raw.parse,
    source = readFileSync(resolve(root, fixture.source), "utf8");
  assert.throws(
    () => parseCLI({ ...p, stdout: p.stdout + "unknown row\n" }, false, source, p.args.at(-1)),
    /Unsupported/,
  );
  assert.throws(() => captureMultiset("unknown row\n", "", [], "expected"), /filename/);
});
for (const mode of ["unknown CST row", "unknown query row", "query compile error"])
  test(`whole benchmark rejects ${mode}, never reports scores`, () => {
    assert.throws(
      () =>
        benchmark({
          root,
          invoke(args) {
            if (args[0] === "--version") return report.provenance.cli;
            if (args[0] === "parse")
              return {
                ...normal.raw.parse,
                stdout:
                  normal.raw.parse.stdout + (mode === "unknown CST row" ? "unknown row\n" : ""),
              };
            if (mode === "query compile error")
              return {
                status: 1,
                stdout: "",
                stderr: "Invalid node type",
                signal: null,
                error: null,
              };
            return { ...normal.raw.tags, stdout: normal.raw.tags.stdout + "unknown row\n" };
          },
        }),
      /Unsupported|execution failed/,
    );
  });
