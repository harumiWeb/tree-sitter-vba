import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { benchmark } from "../scripts/benchmark-extraction.mjs";
import { loadAnnotations, evaluate, validateReport } from "./extraction/evaluate.mjs";
import { parseCLI, captureMultiset } from "../scripts/check-cst-contract.mjs";
import { digest, git } from "../scripts/cst-contract-diff.mjs";
import { worktreeStatus } from "./extraction/provenance.mjs";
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
test("Pass1 P2-1: raw query path must identify the hashed dialect query", () => {
  const r = structuredClone(report);
  r.results[0].raw.tags.args[1] = "tmp_workspaces/nonexistent-query.scm";
  assert.throws(() => validateReport(r, ann));
});
test("Pass1 P2-2: invalid overlap beginning before annotation stays diagnostic", () => {
  const row = report.results.find((r) => r.dialect === "vba" && r.fixture === "recovery");
  const f = ann.fixtures.find((f) => f.id === "recovery"),
    o = structuredClone(row.observed);
  o.sites[0].start = 24;
  const e = evaluate(f, "vba", o);
  assert.equal(e.diagnostics.invalid.observed.length, 1);
  assert.equal(e.metrics.site_detection.FP, 0);
  assert.deepEqual(
    [e.diagnostics.invalid.detection.FP, e.diagnostics.invalid.detection.FN],
    [1, 1],
  );
  assert.equal(e.metrics.site_detection.TP, 1);
});
test("Pass1 P2-3: fixed small-sample caveat cannot become general accuracy proof", () => {
  const r = structuredClone(report);
  r.limitations = ["General extraction accuracy proven"];
  assert.throws(() => validateReport(r, ann));
});
test("Pass1 P2-3: arbitrary forged-clean worktree claim is rejected", () => {
  const r = structuredClone(report);
  r.provenance.worktree_status = "forged-clean";
  assert.throws(() => validateReport(r, ann));
});
for (const [name, mutate] of [
  [
    "consistent fabricated source argv and filename headers",
    (r) => {
      const row = r.results[0],
        old = row.raw.parse.args[2],
        fake = old.replace(/normal\.bas$/, "invented.bas");
      row.raw.parse.args[2] = fake;
      for (const k of ["parse", "tags", "highlights", "folds"]) {
        row.raw[k].stdout = row.raw[k].stdout.replaceAll(old, fake);
        if (k !== "parse") row.raw[k].args[2] = fake;
      }
    },
  ],
  [
    "query traversal alias",
    (r) =>
      (r.results[0].raw.tags.args[1] = r.results[0].raw.tags.args[1].replace(
        /queries([\\/])/,
        "vba$1..$1queries$1",
      )),
  ],
  [
    "wrong dialect highlights query",
    (r) => {
      const row = r.results.find((r) => r.dialect === "vb6");
      row.raw.highlights.args[1] = row.raw.highlights.args[1].replace(
        "highlights-vb6.scm",
        "highlights.scm",
      );
    },
  ],
  ["query input hash", (r) => (r.results[0].raw.tags.query_sha256 = "0".repeat(64))],
  ["source argv", (r) => (r.results[0].raw.parse.args[2] = "/nonexistent/source.bas")],
  ["source input hash", (r) => (r.results[0].raw.parse.source_sha256 = "0".repeat(64))],
  ["cwd", (r) => (r.results[0].raw.parse.cwd = "/nonexistent/cwd")],
  ["node command", (r) => (r.results[0].raw.parse.command = "/nonexistent/node")],
  ["CLI entry", (r) => (r.results[0].raw.parse.cli = "/nonexistent/cli.js")],
  ["CLI wrapper hash", (r) => (r.provenance.execution.cli_sha256 = "0".repeat(64))],
  ["version signal false instead of null", (r) => (r.provenance.cli.signal = false)],
  ["version stderr non-string", (r) => (r.provenance.cli.stderr = {})],
  ["unknown raw field", (r) => (r.results[0].raw.parse.unknown = true)],
  ["deleted raw field", (r) => delete r.results[0].raw.parse.cwd],
  ["empty limitations", (r) => (r.limitations = [])],
  ["deleted limitation", (r) => r.limitations.pop()],
  ["generation policy", (r) => (r.provenance.generation_owner = "authenticated clean build")],
  ["review claim", (r) => (r.provenance.independent_annotation_review = "owner approved")],
  ["unknown status field", (r) => (r.provenance.worktree_status.certified = true)],
  ["deleted status field", (r) => delete r.provenance.worktree_status.changes],
])
  test(`Pass1 boundary rejects ${name}`, () => {
    const r = structuredClone(report);
    mutate(r);
    assert.throws(() => validateReport(r, ann));
  });
test("portable path separators retain invocation identity and raw filename validation", () => {
  const r = structuredClone(report);
  for (const row of r.results)
    for (const [kind, raw] of Object.entries(row.raw)) {
      const old = raw.args.at(-1),
        next = old.replaceAll("\\", "/");
      raw.args[raw.args.length - 1] = next;
      raw.stdout = raw.stdout.replaceAll(old, next);
      if (kind !== "parse") raw.args[1] = raw.args[1].replaceAll("\\", "/");
      raw.cwd = raw.cwd.replaceAll("\\", "/");
      raw.command = raw.command.replaceAll("\\", "/");
      raw.cli = raw.cli.replaceAll("\\", "/");
    }
  assert.equal(validateReport(r, ann), r);
});
test("report revalidation may replay measured dirty inputs after other tracked status changes", () => {
  const temp = mkdtempSync(resolve(tmpdir(), "extraction-replay-"));
  try {
    for (const path of Object.keys(report.provenance.files)) {
      mkdirSync(resolve(temp, path, ".."), { recursive: true });
      copyFileSync(resolve(root, path), resolve(temp, path));
    }
    git(temp, "init");
    const common = git(root, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
    writeFileSync(
      resolve(temp, ".git/objects/info/alternates"),
      common.replaceAll("\\", "/") + "/objects\n",
    );
    git(temp, "update-ref", "refs/heads/replay", report.provenance.revision);
    git(temp, "symbolic-ref", "HEAD", "refs/heads/replay");
    const r = structuredClone(report),
      path = "scripts/run-tree-sitter.mjs";
    writeFileSync(
      resolve(temp, path),
      readFileSync(resolve(temp, path), "utf8") + "\n// measured dirty input\n",
    );
    r.provenance.files[path] = digest(readFileSync(resolve(temp, path)));
    r.provenance.input_sha256 = digest(JSON.stringify(r.provenance.files));
    r.provenance.worktree_status = worktreeStatus(temp, r.provenance.revision, r.provenance.files);
    assert.equal(r.provenance.worktree_status.state, "dirty");
    assert.equal(validateReport(r, ann, temp), r);
    writeFileSync(resolve(temp, "README.md"), "A later change outside hashed inputs\n");
    assert.equal(validateReport(r, ann, temp), r);
    const forged = structuredClone(r);
    forged.provenance.worktree_status.state = "clean";
    forged.provenance.worktree_status.changes = [];
    assert.throws(() => validateReport(forged, ann, temp), /worktree status/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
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
