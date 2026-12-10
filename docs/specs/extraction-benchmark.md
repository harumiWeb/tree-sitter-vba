# Source-first extraction measurement

This benchmark measures six authored snippets in each dialect. Its precision and
recall describe this fixed small sample only, never general extraction accuracy.
It complements [CST compatibility](cst-compatibility.md) and ADR 0007; it cannot
approve a CST/query change, waive a manifest identity, or replace consumer tests.
The policy is recorded in [ADR 0008](../adr/0008-measure-source-first-extraction-without-an-accuracy-gate.md).

## Inputs and review

`test/extraction/annotations.json` contains source SHA-256, original MIT provenance,
dialect applicability, explicit definition roles, call-site/name anchors, syntactic
scope, branch and valid/invalid/negative reasons. All offsets refer to the original
UTF-8 bytes, zero based and end exclusive. Line numbers are one based; columns are
UTF-8 bytes, zero based. Preserve the authored CRLF/Unicode control. Legacy bytes
are not supported by this first set; adding them requires original encoding/hash,
explicit transcode recipe and offset mapping, never silent normalization.

An author reads source first and saves meaning expectations before running a parser.
Position arithmetic may use source bytes; parser/query output must never generate
the oracle. Commit `annotations.json` and its `annotations.sha256` lock before
extractor execution. A second independent reviewer reads source and annotations,
including negative and invalid reasons. Updates require source-based justification,
a new lock, and another independent review. The initial Item148 annotations have
author self-check only; coordinator review is pending and required for acceptance.
PR79 normal/opaque/recovery fixtures remain separate independent MIT controls.

The initial roles are Sub, Function, Property Get/Let/Set and Event. Only roles with
authored examples are evidenced; Function/Set are supported by the walker but are
not claimed as covered. Definitions are name occurrences, not symbols after binding.
Calls are syntactic candidates, including call-or-index, never runtime call edges.

## Scope and branch identity

Module definitions use `module`. Procedure scope is `<role>@<header-name-byte-start>`.
Conditional procedures use the ordered comma-separated header name starts, so each
branch body and the common body share the same syntactic owner. Property Get and Let
stay different roles even with identical spelling. Branches are explicit lists:
`if@<group-start>`, `else@<group-start>`, `shared@<group-start>`. A group start points
to source `#If`. Common body after `#End If` is shared, not assigned to an active
header. The walker supports the authored #If/#Else shape only and fails on unsupported
conditional shapes instead of borrowing oracle scope. No active-condition selection
or semantic binding is performed. Scope/branch come from CST ownership, not annotation.

## Matching and metrics

Primary name identity is fixture, dialect, role, exact spelling, name range, scope
and branch. One-to-one multiset matching preserves repeated names: extra duplicate
outputs are FP. Wrong scope/branch/name/range produce FP+FN. Store every matched
expected/actual pair, every unmatched expected FN and unmatched actual FP.

`site_detection` compares site start plus fixture/dialect/role/scope/branch;
`full_site_range` also compares site end. `structured_name` compares the name range
for **every valid manually annotated site**, including opaque sites. Opaque sites
without structured targets remain FN in that denominator. Separate released-query
series (`tags_definitions`, `highlights_name`) never borrow the walker's missing names.
Folds are executed and stored without inventing a semantic accuracy oracle for them.

TP is exact matched count, FP unmatched output, FN unmatched annotation.
Precision = TP/(TP+FP); recall = TP/(TP+FN). A zero denominator is null with support,
never 1. A negative empty/empty input passes with FP=0, not perfect accuracy. Micro
sums counts before calculating rates; macro averages defined fixture-dialect rates
only and records defined/null-excluded counts. Dialect summaries stay separate.
Partial overlapping spans are diagnostic records and cannot become primary TP.

Invalid source intervals are excluded from valid primary metrics, independently of
parser recovery flags. Their detection/full-range and expected/observed records are
mandatory diagnostics. Healthy following definitions/calls stay in valid denominators.
Keep ERROR ancestors, descendant ERROR and MISSING/ERROR recovery within separate.
MISSING ownership follows ordered CST depth, including zero-width boundary nodes;
an enclosing node's recovery does not contaminate a healthy sibling. All semantic
resolution remains `unresolved`, separate from syntactically `opaque` candidates.

## Execution, report and CI

After `pnpm generate`, run `pnpm test:extraction`, `pnpm test:extraction:runtime`,
then `pnpm bench:extraction`. Benchmark and tests do not regenerate parsers; existing
sequential check/CI owns generation. Do not run another generation over the same
checkout concurrently. The standalone benchmark consumes those generated artifacts
and records exact input hashes. Missing/invalid parser artifacts fail the real CLI.

The report includes fixed Git SHA/tree and dirty status, Node/CLI/platform/ABI,
annotation/extractor/position-adapter/query/report-format/input hashes, raw CLI
stdout/stderr/status/arguments, positioned CST, all real captures and all metric
records. Pinned CLI 0.26.9 runs with NO_COLOR and a private native-library cache.
PR79's strict parse/capture adapters handle its nine CST escapes and raw query text;
no unknown stdout row can be silently skipped. CLI/query/extraction failure exits 2
with an infra-failure report, never a successful empty capture set or low score.

`node scripts/benchmark-extraction.mjs --validate-report <report.json> --report <copy.json>`
revalidates input hashes, adapters, extraction, metrics and summaries without rerunning
the parser. Version 1 in `report-format.json` identifies this machine format only.
CI saves `build/extraction-benchmark.json` with read-only permissions. Low accuracy
alone does not fail CI. Invalid annotation/source hashes/report, CLI compilation,
generation or extraction errors fail. No future non-regression gate or numerical
threshold has been adopted. No speed, remote CI, real Excel or third-party accuracy
claim follows from these small-sample observations.
