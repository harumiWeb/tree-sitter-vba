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
