# Inline Statement Sequences

## Purpose

The grammar accepts VBA's colon-separated statements in procedure bodies and
models their control-flow ownership. This includes nested single-line loop
forms, multi-counter `Next` terminators, and multi-statement single-line `If`
branches.

## Supported forms

- `For`, `For Each`, `Do`, `While/Wend`, `With`, and single-line `If` can occur
  inside a colon-separated inline body.
- `For` and `For Each` can begin their body after a colon on the header line
  while placing `Next` on a later physical line. The combined body remains the
  loop's `body: block`; two or more header-line statements use an
  `inline_statement_sequence` inside that block.
- A colon-prefixed loop body may end its header line with a trailing colon.
  A nested `For` or `For Each` on that line keeps its own `Next`, and the outer
  loop retains the following terminator.
- Procedure statements already valid inline, including declarations, calls,
  assignments, and runtime statements, remain valid in those bodies.
- `Next i` and `Next j, i` are represented by
  `next_variables: next_variable_list`.
- When one `Next` closes a nested loop chain, `shared_next_for_body` keeps the
  outer loop structurally connected to the terminated inner loop.
- A single-line `If` emits `inline_statement_sequence` for each branch that
  contains two or more colon-separated statements.

## VB6 colon runs and branch ends

The `vb6` parser follows MS-VBAL 5.4.2.9 for single-line `If` branches, where
each branch is `[":"] statement *(":" [statement])`:

- A run of colons between statements is one `repeat1(":")`; `If c Then a:: b`
  is a two-statement sequence.
- A branch may end in colons (`If c Then x = 2:`, `If c Then GoSub L: 'note`).
  The trailing colons are anonymous children of the `single_line_if_statement`,
  so `consequence` and `alternative` keep their shape.
- Whether a colon run continues the sequence or ends the branch shows only
  after the run, so `inline_statement_sequence` has no associativity in VB6 and
  a declared conflict leaves the choice to GLR. Since a VB6 block requires a
  separator after every statement (ADR 0006), the reading that ends the branch
  early dies at the next statement: the `If` runs to the end of the line.
- The Then branch may be empty before `Else` (`If c Then Else x = 1`); the
  `consequence` field is absent then. `Else` may be followed by a colon.
- `Else` binds to the innermost `If`: `If a Then If b Then x: Else y` gives the
  inner `If` the alternative.
- A single-line `If` inside an inline loop takes the loop's terminator with the
  rest of the line (`For i = 1 To 2: If c Then x: Next`); VB6 rejects that
  ("Next without For"), and so does the parser.

The `vba` parser keeps the base shape.

## Exclusions

Block `If`, `Select Case`, conditional-compilation directives, labels, and line
numbers are not admitted as inline statements by this feature. Their placement
rules remain governed by their existing newline-sensitive grammar rules.

## Non-goals

The grammar does not validate that `Next` counters correspond to enclosing
loops, are in the correct order, or are otherwise semantically valid. That
validation belongs to VBE-compatible tooling or downstream analysis.
