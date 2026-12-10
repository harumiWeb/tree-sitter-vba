# Extraction measurement inputs

Six small source-first authored MIT snippets, run in both dialects:

| Fixture | Human-expected units and source reason |
| --- | --- |
| normal | Sub Alpha; two distinct explicit Target sites; Items(1) unresolved call-or-index; Japanese/emoji comment and original CRLF |
| opaque | Sub OpaqueProbe; Foo with implicit-member argument and explicit Target; no inference from opaque text |
| conditional | Same in #If and #Else, branch-specific Attribute/Hit, shared SharedTarget body; Event Changed plus Attribute |
| metadata | VERSION/COM Object, designer resource 00AF and module Attribute: no definitions or calls in scope |
| recovery | Broken/Foo( is invalid; Later/AfterTarget is a healthy valid successor |
| properties | same spelling Value with distinct Get/Let roles; Store belongs to Let scope |

`annotations.json` is the manual meaning oracle. Its byte anchors were computed
from source only and locked in a separate commit **before** extractor execution.
`annotations.sha256` prevents accidental edits; changing both is not owner approval.
Every record has a source reason, scope, branch and exact anchor for transparent
review. `scopes` maps collective conditional headers without selecting an active one.
All six snippets originate in Item146's original MIT authored set; the shared call
was added in Item148 before parsing. PR79's three authored MIT contract inputs are
referenced controls, not third-party copied files. Their oracle stays unchanged.

Self-check is not independent review. Coordinator independent source/annotation
review remains pending. Update process: read original source, explain each meaning
change, save annotation and lock before parser execution, then have another reviewer
verify the source mapping. Do not generate expected records from CST/query captures,
edit goldens to fit output, remove opaque sites from denominators, or hide invalid
recovery diagnostics. Preserve original bytes, CRLF, license and provenance.

`extract.mjs` is a limited **test-only** walker; product tags/highlights/folds are
separate report series. `evaluate.mjs` validates and matches exact multisets.
See [the specification](../../docs/specs/extraction-benchmark.md) for matching,
zero denominators, micro/macro, partial spans, invalid/opaque policy and commands.
The benchmark is report-only with no accuracy threshold or future regression gate.
Report format 2 binds query/source argv, cwd and CLI entry to their recorded input
identity and hashes, fixes the small-sample caveats, and validates scoped input status
against the fixed Git revision. It checks consistency, not execution authentication.
Invalid-overlapping outputs stay diagnostic with exact FP/FN; broad outputs do not
remove healthy expected support. Zero-width/endpoints follow the documented half-open
rule, separately from MISSING ownership. The annotation format/bytes remain version 1.
Annotation/report/CLI/extraction failures still fail CI. A high score on this tiny
set cannot establish general precision/recall, semantic resolution or performance.
