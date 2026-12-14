# Logical value expression grouping (Issue #95)

VBA's precedence is arithmetic, comparison, `Not`, `And`, `Or`, `Xor`,
`Eqv`, `Imp`; all binary operators associate left to right. Parentheses
override that ordering. See [MS-VBAL 5.6.9.1](https://learn.microsoft.com/en-us/openspecs/microsoft_general_purpose_programming_languages/ms-vbal/24cb214a-ef26-4e36-973d-43f715c8b127)
and the [VBA language reference](https://learn.microsoft.com/en-us/office/vba/language/reference/user-interface-help/operator-precedence).
The shared grammar applies the repaired And/Or grouping in both dialects.
This establishes syntactic grouping, not runtime coercion or evaluation results.

## Repair and public CST migration

At main `59f98bf8ebd4e585f3e3c1c4412abb049a8aa927`, the assignment
`x = 1 = 1 Or 2 = 2 And 3 = 3` produced an outer
`logical_value_expression` for `And`, with a left logical child spanning
`1 = 1 Or 2 = 2`. Both dialects accepted that incorrect grouping without
ERROR/MISSING. The repair produces outer `Or` with a right logical child
spanning `2 = 2 And 3 = 3`. The same repair applies to argument values and
longer alternating sequences. The corpus checks those trees, Not operands,
different comparison operators, arithmetic operands and explicit parentheses.
Only Or gains right recursion; And keeps its existing left recursion. The
corpus also preserves indexed assignments beside nested bitwise calls, such
as `frame(7) = CByte(code And &HFF) Xor mask(1)`, and a paired explicit call.

The earlier Case repair (#83/#84) routes Case values through condition
expressions; it did not change this separate value-expression rule. This
repair retains those Case trees and the existing condition expression route.

No named node, field, schema child type or query resource is added or removed.
`logical_value_expression` remains binary with two named children and hidden
And/Or tokens. Read the source gap between the children to obtain the operator;
do not assume that a token child or operator field exists. A downstream AST
may intentionally normalize the three logical node families into one binary
kind and preserve explicit grouping nodes. That adaptation is distinct from
repairing incorrectly grouped operands.

Consumers must traverse the new nesting and use current byte ranges. Custom
queries capturing whole logical value nodes will capture a different inner
subtree range. The bundled highlight capture multisets remain unchanged in the
paired fixtures; comparison captures retain their operand ranges. Explicit
parentheses remain barriers; parenthesis
node names still depend on condition/value context. If statements retain their
existing single-line consequence/alternative fields and multiline fragment
representation; this change does not select or evaluate branches.

Public nesting/capture changes normally require a minor 0.x release under the
CST policy. This repair does not change the package version or grant exact
contract approvals. Downstream consumers still need their own migration tests.

## Known boundaries

This narrow repair does not make every logical condition correct. On the fixed
main above, `If Not a = b Or c = d And e = f Then ...` can put `Or` inside a
comparison operand. `If True Or 1 = 2 And False Then ...` and
`If True Or False And 1 = 2 Then ...` also expose incorrect comparison grouping.
The same cases occur in Case contexts and remain unchanged by this repair.
They are addressed by the separate Issue #99
[condition/comparison boundary](comparison-condition-boundary.md) repair. Pure Boolean
`Not True And False Or True`, ordinary comparison conditions, and explicit
parenthesis controls are tested independently; a clean parse alone does not
prove correct grouping. No new Excel or VB6 compiler observation is claimed.

VBA's existing restriction on unparenthesized chained comparisons remains;
VB6 retains its separate chained-comparison allowance. Numeric/bitwise, mixed
Boolean/numeric and Null semantics, Xor/Eqv/Imp redesign, and exposing hidden
tokens are outside this repair.

## Generated table maintenance

CLI 0.26.9 / ABI 15 generates 16,069 VBA states and 4,254 VB6 states for this
repair. The VBA raw dense boundary is 7,536; the reviewed compact boundary
remains 6,500. Raw/packed hashes, exact state constraints, independent C proof
expectations and the tracked Go C copy must move together. No strict hash,
width/range, corruption control or Wasm budget check is relaxed.
