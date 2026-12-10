# Migration: first public CST contract gate

This change does not alter grammar, parser C, node-types, ABI or package/release
version (0.14.6). There is no new public contract version.

VB6 consumers that previously loaded `queries/highlights.scm` must load
`queries/highlights-vb6.scm`, as selected by `tree-sitter.json`. The old shared
query fails to compile at the VBA-only `ptrsafe_modifier`; the new VB6 file
omits only that pattern. The pattern cannot match VB6 nodes. All remaining
patterns, captures and ranges are retained. VBA entrypoint/captures and shared
tags/folds remain unchanged. No grammar shim or unknown-node filter is used.

The first comparison against exact main `34d5d0d9ad4c6b77352105944d482ab074544d5d`
records each representative VB6 highlights compile-error-to-capture transition
in an exact manifest, alongside initial fixture additions. This acknowledges
the prior failure rather than claiming identical successful baseline captures.
Future bases use ordinary comparisons and reject unused bootstrap approvals.

Downstream semantic consumers still need their own tests. xlflow lint behavior
remains governed by ADR 0004; no xlflow implementation change is part of this
query repair. Opaque calls still have no guaranteed callee field, and fixture
candidate observations are syntactic and unbound.

## Minimal Code Intelligence Query Pack (Issue #82)

This later extension appends conditional Sub/Function/Property and Event tags;
old capture names/ranges/multiplicity remain. Conditional headers repeat the
same declaration owner range, once per name occurrence. Event uses standard
`definition.method`; obtain its precise `symbol.event` role from the new shared
symbols resource. Consumers should load the explicit
`queries/code-intelligence.json` registry for tags/symbols/calls and process
match-local pairing instead of flat name/accessor joins. See
[the full capture contract](code-intelligence-queries.md).

The new calls resource retains whole callee wrappers and opaque sites. Keep
array/Function/default-property distinctions unresolved. Query output does not
select conditional branches or determine scope/shared-body/recovery context;
the consumer example illustrates those CST responsibilities. No regex callee
fallback, Go embed API or automatic query inclusion in standalone Wasm is added.

Compatibility adds resource/vocabulary/group-partition observations in a separate
test-only series. The legacy base checker still protects its established
contracts during introduction; the candidate pack checker and registry change
require owner review. After merge the base-owned pack checker protects later
comparisons. Exact manifests are not owner authentication. Bind pack approvals
before legacy approvals to avoid circular inputs, remove consumed entries on
the next base, and retain each difference's reason/migration/expiry.

Public capture additions normally require a minor 0.x release. This implementation
does not bump package version, tag or release. Parser/grammar/node-types/ABI,
raw/packed table pins, Go C and the Wasm size gate are unchanged.
