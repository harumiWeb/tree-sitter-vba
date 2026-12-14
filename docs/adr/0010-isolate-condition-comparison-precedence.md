# ADR 0010: Isolate Comparison Precedence in Conditions

## Status

Proposed

## Context

Issue #99 records comparisons swallowing lower-precedence logic in If, Case,
loop and conditional-compilation conditions. The same text in a value or
argument can already have the required tree. The shared comparison also
supports existing argument forms that depend on its unrestricted right side.

A scratch repair restricting both comparison operands made the existing
`Call Sink((7) = CByte(code And &HFF) Xor mask(1))` recover. Restricting only
the left side and adding direct condition entries repaired the original
sixteen cases, but the 481-example differential found statement splits in
LibJSON and an indexed assignment read as a call in Wasabi. Both files still
parsed without recovery. Their complete module inputs are required controls;
the small indexed-assignment corpus alone did not expose the change.

Scoring generic and condition alternatives by logical leaves or nested binary
nodes is also insufficient. A longer Boolean prefix changes the number of
scores, and a right-associated tree can contain more condition binary nodes
than its left-associated alternative. This cannot establish precedence for
arbitrary expression lengths.

## Decision

Keep the existing value, argument and shared comparison rules, including their
call/assignment scores. Isolate condition comparisons and Not behind hidden
rules, aliasing their results to existing public nodes and fields.

Separate the legacy pure/group entry from the marked left-operand entry.
Only bare comparisons seed a shared marked logical recursion, using static
operator precedence and left associativity. Retain the original pure/group
reduction paths: a pure Boolean prefix stays `binary_expression`, and a
comparison-bearing connection uses `condition_binary_expression`. A parenthesis
does not itself mark an expression. The distinction is grammatical and performs
no type checking or semantic evaluation.

Explicit groups remain full expressions. Preserve the existing parenthesis
alias under Not, condition groups and the expression groups in Case Is/To.
Prefer the complete condition at the generic explicit-parenthesis boundary,
rather than scoring every logical item. This does not change the existing
public call score or grant permission to widen bare Case Is/To operands.

Share the marked recursive reduction instead of duplicating the full logical
hierarchy. The latter preserved observed trees but exceeded the Wasm gate by
117,195 bytes; the shared recursion produces 7,845,855 bytes under the unchanged
7,864,320-byte gate. Simply merging the pure/marked entry or inlining the marked
left entry loses family/reduction distinctions. Keep the fixed 6,500 compaction
boundary, exact raw/packed pins and independent table proof.

## Consequences

The internal condition grammar is larger and duplicates arithmetic/precedence
structure. Future expression changes must check both routes, with source-first
corpus/runtime expectations and full-module ownership controls. This cost is
preferable to changing already consumed value/call trees as a side effect.

Public names and fields remain stable, but corrected nesting and whole-node
captures require migration review. Pure Boolean families and explicit groups
are controls, not an excuse to unify all logical node kinds. ADR0001, ADR0004,
ADR0005 and ADR0007 remain in force; this decision neither supersedes their
compatibility requirements nor approves any exact contract difference.

See `docs/specs/comparison-condition-boundary.md`, both dialects'
`test/corpus/comparison_boundary.txt`,
`test/comparison-boundary-runtime.test.mjs`,
`test/realworld-comparison-ownership.test.mjs`, and
`common/define-grammar.js`. Independent review and measured generation,
positioned CST/capture, table, native/Wasm and browser results determine whether
the proposed implementation can be accepted.
