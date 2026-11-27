# ADR 0006: VB6 Statements Require Separators

## Status

Accepted

## Context

The shared core defines a block as `repeat1(choice(_statement_separator,
_statement))`. Nothing requires a separator between two statements, so GLR may
end a statement early and start a new one on the same line. The split parses
without an `ERROR` node, and which reading wins a dynamic-precedence tie can
depend on unrelated context such as a comment on the line before (issue #64).

Measured against a large real-world VB6 project (about 300 modules), the
`vb6` parser of v0.14.5 split more than 17,000 lines this way. Typical shapes:

- `arr(1).Name = x` as the call `arr(1)` plus the assignment `.Name = x`;
- `Set a = New Lib.Cls` as `New Lib` plus a call `.Cls`;
- `Loop Until (p - 1) Mod 8 = 0` as the condition `(p - 1)` plus a call to
  `Mod`;
- `If c Then a Else b` as the block-`If` fragments `If c Then`, `a`, `Else`,
  `b`;
- every single-line `If` with three or more statements ended after the
  second, leaving the rest of the line to the enclosing block, because
  `inline_statement_sequence` was left-associative.

The VBA parser fixed its form of #64 with a dynamic-precedence penalty on the
split's expression statement. In VB6 the split pieces are ordinary call and
assignment statements, which carry no penalty, so the same approach would mean
penalizing statements by position, and each new tie-break would move the
problem elsewhere.

## Decision

In the `vb6` parser every statement in a block ends at a newline or a colon,
as MS-VBAL 5.4.1 (`statement-block = *(block-statement EOS)`) defines it. The
block item is `seq(_statement, _statement_separator)`, plus separators alone
and an `_open_statement` that may be followed directly by another statement: a
label, `Else`, `ElseIf ... Then`, and the End token, which carries its own
newline. The same rule applies to `#If` bodies, conditional branch bodies and
colon-prefixed `For` bodies. The `vba` parser keeps the base rule; its trees
are a published contract (ADR 0001, ADR 0005).

The rules that the old block hid follow MS-VBAL as well:

- A colon run in a single-line `If` either continues the sequence or ends the
  branch, and only the token after the run shows which. The sequence carries no
  associativity in VB6; a declared conflict leaves the choice to GLR. A branch
  may end in colons, the Then branch may be empty before `Else`
  (MS-VBAL 5.4.2.9).
- A named label exists only at the start of a line (MS-VBAL 5.4.1.1). The
  grammar cannot see the line start, so the external scanner emits a zero-width
  `_label_start` there; to know whether a line was continued it also produces
  `newline`, `line_continuation` and the End token, which takes its newline,
  and keeps one byte of state.
- `Else`, `ElseIf`, `Loop`, `Next` and `Wend` are reserved words, except after a
  member operator and as `Type` or `Enum` member names (the `member` reserved
  set), so that a terminator never passes as a call to a procedure of that name.
- Every keyword is matched as a whole word. With the separator rule, no
  identifier may follow a complete statement, and in such a state tree-sitter
  matched an unextracted keyword on its own: `x = 1 Elsey = 2` after `Then`
  read as `Else` plus `y = 2`. Keywords were unextracted because the internal
  `comment` token's `Rem` form starts like an identifier and is valid
  everywhere; the scanner now reads `Rem`, and all keywords are extracted.

## Alternatives considered

- **More dynamic precedence.** Penalize the statement that starts mid-line, as
  VBA penalizes the expression statement. Rejected: the tie moves to the next
  pair of readings with equal totals, and the result still depends on GLR
  merge order.
- **Left or right associativity on colon runs.** Left associativity ended
  `If c Then a: b: c` before `c`; right associativity left
  `If c Then a: b:` without a statement to end on. Both resolve statically
  before the deciding token is seen.
- **Labels only after a newline token, in the grammar.** Needs a second block
  variant for bodies that begin after a colon (`Case 1: lbl:`), duplicating
  every statement list, and still misses continued lines.
- **A word-boundary check per keyword in the scanner.** Would repeat the
  grammar's keyword list in C and keep it in step by hand; extraction gives
  every keyword the boundary from the grammar itself.
- **`comment` as a rule of a `Rem` keyword and an immediate rest.** Makes
  `Rem` an extractable keyword without the scanner, but turns an extra that is
  valid in every state into a rule rather than a token, and gives the
  `comment` node children.

## Consequences

- The split class is gone: on the real-world project above, the remaining
  same-line pairs without a separator are all `ElseIf ... Then x` or a label at
  the start of a line followed by a statement. No file of the VB6 acceptance
  corpus (1,436 files) gained an `ERROR` or `MISSING`; all but the three files
  in `corpus/EXCLUDED.json`, which VB6 itself rejects, parse without either.
- The `vb6` parse table shrank from 22,572 to about 4,400 states with the
  separator rule; the scanner tokens and the reserved-word sets brought it to
  about 7,100, and extracting every keyword to about 4,200. Parsing the
  largest corpus file takes about a third of the v0.14.5 time.
- VB6 trees change where the old block allowed a choice: the newline after the
  last statement of the last `Case` body belongs to that body, the colon after
  `GoTo L` at a line end is a separator instead of part of `goto_statement`,
  `Foo (x)` is always an unparenthesized list with a parenthesized argument,
  and a `line_continuation` node appears before a continued member chain.
  `scripts/test-shared-corpus.mjs` skips the VBA corpus cases whose trees
  differ for these reasons, each with its reason.
- Invalid code that the old block absorbed now reports an `ERROR`, for example
  a single-line `If` inside an inline loop that swallows the loop's `Next`, or
  a keyword run into the next word (`Elsey`, `Tox`).
- The continuation rule of VB6 comments lives in two places, the `'` pattern
  in the grammar and the `Rem` reader in `vb6/src/scanner.c`; a change to one
  must be made to the other.
