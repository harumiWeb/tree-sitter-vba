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
Observed positive-length ranges with any positive overlap against an annotated
invalid interval are classified into invalid diagnostics **before** valid scoring.
For `[25,29)`, `[24,29)` is invalid-overlapping, while `[24,25)` and `[29,30)` only
touch endpoints and are not. Zero-width candidate points belong at the start or
inside the half-open interval, not at its end. A zero-width point is not silently
expanded into a site. Partial starts/ends keep their exact diagnostic FP/FN; overlap
never promotes them to TP. Diagnostic overlap links list every intersected invalid
and valid expected site. A broad observed range crossing invalid and healthy syntax
is diagnostic-only; it never removes the healthy **expected** site from its valid
denominator. A separate healthy observed successor remains eligible for matching.
Query name spans use the same overlap classification in their independent series.

MISSING ownership follows ordered CST depth, including zero-width boundary nodes;
this CST ownership is distinct from interval membership of a zero-width candidate.
An enclosing node's recovery does not contaminate a healthy sibling. All semantic
resolution remains `unresolved`, separate from syntactically `opaque` candidates.

## Execution, report and CI

After `pnpm generate`, run `pnpm test:extraction`, `pnpm test:extraction:runtime`,
then `pnpm bench:extraction`. Benchmark and tests do not regenerate parsers; existing
sequential check/CI owns generation. Do not run another generation over the same
checkout concurrently. The standalone benchmark consumes those generated artifacts
and records exact input hashes. Missing/invalid parser artifacts fail the real CLI.

The report includes fixed Git SHA/tree and scoped measured-input status, Node/CLI/platform/ABI,
annotation/extractor/position-adapter/query/report-format/input hashes, raw CLI
stdout/stderr/status/arguments, positioned CST, all real captures and all metric
records. Pinned CLI 0.26.9 runs with NO_COLOR and a private native-library cache.
PR79's strict parse/capture adapters handle its nine CST escapes and raw query text;
no unknown stdout row can be silently skipped. CLI/query/extraction failure exits 2
with an infra-failure report, never a successful empty capture set or low score.

Each raw invocation records Node command, CLI entry, cwd, argv, label and source/query
hashes. Query argv must identify exactly the kind/dialect's logical `queries/*.scm`
under the recorded measurement root (VB6 highlights uses `highlights-vb6.scm`). Source
argv must identify that row's annotated source; cwd must be that dialect directory.
The recorded hashes must equal the corresponding `provenance.files` entries. CLI
entry identifies `tree-sitter-cli/cli.js`, agrees across all invocations, and its
wrapper bytes match the installed pinned package. Node may resolve this wrapper
outside the project through a dependency junction; replay does not equate arbitrary
filesystem aliases. The raw source filename header is validated against its own argv.

Paths are absolute POSIX, drive-qualified Windows, or UNC paths. Windows separator
variants are accepted; spelling/case is preserved. Relative paths, drive-relative
paths, `.`/`..`, repeated separators and trailing separators are rejected. Original
measurement paths may no longer exist on the replay machine: relative input identities
and hashes are checked against the current replay checkout, while original absolute
argv/cwd are checked against the recorded measurement root. Consistency and a wrapper
hash are **not** proof that a process actually ran, an owner signature, or an approval.
Coordinated fabricated evidence cannot be authenticated by this local format checker.

`worktree_status` has fixed `hashed-inputs-v1` fields. It compares measured bytes for
exactly `provenance.files` with blobs in the fixed revision tree, recording differing
paths, revision blob IDs (null for absent inputs), and measured SHA-256. `clean` means
only these inputs equal that tree. Other tracked files, index/staging state and
untracked files outside these inputs are explicitly not observed. No raw porcelain
string or unrestricted clean-build claim is accepted. On replay, input hashes must
still equal the measured bytes; status is recomputed from those bytes and immutable
revision blobs, **not** unconditionally compared with current `git status`. Thus a
later non-input edit or different index does not invalidate a truthful snapshot;
restoring/changing a measured dirty input does invalidate it until its measured bytes
are restored. This says nothing about non-input status at measurement time.

The four exact small-sample limitations are fixed contract values, including no
general accuracy, active-branch/binding, performance/Excel/remote/third-party claims.
Generation ownership and copied annotation-review metadata are checked as well;
the latter records the annotation file's historical authoring status, not a new
reviewer's approval. Unknown or missing invocation/status/provenance fields fail.

`node scripts/benchmark-extraction.mjs --validate-report <report.json> --report <copy.json>`
revalidates input hashes, adapters, extraction, metrics and summaries without rerunning
the parser. Version 2 in `report-format.json` adds the strict invocation/scoped-status
contract; old version-1 reports remain historical evidence and are not accepted as
current reports. Annotation format version 1 and its source-first bytes stay unchanged.
The report version identifies this machine format only.
CI saves `build/extraction-benchmark.json` with read-only permissions. Low accuracy
alone does not fail CI. Invalid annotation/source hashes/report, CLI compilation,
generation or extraction errors fail. No future non-regression gate or numerical
threshold has been adopted. No speed, remote CI, real Excel or third-party accuracy
claim follows from these small-sample observations.
