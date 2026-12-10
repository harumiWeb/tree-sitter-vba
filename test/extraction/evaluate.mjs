// Test-only measurement model. This is neither a public Query Pack nor a binder.
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  byteAt,
  parseCLI,
  positionedNodes,
  captureMultiset,
} from "../../scripts/check-cst-contract.mjs";
import { digest, json, git } from "../../scripts/cst-contract-diff.mjs";
import { extract } from "./extract.mjs";
import {
  REPORT_VERSION,
  LIMITATIONS,
  GENERATION_OWNER,
  absolutePath,
  queryPath,
  validateExecution,
  validateInvocation,
  worktreeStatus,
} from "./provenance.mjs";

export const FORMAT_VERSION = REPORT_VERSION;
export function provenancePaths(ann) {
  return [
    "package.json",
    "pnpm-lock.yaml",
    "common/define-grammar.js",
    "tree-sitter.json",
    "scripts/run-tree-sitter.mjs",
    "scripts/compact-vba-parser.mjs",
    "scripts/check-cst-contract.mjs",
    "scripts/cst-contract-diff.mjs",
    "playground/site/source-positions.mjs",
    "scripts/benchmark-extraction.mjs",
    "test/extraction/extract.mjs",
    "test/extraction/evaluate.mjs",
    "test/extraction/provenance.mjs",
    "test/extraction/report-format.json",
    "test/extraction/annotations.json",
    "test/extraction/annotations.sha256",
    "vba/grammar.js",
    "vb6/grammar.js",
    "vba/src/parser.c",
    "vb6/src/parser.c",
    "vba/src/node-types.json",
    "vb6/src/node-types.json",
    "vb6/src/scanner.c",
    "queries/tags.scm",
    "queries/highlights.scm",
    "queries/highlights-vb6.scm",
    "queries/folds.scm",
    ...ann.fixtures.map((f) => f.source),
    ...ann.fixtures[0].provenance.references,
  ];
}
export const metricNames = [
  "walker_definitions",
  "tags_definitions",
  "site_detection",
  "full_site_range",
  "structured_name",
  "highlights_name",
];
const roles = ["sub", "function", "property_get", "property_let", "property_set", "event"];
const assert = (ok, why) => {
  if (!ok) throw new Error(why);
};
const nonempty = (x) => typeof x === "string" && x.trim().length > 0;
const hash = (x) => /^[a-f0-9]{64}$/.test(x ?? "");
function objectKeys(x, keys, label) {
  assert(
    x &&
      typeof x === "object" &&
      !Array.isArray(x) &&
      json(Object.keys(x).sort()) === json(keys.slice().sort()),
    `Invalid ${label} fields`,
  );
}
function branchValid(branch) {
  return (
    Array.isArray(branch) &&
    branch.every((x) => /^(if|else|elseif|shared)@\d+$/.test(x)) &&
    new Set(branch).size === branch.length
  );
}
export function validateAnnotations(ann, root) {
  objectKeys(ann, ["format_version", "authoring", "independent_review", "fixtures"], "annotation");
  assert(
    ann.format_version === 1 && nonempty(ann.authoring) && nonempty(ann.independent_review),
    "Invalid annotation version/authoring",
  );
  assert(
    Array.isArray(ann.fixtures) && ann.fixtures.length === 6,
    "Expected six authored fixtures",
  );
  const ids = new Set(),
    paths = new Set();
  for (const f of ann.fixtures) {
    objectKeys(
      f,
      [
        "id",
        "dialects",
        "source",
        "source_sha256",
        "encoding",
        "license",
        "provenance",
        "recovery",
        "scopes",
        "definitions",
        "sites",
        "negatives",
      ],
      "fixture",
    );
    assert(/^[a-z]+$/.test(f.id) && !ids.has(f.id), "Invalid/duplicate fixture id");
    ids.add(f.id);
    assert(
      Array.isArray(f.dialects) &&
        f.dialects.length > 0 &&
        f.dialects.every((d) => ["vba", "vb6"].includes(d)) &&
        new Set(f.dialects).size === f.dialects.length,
      "Invalid dialect applicability",
    );
    assert(
      /^test\/extraction\/fixtures\/[a-z]+\.bas$/.test(f.source) && !paths.has(f.source),
      "Invalid/duplicate source path",
    );
    paths.add(f.source);
    const path = resolve(root, f.source);
    assert(path.startsWith(resolve(root) + sep), "Source escapes root");
    const bytes = readFileSync(path),
      source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    assert(
      Buffer.from(source).equals(bytes) && f.encoding === "utf-8",
      "UTF-8 bytes must round trip without normalization",
    );
    assert(hash(f.source_sha256) && digest(bytes) === f.source_sha256, "Source hash mismatch");
    objectKeys(f.provenance, ["kind", "origin", "references", "note"], "provenance");
    assert(
      f.license === "MIT" &&
        f.provenance.kind === "original-authored" &&
        nonempty(f.provenance.origin) &&
        nonempty(f.provenance.note),
      "Invalid license/authored provenance",
    );
    assert(
      json(f.provenance.references) ===
        json([
          "test/contracts/fixtures/normal.bas",
          "test/contracts/fixtures/opaque.bas",
          "test/contracts/fixtures/recovery.bas",
        ]),
      "Invalid PR79 reference provenance",
    );
    f.provenance.references.forEach((p) =>
      assert(readFileSync(resolve(root, p)).length > 0, "Missing referenced fixture"),
    );
    assert(
      typeof f.recovery === "boolean" &&
        [f.scopes, f.definitions, f.sites, f.negatives].every(Array.isArray),
      "Invalid fixture collections/recovery",
    );
    function anchor(a) {
      objectKeys(a, ["line_1based", "column_utf8_0based", "text", "start", "end"], "anchor");
      assert(
        Number.isSafeInteger(a.start) &&
          Number.isSafeInteger(a.end) &&
          a.start >= 0 &&
          a.end > a.start &&
          a.end <= bytes.length &&
          nonempty(a.text),
        "Invalid anchor range",
      );
      assert(
        Number.isSafeInteger(a.line_1based) &&
          a.line_1based > 0 &&
          byteAt(source, a.line_1based - 1, a.column_utf8_0based) === a.start &&
          bytes.subarray(a.start, a.end).equals(Buffer.from(a.text)),
        "Anchor/UTF-8 position mismatch",
      );
      // End boundary, too: TextDecoder must not silently repair a split codepoint.
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, a.end));
    }
    const scopes = new Set(),
      records = new Set(),
      identities = new Set();
    for (const s of f.scopes) {
      objectKeys(s, ["id", "role", "headers", "reason"], "scope");
      assert(
        roles.includes(s.role) &&
          nonempty(s.reason) &&
          Array.isArray(s.headers) &&
          s.headers.length > 0,
        "Invalid scope",
      );
      s.headers.forEach(anchor);
      assert(
        s.id === `${s.role}@${s.headers.map((h) => h.start).join(",")}` && !scopes.has(s.id),
        "Invalid/duplicate scope identity",
      );
      scopes.add(s.id);
    }
    for (const [kind, rows] of [
      ["definition", f.definitions],
      ["site", f.sites],
    ])
      for (const r of rows) {
        objectKeys(
          r,
          kind === "definition"
            ? ["id", "role", "name", "scope", "branch", "anchor", "validity", "reason"]
            : [
                "id",
                "role",
                "name",
                "scope",
                "branch",
                "anchor",
                "site",
                "syntax",
                "validity",
                "semantic_resolution",
                "reason",
              ],
          kind,
        );
        assert(
          nonempty(r.id) && !records.has(r.id) && nonempty(r.reason) && nonempty(r.name),
          "Invalid/duplicate annotated record",
        );
        records.add(r.id);
        anchor(r.anchor);
        assert(
          r.anchor.text === r.name &&
            branchValid(r.branch) &&
            ["valid", "invalid"].includes(r.validity),
          "Invalid name/branch/validity",
        );
        for (const b of r.branch) {
          const start = +b.split("@")[1];
          assert(
            bytes
              .subarray(start, start + 3)
              .toString()
              .toLowerCase() === "#if",
            "Branch group is not source #If anchor",
          );
        }
        assert(
          kind === "definition"
            ? roles.includes(r.role) && r.scope === "module"
            : r.role === "call" && scopes.has(r.scope),
          "Invalid role/scope",
        );
        if (kind === "site") {
          anchor(r.site);
          assert(
            ["statement", "call-or-index", "invalid-incomplete"].includes(r.syntax) &&
              r.semantic_resolution === "unresolved" &&
              r.anchor.start >= r.site.start &&
              r.anchor.end <= r.site.end,
            "Invalid site/resolution",
          );
        }
        const key = json([kind, r.role, r.name, r.anchor.start, r.anchor.end, r.scope, r.branch]);
        assert(!identities.has(key), "Duplicate annotation identity");
        identities.add(key);
      }
    for (const s of f.scopes)
      for (const h of s.headers)
        assert(
          f.definitions.some((d) => d.role === s.role && json(d.anchor) === json(h)),
          "Scope header has no definition",
        );
    for (const n of f.negatives) {
      objectKeys(n, ["anchor", "reason"], "negative");
      anchor(n.anchor);
      assert(nonempty(n.reason), "Negative needs source reason");
      assert(
        !f.sites.some((s) => s.site.start < n.anchor.end && s.site.end > n.anchor.start),
        "Negative overlaps annotated site",
      );
    }
  }
  return ann;
}
export function loadAnnotations(root) {
  const data = readFileSync(resolve(root, "test/extraction/annotations.json"));
  const lock = readFileSync(resolve(root, "test/extraction/annotations.sha256"), "ascii").trim();
  assert(hash(lock) && digest(data) === lock, "Annotation hash lock mismatch");
  return validateAnnotations(JSON.parse(data), root);
}
export function identity(r, mode) {
  const base = [r.fixture, r.dialect, r.role, r.scope, r.branch];
  if (mode === "detection") return json([...base, r.start]);
  if (mode === "range") return json([...base, r.start, r.end]);
  return json([...base, r.name, r.start, r.end]);
}
export function measure(expected, actual, mode = "name") {
  const unused = actual.map((_, i) => i),
    matches = [],
    unmatched_expected = [];
  for (const e of expected) {
    const at = unused.findIndex((i) => identity(e, mode) === identity(actual[i], mode));
    if (at < 0) unmatched_expected.push(e);
    else matches.push({ expected: e, actual: actual[unused.splice(at, 1)[0]] });
  }
  const unmatched_actual = unused.map((i) => actual[i]);
  const TP = matches.length,
    FP = unmatched_actual.length,
    FN = unmatched_expected.length;
  return {
    TP,
    FP,
    FN,
    precision: TP + FP ? TP / (TP + FP) : null,
    recall: TP + FN ? TP / (TP + FN) : null,
    support: {
      expected: expected.length,
      actual: actual.length,
      precision_denominator: TP + FP,
      recall_denominator: TP + FN,
    },
    matches,
    unmatched_expected,
    unmatched_actual,
  };
}
export function aggregate(metrics) {
  const sum = (k) => metrics.reduce((a, m) => a + m[k], 0),
    TP = sum("TP"),
    FP = sum("FP"),
    FN = sum("FN");
  const macro = (k) => {
    const xs = metrics.map((m) => m[k]).filter((x) => x !== null);
    return {
      value: xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null,
      defined: xs.length,
      null_excluded: metrics.length - xs.length,
    };
  };
  return {
    TP,
    FP,
    FN,
    support: { expected: TP + FN, actual: TP + FP },
    micro: { precision: TP + FP ? TP / (TP + FP) : null, recall: TP + FN ? TP / (TP + FN) : null },
    macro: { precision: macro("precision"), recall: macro("recall") },
  };
}
export function evaluate(f, dialect, observed) {
  const common = { fixture: f.id, dialect };
  const gold = (r) => ({ ...common, ...r, start: r.anchor.start, end: r.anchor.end });
  const defs = f.definitions.filter((r) => r.validity === "valid").map(gold);
  const valid = f.sites.filter((r) => r.validity === "valid"),
    invalid = f.sites.filter((r) => r.validity === "invalid");
  const siteGold = (r) => ({ ...common, ...r, start: r.site.start, end: r.site.end });
  // Invalid overlap wins classification; expected valid sites are never removed.
  const overlaps = (a, b) =>
    a.start === a.end ? a.start >= b.start && a.start < b.end : a.start < b.end && a.end > b.start;
  const invalidFor = (s) =>
    invalid.filter((r) => overlaps(s, { start: r.site.start, end: r.site.end }));
  const isInvalid = (s) => invalidFor(s).length > 0;
  const sites = observed.sites.filter((s) => !isInvalid(s));
  const queryCalls = observed.query_calls.filter((c) => !isInvalid(c));
  const targets = sites.flatMap((s) => (s.target ? [{ ...s, ...s.target }] : []));
  const metrics = {
    walker_definitions: measure(defs, observed.definitions),
    tags_definitions: measure(defs, observed.query_definitions),
    site_detection: measure(valid.map(siteGold), sites, "detection"),
    full_site_range: measure(valid.map(siteGold), sites, "range"),
    structured_name: measure(valid.map(gold), targets),
    highlights_name: measure(valid.map(gold), queryCalls),
  };
  const negativeOutputs = [
    ...observed.sites.map((s) => ({ ...s, series: "walker" })),
    ...observed.query_calls.map((c) => ({ ...c, series: "highlights" })),
  ].filter((s) => f.negatives.some((n) => s.start >= n.anchor.start && s.start < n.anchor.end));
  return {
    metrics,
    diagnostics: {
      invalid: {
        expected: invalid.map(siteGold),
        observed: observed.sites.filter(isInvalid),
        query_calls: observed.query_calls.filter(isInvalid),
        overlaps: observed.sites.filter(isInvalid).map((actual) => ({
          actual,
          invalid: invalidFor(actual).map((r) => r.id),
          valid: valid
            .filter((r) => overlaps(actual, { start: r.site.start, end: r.site.end }))
            .map((r) => r.id),
        })),
        detection: measure(invalid.map(siteGold), observed.sites.filter(isInvalid), "detection"),
        full_range: measure(invalid.map(siteGold), observed.sites.filter(isInvalid), "range"),
      },
      partial_range: metrics.full_site_range.unmatched_expected.flatMap((e) =>
        metrics.full_site_range.unmatched_actual
          .filter((a) => a.start < e.end && a.end > e.start)
          .map((a) => ({ expected: e, actual: a, primary_TP: false })),
      ),
      opaque: observed.sites.filter((s) => s.structure === "opaque"),
      semantic_unresolved: observed.sites,
      negative: {
        passed: negativeOutputs.length === 0,
        FP: negativeOutputs.length,
        outputs: negativeOutputs,
      },
      recovery_outside_valid: sites.filter(
        (s) => !s.error_ancestor && s.recovery_within.length === 0,
      ),
      all_valid_sites_remain_structured_denominator: valid.length,
    },
  };
}
export function summaries(rows) {
  return Object.fromEntries(
    ["vba", "vb6"].map((d) => [
      d,
      Object.fromEntries(
        metricNames.map((k) => [
          k,
          aggregate(rows.filter((r) => r.dialect === d).map((r) => r.evaluation.metrics[k])),
        ]),
      ),
    ]),
  );
}
export function validateReport(report, ann, root = resolve(import.meta.dirname, "../..")) {
  objectKeys(
    report,
    ["format_version", "status", "policy", "provenance", "limitations", "results", "summary"],
    "report",
  );
  assert(
    report.format_version === FORMAT_VERSION &&
      report.status === "ok" &&
      report.policy === "report-only-no-accuracy-threshold",
    "Invalid report header",
  );
  assert(
    report.provenance &&
      /^[a-f0-9]{40}$/.test(report.provenance.revision) &&
      hash(report.provenance.annotation_sha256) &&
      hash(report.provenance.format_sha256),
    "Invalid report provenance",
  );
  assert(json(report.limitations) === json(LIMITATIONS), "Invalid report limitations");
  const p = report.provenance;
  objectKeys(
    p,
    [
      "revision",
      "tree",
      "worktree_status",
      "execution",
      "node",
      "platform",
      "arch",
      "cli",
      "abi",
      "annotation_sha256",
      "format_sha256",
      "input_sha256",
      "files",
      "generation_owner",
      "native_cache",
      "independent_annotation_review",
    ],
    "report provenance",
  );
  objectKeys(p.files, provenancePaths(ann), "input provenance hashes");
  validateExecution(p.execution);
  assert(
    p.generation_owner === GENERATION_OWNER &&
      p.independent_annotation_review === ann.independent_review,
    "Invalid measurement provenance policy",
  );
  assert(
    /^v\d+\.\d+\.\d+$/.test(p.node) &&
      ["win32", "linux", "darwin", "aix", "freebsd", "openbsd", "sunos", "android"].includes(
        p.platform,
      ) &&
      ["x64", "arm64", "arm", "ia32", "ppc64", "s390x", "riscv64", "loong64"].includes(p.arch),
    "Invalid toolchain provenance format",
  );
  absolutePath(p.native_cache);
  assert(
    p.revision === git(root, "rev-parse", "HEAD").trim() &&
      p.tree === git(root, "rev-parse", "HEAD^{tree}").trim(),
    "Report revision/tree mismatch",
  );
  for (const [path, value] of Object.entries(p.files ?? {})) {
    assert(
      resolve(root, path).startsWith(resolve(root) + sep) &&
        hash(value) &&
        digest(readFileSync(resolve(root, path))) === value,
      "Report input hash mismatch",
    );
  }
  assert(
    p.annotation_sha256 === p.files["test/extraction/annotations.json"] &&
      p.format_sha256 === p.files["test/extraction/report-format.json"] &&
      p.input_sha256 === digest(JSON.stringify(p.files)),
    "Report provenance hash mismatch",
  );
  assert(
    json(p.worktree_status) === json(worktreeStatus(root, p.revision, p.files)),
    "Measured input worktree status mismatch",
  );
  validateInvocation(p.cli, p, { dialect: "vba", label: "version", args: ["--version"] });
  assert(
    typeof p.cli?.stdout === "string" &&
      typeof p.cli.stderr === "string" &&
      p.cli.stdout.trim() === "tree-sitter 0.26.9" &&
      p.cli.status === 0 &&
      p.cli.error === null &&
      p.cli.signal === null &&
      p.abi === 15,
    "Invalid pinned CLI provenance",
  );
  assert(
    Array.isArray(report.results) &&
      report.results.length === ann.fixtures.reduce((n, f) => n + f.dialects.length, 0),
    "Missing report rows",
  );
  const seen = new Set();
  for (const r of report.results) {
    objectKeys(
      r,
      [
        "fixture",
        "dialect",
        "source_sha256",
        "cst",
        "captures",
        "raw",
        "nodes",
        "recovery",
        "observed",
        "evaluation",
      ],
      "report row",
    );
    objectKeys(r.raw, ["parse", "tags", "highlights", "folds"], "raw series");
    objectKeys(r.captures, ["tags", "highlights", "folds"], "capture series");
    objectKeys(
      r.observed,
      ["definitions", "sites", "query_definitions", "query_calls"],
      "extraction series",
    );
    const f = ann.fixtures.find((f) => f.id === r.fixture);
    const key = `${r.dialect}/${r.fixture}`;
    assert(f && f.dialects.includes(r.dialect) && !seen.has(key), "Invalid/duplicate report row");
    seen.add(key);
    assert(
      r.source_sha256 === f.source_sha256 &&
        r.observed &&
        r.raw &&
        r.captures &&
        Array.isArray(r.recovery),
      "Invalid report observation",
    );
    for (const k of ["definitions", "sites", "query_definitions", "query_calls"])
      assert(Array.isArray(r.observed[k]), "Missing extraction series");
    for (const a of Object.values(r.observed).flat()) {
      assert(
        a.fixture === f.id &&
          a.dialect === r.dialect &&
          nonempty(a.role) &&
          nonempty(a.scope) &&
          branchValid(a.branch) &&
          Number.isSafeInteger(a.start) &&
          Number.isSafeInteger(a.end) &&
          a.start >= 0 &&
          a.end >= a.start,
        "Malformed extracted record",
      );
    }
    for (const k of ["parse", "tags", "highlights", "folds"])
      assert(
        r.raw[k] &&
          typeof r.raw[k].stdout === "string" &&
          typeof r.raw[k].stderr === "string" &&
          (k === "parse" ? [0, 1].includes(r.raw[k].status) : r.raw[k].status === 0) &&
          r.raw[k].signal === null &&
          r.raw[k].error === null,
        "Missing/invalid raw CLI evidence",
      );
    const source = readFileSync(resolve(root, f.source), "utf8"),
      path = r.raw.parse.args?.at(-1);
    validateInvocation(r.raw.parse, p, {
      dialect: r.dialect,
      label: `${r.dialect}/${f.id}/parse`,
      args: ["parse", "--cst", { path: f.source }],
      source: f.source,
    });
    assert(
      nonempty(path) &&
        r.raw.parse.args.length === 3 &&
        r.raw.parse.args[0] === "parse" &&
        r.raw.parse.args[1] === "--cst",
      "Invalid parser invocation provenance",
    );
    const cst = parseCLI(r.raw.parse, f.recovery, source, path),
      nodes = positionedNodes(cst, source),
      captures = {};
    for (const kind of ["tags", "highlights", "folds"]) {
      const query = queryPath(r.dialect, kind);
      validateInvocation(r.raw[kind], p, {
        dialect: r.dialect,
        label: `${r.dialect}/${f.id}/${kind}`,
        args: ["query", { path: query }, { path: f.source }],
        source: f.source,
        query,
      });
      assert(
        r.raw[kind].args?.[0] === "query" &&
          r.raw[kind].args.length === 3 &&
          absolutePath(r.raw[kind].args[2]) === absolutePath(path),
        "Invalid query invocation provenance",
      );
      captures[kind] = captureMultiset(r.raw[kind].stdout, source, nodes, r.raw[kind].args[2]);
    }
    assert(json(captures) === json(r.captures) && cst === r.cst, "Raw capture/CST report mismatch");
    const extraction = extract(cst, source, captures, f.id, r.dialect);
    assert(
      json(extraction) === json({ nodes: r.nodes, recovery: r.recovery, observed: r.observed }),
      "Report extraction does not recompute",
    );
    assert(
      json(r.evaluation) === json(evaluate(f, r.dialect, r.observed)),
      "Report metrics/diagnostics do not recompute",
    );
  }
  assert(
    json(report.summary) === json(summaries(report.results)),
    "Report summary does not recompute",
  );
  return report;
}
