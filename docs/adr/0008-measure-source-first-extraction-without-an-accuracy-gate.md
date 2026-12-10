# ADR 0008: Measure Source-first Extraction Without an Accuracy Gate

## Status

Accepted scope (owner approved Item146 e1507; implemented by Item148).
Independent annotation and implementation review remains pending.

## Context

ADR 0007 observes CST/capture changes but cannot establish extraction correctness.
A clean parse or a snapshot can preserve incorrect ownership. The Item146 pilot
found conditional/Event gaps in tags and opaque VBA calls. Its scope/branch axes
were not measured. Six authored inputs cannot justify general accuracy thresholds.

## Decision

Keep a small source-first human oracle and a limited test-only walker, measured
separately from released tags/highlights/folds queries. Require exact syntactic
scope/branch and UTF-8 identities, multiset matching, opaque and invalid diagnostics,
and reproducible raw evidence. Do not infer callee names from opaque source text.

Start with report-only CI artifacts: low accuracy does not fail CI; malformed
annotations/reports, execution, generation and extraction failures do. No accuracy
threshold or baseline non-regression gate is adopted. Parser generation remains
owned by the existing sequential build steps. Benchmark evaluation never generates.

Annotation updates require source reasons and review by a second person/agent
independent of authoring. The current author self-check is not independent review;
the coordinator conducts that review after this implementation. Preserve ADR 0007's
exact compatibility gate and migration obligations without waivers.

## Alternatives considered

- Use parser output as golden truth: repeats the implementation's own mistakes.
- Add a fixed threshold or freeze current scores: the tiny sample cannot justify it.
- Implement new product queries/binding or annotate all third-party code: exceeds
  the approved measurement scope and conflates syntax with semantic resolution.
- Use name-only matching: hides same-name branches, scope mistakes and duplicates.

## Consequences

Reviewers can inspect each TP/FP/FN and source anchor. Known gaps remain visible
without blocking development. Strict annotation/report validation and real CLI
execution add CI work; this is not a performance benchmark. ElseIf and broader
declaration/member syntax need explicit future fixtures before extending the limited
walker. The report format version is private machinery, not a CST/release version.

Evidence: `test/extraction/annotations.json`, `test/extraction-benchmark.test.mjs`,
`test/extraction-runtime.test.mjs`, `scripts/benchmark-extraction.mjs`, and
[the evaluation specification](../specs/extraction-benchmark.md).
