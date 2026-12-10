# ADR 0007: Observe and Approve Public CST Differences

## Status

Accepted (owner approved Item124 e1359, implemented by Item127)

## Context

ADR 0001 establishes useful node/field contracts; ADR 0004 permits raw CST
changes when xlflow migrates without losing lint behavior. Neither tracked
`node-types.json` nor a clean parse detects changed ownership, positions or
query captures. The existing VB6 highlights entrypoint does not compile:
`ptrsafe_modifier` is VBA-only. Both dialects track generated node-types
(ADR 0002); schema comparison does not require generating parsers.

## Decision

Add a change-observation and exact-approval gate, complementing ADR 0004.
Raw CST changes remain possible. Preserve its cross-repository xlflow lint
validation requirement; parser-only checks do not prove lint compatibility.

Observe every schema identity (dialect, spelling, named), field, type set,
cardinality and supertype membership. Report pure node/optional-field additions
without blocking. Conservatively require review of existing structure changes.
Also observe ordered positioned CSTs and capture multisets on three small,
human-authored fixtures per dialect. These are representative observations,
not a promise to freeze all recovery details or guarantee every downstream use.

Compare fixed Git base/head blobs, check generated schema freshness separately,
and execute each revision's generated parser for runtime comparisons. An exact
manifest binds individual canonical before/after IDs to the base SHA, candidate
contract-input digest, explanation, migration and expiry. It is reviewed PR
content, not owner authentication. CI prefers the base checker after bootstrap;
candidate workflow/checker changes and fork results still require owner review.
Never execute candidate code with secrets through `pull_request_target`.

Keep one public release version. In 0.x, public structure/capture changes
normally require a minor release and migration guidance; repairs within the
contract may be patch releases. Only the JSON report format has its own version.
This implementation changes no release version and makes no 1.0 declaration.

## Alternatives considered

- Freeze every raw CST: would contradict ADR 0004 and obstruct valid syntax.
- Check schema only: misses query-only changes and child/range regressions.
- Allow all changes to a node: hides unrelated changes behind broad waivers.
- Separate public CST/query versions: adds release coordination without evidence
  that the first gate needs it.
- Full serializer, semantic call graph or new Query Pack: beyond this first PR.

## Consequences

Reviewers get exact differences and explicit migration context, including the
known one-time VB6 query repair. Additional runtime/compiler work makes this
gate slower than schema-only checks. CLI pretty output is pinned to 0.26.9 and
is not a public serialization format. The fixtures cannot prove complete call
extraction: VBA opaque calls stay explicitly unresolved; calls are unbound
syntactic candidates. Expanding fixtures, independent consumer matrices and
release/tag automation remain follow-ups.

Implementation and acceptance evidence: `scripts/cst-contract-diff.mjs`,
`scripts/check-cst-contract.mjs`, `test/cst-contract-diff.test.mjs`,
`test/contracts/cases.json`, and [the spec](../specs/cst-compatibility.md).
