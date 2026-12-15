# Comparison boundaries in conditions (Issues #99, #101 and #102)

At base `312153d10a6c372fac0b4ce19c9b26bc9e425e3c`, both dialects
accepted `If True Or 1 = 2 Then ...` and ordinary `Case True Or 1 = 2`
without recovery, but grouped them as `(True Or 1) = 2`. Conditions
containing `Not` could likewise put a preceding logical subtree inside a
comparison operand. The four original cases and four reductions are covered
in both dialects; a successful parse alone does not establish precedence.

## Shared condition boundary and retained value routes

The shared grammar gives condition consumers a private comparison route whose
unparenthesized operands contain primaries, signs and arithmetic. Existing
public `comparison_expression` nodes and `left`, `operator`, `right` fields
are retained through aliases. VB6 retains its left-associative comparison
chains; VBA retains its separate restriction. Explicit parentheses remain
barriers and admit complete expressions.

A prefix `Not` can also start the right operand. MS-VBAL
[5.6.9.5.1](https://learn.microsoft.com/en-us/openspecs/microsoft_general_purpose_programming_languages/ms-vbal/34660fe0-2ce9-4526-b0c3-00613c9fa19e)
admits an expression on either side of equality.
[5.6.9.8.1](https://learn.microsoft.com/en-us/openspecs/microsoft_general_purpose_programming_languages/ms-vbal/16b00902-24c6-4b52-937e-61fae205557f)
defines prefix Not, while [5.6.9.1](https://learn.microsoft.com/en-us/openspecs/microsoft_general_purpose_programming_languages/ms-vbal/24cb214a-ef26-4e36-973d-43f715c8b127)
orders comparison above Not and Not above And. The two private unary
routes preserve this distinction. In `a = Not b = c And d`, the first
comparison owns a right unary containing `b = c`, and And remains outside.
In `Loop While Found = Not Negate` the condition extends through Negate.
The query must never capture that operand as a separate call. Calls within
the operand and following statements keep their usual captures.

Only bare comparisons seed the marked logical recursion. Static precedence
orders comparison, Not, And, Or, Xor, Eqv, Imp, with left-associative binary
operators. The marked left entry retains its own reduction, separate from the
legacy pure/group entry. These paths reuse the private pure-value expression
route rather than duplicating a hierarchy of pure logical operators. A long pure prefix retains
`binary_expression`, while its connection to a comparison uses
`condition_binary_expression`. No precedence score is calibrated to the length
of a prefix or the number of groups.

The distinction is syntactic. A value-shaped parenthesis can contain a complete
condition while remaining a value operand outside it. Explicit condition
groups retain the original pure/group reductions and public group family.
In particular, `Not (group)` uses the value-shaped parenthesis route; it must
not make a pure outer logical expression become a condition binary merely
because it contains a parenthesis. Bare `Not comparison` has its separate
condition route. Corpus and source-first tests preserve these distinctions.

The original public comparison, value, argument and call rules retain their
existing graph. Their public condition-binary and condition-parenthesis
recursion is closed through a private copy of the old condition entry. This
prevents the new condition groups from entering value/call parsing and changing
existing statement boundaries. Call scores are unchanged. The existing
`Call Sink((7) = CByte(code And &HFF) Xor mask(1))` route, LibJSON indexed
assignments, and Wasabi/WebDriver statement ownership have separate controls.
Known unrelated call-versus-assignment limitations are preserved.

Leading `Case Is` and `Case ... To ...` keep the original pure binary/unary
expression structure and the existing shared comparison under Not. A private
primary boundary substitutes the corrected explicit parenthesis; it does not
add bare comparison-bearing operands. Ordinary Case lists, ranges, `Case Else`,
If branch fields, loop consumers and directive consumers retain their owners.

## Public CST and capture migration

`Not a = b Or c = d And e = f` has outer
`condition_binary_expression` Or, with left `unary_expression` Not containing
`a = b`, and right condition And joining `c = d` and `e = f`.
`True Or False And 1 = 2` has outer condition Or, then right condition And,
then its comparison. Comparisons no longer own the preceding unparenthesized
logical prefix. Existing explicit grouping nodes remain visible.

No public node, field or schema child type is introduced. The condition, value
and generic logical node families remain distinct. Logical tokens remain
hidden: consumers read the operator from the source gap between children.
They must traverse the corrected nesting and refresh whole-node byte ranges;
unchanged node names do not imply unchanged CST or capture results.

Bundled highlights capture whole `condition_binary_expression` nodes as
`@operator`. Their count and inner ranges can change when an incorrectly
grouped comparison becomes a condition. Custom whole-node binary, comparison
and unary captures can likewise change. Comparison operator captures use the
current `operator` field interval. Consumers normalizing the logical families
to one AST kind should retain explicit grouping and recheck source positions
and If/Case ownership in their migration tests.

Fixed-base CST/schema and Query Pack differences retain their exact approval
requirements. This specification grants no approvals and does not alter the
Wasm budget or the compact dense boundary of 6500. The shared marked expression
unit avoids multiplying reductions across separately expanded logical tiers.
The VBA parser measured for Issues #101 and #102 had 17,357 states, 440 symbols
and raw dense boundary 8,112. Its compact Wasm was 7,859,640 bytes.
See [parser table storage](parser-table-layout.md) for the current layout.
These are artifact measurements,
not a bound on every future grammar change.

## Verification boundaries

`test/comparison-boundary-runtime.test.mjs` checks source-authored trees,
comparison fields, byte intervals, LF/CRLF, Japanese identifiers, non-BMP
comments, branch fields, loop/directive contexts, groups and invalid-input
recovery with a later procedure. It includes long pure prefixes and pure Not
groups. The real-world ownership test parses complete modules and retains
the full statement ranges on previously sensitive WebDriver/Wasabi lines.

The 481-example positioned CST/capture comparison supplements these controls;
legacy input bytes must not be silently transcoded to UTF-8. The known LibJSON
pretty-display decoder limitation must be reported separately from the strict
named-tree ownership checks. These tests establish syntax and observed CST
behavior, not evaluation, coercion, compiler acceptance, binding or performance.
