# ADR 0009: Ship Minimal Code Intelligence Queries with Match Groups

## Status

Accepted (owner approved Item178 e1709 recommended scope; implementation Issue #82)

## Context

Design [Issue #81](https://github.com/harumiWeb/tree-sitter-vba/issues/81)
observed three missed tags definitions per dialect on six source-first fixtures.
ADR 0007 observes flat capture multisets, which cannot detect a changed pairing
between conditional headers and accessor roles. ADR 0008's benchmark is test-only
and does not establish an accuracy threshold or a consumer API.

## Decision

Append conditional declaration and Event tags. Event uses the standard method
category; custom symbols retain its precise event role. Ship shared symbols
(role/name/owner) and calls (site/callee/opaque) resources through a separate,
explicit dialect registry. Do not add custom keys to `tree-sitter.json`.

Preserve individual match groups as multisets of typed positioned captures,
rooted by query-declared node types and CST field ownership. Ignore pattern and
capture emission order for compatibility. Preserve repeated and duplicate groups;
never resolve coextensive nodes by picking the first range match.

Observe registry/resource hashes, source fixtures, flat captures and grouped
partitions as review differences with exact base/input-bound approvals under
ADR 0007. Keep existing CST/schema checks and benchmark formats. During first
introduction run the old trusted checker for its existing contracts plus the
candidate pack checker as an explicitly new observation requiring owner review.
Later bases run the base-owned pack checker, including removal checks; no permanent
bootstrap or waiver is permitted. A manifest is review content, not authentication.

For Issue82 correction pushes before merge, a single exact manifest cannot bind
both the PR main merge-base and push's previous feature head. Use that same fixed
main merge-base for the pack comparison only, under the specifically reviewed
branch/ancestry/registry/checker/approval conditions in the spec. Keep legacy CST
before/after unchanged. Fetch main and stop this override once it owns the pack;
do not select an old baseline for main pushes, later bases or resource removals.
This bounded correction was explicitly approved during PR #85 CI remediation.

## Alternatives considered

- Metadata captures now: repeated conditional fields risk header cross-products;
  defer type/visibility/modifiers until separately specified and demonstrated.
- Flatten or deduplicate matches: loses pairing and repeated same-owner headers.
- Infer opaque callees from text: fabricates parser structure and masks ambiguity.
- New Go embed/release APIs: unnecessary for resource-path npm/repository delivery.
- Multiple-base manifests or accepting stale/unused entries: broaden the approval
  contract unnecessarily. A bounded introduction selection keeps the exact checker
  unchanged, at the cost of explicit migration pins and fail-closed ref checks.

## Consequences

Consumers must derive scope, branches, shared bodies, accessor context and recovery
from CST ownership. Calls remain syntactic, with call/index/default-property and
binding unresolved. Go vendor and standalone Wasm do not include queries. Limited
source-first tests require independent review; successful small samples do not
guarantee general accuracy. Public capture changes normally need a minor 0.x
release; this work makes no version bump or publication.

Evidence: `queries/code-intelligence.json`, `test/query-pack/`,
`scripts/check-query-pack.mjs`, and
[the contract](../specs/code-intelligence-queries.md).
