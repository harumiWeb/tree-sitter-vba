# Changelog

All notable changes to tree-sitter-vba will be documented in this file.

## [v0.19.0] - 2026-12-26

### Added

- Official Rust bindings for VBA and VB6 in one self-contained crate (#107,
  #108), with standard `LanguageFn` APIs, both node schemas and shared/dialect
  queries. ABI 15 and Tree-sitter runtimes 0.25/0.26 are retained, with source
  and distributed-crate CI on Windows MSVC, Linux and macOS.
- Fixed-source reproducible crate staging, package/dry-run/compact-byte guards
  and isolated offline consumers. Downstream Cargo builds require only Rust
  and a normal C compiler; maintainer generation remains separate.
- English/Japanese usage guidance and owner-only manual crates.io publication
  from the verified staged manifest. No automatic crate publication is added.

### Maintenance

- Prepare coordinated 0.19.0 metadata and version-only generated parser/pin/Go
  synchronization, preserving grammar, public CST/schema/query contracts,
  compact table layout and existing distribution/quality gates (#109).
- This date records preparation. The crate and release remain unpublished;
  tags and distribution publication are separate owner actions.

## [v0.18.0] - 2026-12-16

### Fixed

- Keep an unparenthesized `Not` on the right of a comparison inside the VBA
  or VB6 condition (#101). In `Loop While Found = Not Negate`, recovery no
  longer exposes `Negate` as a separate call (#102).

### Compatibility

- This minor release intentionally repairs public condition trees, recovery
  ranges and call captures. Node names, fields, schemas and query resources
  remain stable. Regenerate vendored parsers, relink consumers and rebuild
  cached ranges and captures. Recheck caller ownership on the new trees.

### Changed

- Share a hidden DefType token while retaining dialect-specific spellings and
  identifier boundaries (#103). Direct CLI 0.25.10 ABI 15 generation reduces
  raw VBA C from 51,710,711 bytes in v0.17.0 to 45,773,636 bytes.
- Refresh the Go parser and exact CLI 0.26.9 raw and packed identities.
  The table format and Wasm budget are unchanged.

### Added

- Cover comparison operands, call ownership and DefType boundaries in regular
  tests. The [manual downstream benchmark](scripts/downstream/README.md)
  compares revisions on fixed, byte-preserved inputs outside CI (#104).

The date above records release preparation. Publication is a separate step.

## [v0.17.0] - 2026-12-14

### Fixed

- Correct comparison operands swallowing logical prefixes in VBA and VB6
  conditions, including If/ElseIf, ordinary Case values, loops and procedure-body
  conditional compilation (#99). Comparisons bind before Not, And, Or, Xor, Eqv
  and Imp; existing pure/group families and value/call ownership are retained.

### Compatibility

- This minor 0.x release intentionally corrects public condition CST nesting and whole-node
  byte ranges. Bundled highlight and custom whole-node capture ranges/counts can
  change despite stable node names, fields, schemas and query resources. Follow
  the [condition CST migration](docs/specs/comparison-condition-boundary.md#public-cst-and-capture-migration);
  rebuild parser-versioned range/capture caches and traverse current operands.
- Unparenthesized comparison-bearing Case Is/To operands remain outside this
  repair. Syntax checks do not establish evaluation, coercion, compiler acceptance
  or performance.

### Maintenance

- Prepare v0.17.0 package and grammar metadata, regenerate the Go embedded C
  parser and audit exact raw/packed pins. The release preparation changes only
  embedded minor-version metadata in both generated dialect parsers; CLI 0.26.9,
  ABI 15, dense boundary 6,500 and the 7,864,320-byte Wasm gate remain unchanged.
- The date above records release preparation; publication is a separate step.

## [v0.16.0] - 2026-12-13

### Fixed

- Comparison-containing value expressions now group `A Or B And C` as
  `A Or (B And C)` in assignments and arguments in VBA and VB6 (#95).
  The existing `logical_value_expression` node kind remains; nested child
  ranges change, affecting custom whole-node captures. See the
  [migration and limits](docs/specs/logical-value-precedence.md).

### Maintenance

- Reduce the fixed VBA dense-table boundary to 6,500 (#93, #94), restoring
  Wasm size headroom without changing the grammar, runtime, queries, or gates.
  The PR94 Linux build measured 7,281,666 bytes, 579,665 bytes smaller than
  v0.15.1, below the unchanged 7,864,320-byte limit. These are measurements
  of that build; the value-expression fix also regenerates the tables.

### Compatibility

- This minor 0.x release changes public CST nesting and source ranges under
  ADR 0007. Custom `logical_value_expression` consumers must traverse the
  new nesting and use current byte ranges; whole-node captures can change.
  Node names, fields, schemas and bundled query resources remain stable.
- This release repairs comparison-containing assignment and argument values.
  Mixed `Not`/comparison and Boolean/comparison grouping in `If` and `Case`
  remains outside this repair; see the linked migration and limits above.

## [v0.15.1]

### Added

- GitHub Releases now include generated C parser archives for VBA and VB6,
  a provenance manifest (`c-parsers.json`), and checksums (`SHA256SUMS`) (#90).
  The standalone VBA Wasm and its checksum continue to ship alongside them.
  See the [C release artifacts guide](docs/specs/c-release-artifacts.md)
  for archive contents and build instructions.

## [v0.15.0]

### Added

- A shared Code Intelligence Query Pack for VBA and VB6 ships in the repository,
  the npm package, and browser builds that bundle the query resources. The
  `queries/code-intelligence.json` registry points to `tags.scm`, `symbols.scm`
  and `calls.scm`. Tags cover definitions including Events and external Declares.
  Symbol matches pair role and name captures to retain declaration ownership.
  Call matches capture the site and a structured callee when available, or mark
  an opaque call. These are syntactic candidates. Consumers resolve names,
  distinguish call-shaped indexing, and choose active conditional branches.
  Go vendoring and the standalone release Wasm asset do not bundle queries.
  Load matching resources separately when using either distribution.
  See the [Query Pack contract](docs/specs/code-intelligence-queries.md) (#85).

### Fixed

- `And`/`Or` in a `Case` value bound to the operands next to them instead of
  joining the comparisons: `Case a > 1 And b < 2` was `a > (1 And b) < 2`
  (with an `ERROR` node in `vba`). A `Case` value is now read as a condition,
  as after `If`. Both `vba` and `vb6`.
- Both dialects retain exported procedure `Attribute` lines within their
  conditional header branch, before the branch statements. Conditional `Event`
  attributes also remain metadata in the owning branch (#74, #75).
- VBA `.frm` and `.ctl` designer headers accept COM component references such as
  `Object = "{GUID}#1.2#0"; "X.OCX"`. Designer resource references also accept
  bare hexadecimal offsets such as `Picture = "X.ctx":003B` in the root header
  and `Begin` blocks, using the existing VBA `frm_blob_reference` node shape.
  VB6 already accepted these offsets (#77, #78).
- VB6 selects `queries/highlights-vb6.scm`, which omits the VBA-only
  `ptrsafe_modifier` pattern that prevented the old shared query from compiling
  against VB6. Consumers loading highlights directly should select the query
  for their dialect (#79).

### Changed

Public tree changes for `Case` values (`vba` and `vb6`; `Case obj Is Nothing`,
`Case Is > 10`, `Case 1 To 5` and `Case 5` keep their trees):

- `Case a > 1 And b < 2` and `Case a > 1 Or b < 2` are a
  `condition_binary_expression` of two `comparison_expression`s. `And` binds
  tighter than `Or`.
- `Case (a > 1) And (b < 2)` was a `binary_expression` of two
  `parenthesized_expression`s. It is now a `condition_binary_expression` of
  two `parenthesized_condition_expression`s.
- `Case (a > 1 And b < 2)` was a `parenthesized_expression`. It is now a
  `parenthesized_condition_expression`.
- Simple parenthesized values (`Case (x)`, `Case (1 + 2)`) were a
  `parenthesized_expression`. They are now a `parenthesized_condition_expression`
  with the same child.
- `case_expression` in `node-types.json` gains `condition_binary_expression`
  and `parenthesized_condition_expression` as children.
- Highlighting: the existing `(condition_binary_expression) @operator` pattern
  now also matches a `Case` condition, so the whole `a > 1 And b < 2` gets an
  `@operator` capture in addition to the captures of `>` and `<`. In `vba`
  the `<` of that example was not captured before, because of the `ERROR` node.

Other public tree changes:

- In both dialects, a structured `redim_statement` with `Preserve` has an
  optional `preserve` field containing the named `preserve_modifier` node.
  Consumers can read the field instead of inspecting keyword text or child
  positions. The field is absent without the modifier (#86).

### Maintenance

- CI compares public CST schemas, representative trees and query captures
  against the branch or PR base. The Query Pack gate also checks grouped
  captures and registry resources. Observed contract differences require exact
  approvals (#79, #85).
- The source-first extraction benchmark reports precision and recall on a fixed
  small sample of authored annotations. CI records the measurements without
  imposing an accuracy threshold (#80).
- Inline the hidden literal helper without changing its public CST shape and
  compact the generated VBA parse tables. The browser Wasm size limit remains
  7,864,320 bytes (7.50 MiB) (#76, #78).
- Pin the transitive development dependency `tinypool` to 2.1.2 to address
  security advisories (#73).

## [v0.14.6] - 2026-11-30

All entries concern the `vb6` parser; the `vba` parser is unchanged. See
[ADR 0006](docs/adr/0006-vb6-statements-require-separators.md) for the
statement-separator rule behind most of them.

### Added

- The `Line` graphics method accepts a missing start point, which draws from
  `CurrentX`/`CurrentY`: `pic.Line -(x2, y2), color`, `Line -(x, y)`,
  `Line -Step(dx, dy), , BF`.
- A `Type` member may omit its `As` clause when its bounds hold a range, as
  VB6 SP6 compiles it: `Items(0 To n)` and `Grid(3, 1 To 2)` are Variant
  arrays. Without a range VB6 rejects the member (`Flags`, `Total!`, `Items(5)`,
  `Items()`), and so does the parser. A member named `End` still needs `As`,
  which tells it from `End Type`.
- A comparison may be a `For` bound or step, as any expression may:
  `For i = 1 To UBound(a) > 0`.
- Single-line `If` branches follow MS-VBAL 5.4.2.9: a branch may end in colons
  (`If c Then x = 2:`, `If c Then GoSub calc: 'note`), the Then branch may be
  empty before an Else (`If c Then Else x = 1`), an Else may be followed by a
  colon (`Else: x = 1`), and a line number may precede the If
  (`135 If c Then Exit Sub`).
- `End` followed by a comment or by `Else` is an end statement:
  `End  'leave the program`, `If c Then Stop Else End 'note`.

### Changed

- Every statement in a block must end at a newline or a colon (MS-VBAL 5.4.1);
  only a label, `Else` and `ElseIf ... Then` may be followed by a statement on
  the same line. Trees change where the old rule left a choice: the newline
  after the last statement of the last `Case` body belongs to that body's
  block, the colon and newline after `GoTo L:` at a line end are separators
  instead of children of `goto_statement`, and `Foo (x)` is always an
  `unparenthesized_argument_list` with a `parenthesized_expression`.
- A single-line `If` runs to the end of the line, and the colons that end a
  branch are anonymous children of the `single_line_if_statement`. Its
  `consequence` field is absent when the Then branch is empty, and it has an
  optional `start_line` field for a leading line number.
- A named line label exists only at the start of a line (MS-VBAL 5.4.1.1).
  Elsewhere `name:` is a call followed by a separator: `Case Else: Beep2: Exit Sub`
  and `a = 1: DoIt: b = 2` call `Beep2` and `DoIt`. A line continued with ` _`
  does not start a new line. The external scanner marks a line-start label
  with a new zero-width token and now also produces `newline` and
  `line_continuation`, so a `line_continuation` node also appears before a
  continued member chain (`x("y") _` / `.Add(1)`), as it does everywhere else.
- `Else`, `ElseIf`, `Loop`, `Next` and `Wend` are reserved words, except as a
  member name after `.` or `!` (`node.Next`) and as a `Type` or `Enum` member
  name (`Next As Long`).
- `end_statement` is no longer a leaf token in `node-types.json`: besides the
  `End` token that carries its newline, a bare `End` keyword aliased to
  `end_statement` stands in single-line `If` branches, inline loops and before
  a comment. In an inline position (`If c Then End`) the newline is no longer
  part of the `end_statement`.
- The `start` field of a Line `line_range_argument_list` and of
  `line_statement`, and the `type` field of a `type_member`, are optional.
- Date literals have the MS-VBAL 3.3.3 date or time shape, with blanks, commas,
  `/` or `-` between the parts. As in VB6, whose lexer reads a date without
  regard to the statement, `Print #1, 5#` is the Print method with the date
  January 5 (VB6 SP6 prints it on a form), and `Print #1/1/2000#` the Print
  method with a date.

### Fixed

- Date literals swallowed file numbers: the loose token (anything between two
  `#`) won the longest match against the `#` of a file number whenever a
  second `#` followed on the line, as in `Close #i, #j`, `Seek #i, 1 '#1#` or
  `Get #b, , s: Close #b`.
- A statement could end early and the rest of its line start a new one, and
  the split parsed without an `ERROR` node: `arr(1).Name = x` became the call
  `arr(1)` plus the assignment `.Name = x` (the VB6 form of #64),
  `Set a = New Lib.Cls` became `New Lib` plus `.Cls`,
  `Loop Until (p - 1) Mod 8 = 0` became the condition `(p - 1)` plus a call to
  `Mod`, and `If c Then a Else b` became block-If fragments.
- A single-line If with three or more statements ended after the second and
  left the rest to the enclosing block (`If c Then a: b: c` put `c` outside the
  If); a nested If now takes the Else (`If a Then If b Then x: Else y`).
- `Call t(i).Close` keeps `t(i)` as the receiver; `ReDim a(i).b(0)` and
  `ReDim a(0 To t(0).Item("x")) As Long` parse their declarators instead of the
  base's opaque ReDim token, which ran to the last `)` and left `As Long`
  behind as a call; `t.Item("a") = f(x) Or y` is always an assignment.
- `End 'comment` passed as a bogus `End If`, and `If c Then End 'note` as a
  call to a procedure named `End`.
- `For i = 1 To 2: For j = 1 To 2: v = j: Next j: v = i: Next i` closed the
  outer loop at `Next j` and called a procedure named `Next`.
- A keyword followed by more letters, where no identifier may stand, was read
  as the keyword plus a name, and the line parsed without an `ERROR`:
  `If c Then x = 1 Elsey = 2` became an Else branch `y = 2`, `For i = 1 Tox`
  became `To x`, `r = a Modb` became `a Mod b`. The `Rem` comment kept
  tree-sitter from extracting those keywords; the external scanner now reads
  it, every keyword is extracted, and such a word is one identifier.
- `Rem _` did not continue the comment onto the next line, though VB6 does:
  the character that ends the word `Rem` may be the blank before the `_`.
- A parenthesized condition with `And` or `Or` as the first argument of a call
  statement could not be followed by more: `Debug.Assert (a >= b And c <= d) Or e = 0`
  left `= 0` in an `ERROR`, `Foo (a = b And c = d), e` failed at the comma, and
  `Foo (a = b And c = d) Or e` became an expression statement
  `Foo(...) Or e`. The generator had settled the choice between the argument
  list of `Foo(...)` and the parenthesized argument at the `And`; it is now left
  to GLR. Such a call without a continuation, `Foo (a = b And c = d)`, is an
  unparenthesized list with a parenthesized argument, like `Foo (x)`.
- A label on the line after a continued statement that ends in `End`
  (`x = 1: _` / `End` / `Retry:`) was read as a call to `Retry`: the End token
  took the newline, and the scanner still counted the line as continued. The
  scanner now produces that token too.

## [v0.14.5] - 2026-09-27

### Added

- Accept VBE-supported `Global` declarations, `Let` assignments, and
  `On Local Error` statements in the VBA parser. The VB6 parser retains
  these forms, and `Error n` continues to parse as a call statement.
  This enables the opt-in maintainability diagnostics in xlflow
  ([xlflow #828](https://github.com/harumiWeb/xlflow/issues/828)).

### Fixed

- Highlight explicit `Let` assignments as keywords in both VBA and VB6.

## [v0.14.4] - 2026-09-25

### Fixed

- `Input #` and `Line Input #` now accept indexed and member-expression
  targets such as `values(i)` and `state.Current`, matching the assignable
  targets accepted by other input statements. (#66, #67)
- Multiline `For` and `For Each` loops can begin their body after a colon on
  the header line, including multiple statements ending in a single-line
  `If`, nested loops with separate `Next` terminators, and a trailing colon
  before the newline. (#68, #69)

## [v0.14.3] - 2026-09-23

### Fixed

- A parenthesis-less call whose first argument is a call expression, such as
  `Foo GetName("x"), True`, no longer splits into an `expression_statement` plus
  a bogus `call_statement` when a comment appears earlier in the same block.
  `expression_statement` now carries the same `prec.dynamic(-1)` the `vb6`
  dialect already had, so the single-statement reading wins the GLR tie; the
  spaced-parenthesis variant `Foo GetName ("x"), True` is covered by the same
  fix. (#64)

## [v0.14.2] - 2026-09-22

### Fixed

- Nested multiline `For`/`For Each` loops inside a flat multiline `If` branch
  now keep each loop's own `Next` terminator. GLR previously preferred the
  shared-`Next` shorthand tail for the outer loop, ended the outer
  `for_statement` at the inner `Next j`, and reparsed the outer `Next i` as a
  `call_statement` with no `ERROR` node. The explicit `Next` tail now carries
  dynamic precedence over the shorthand alternative, so each loop owns its
  terminator while `Next j, i` shared closers keep their existing tree shape.

## [v0.14.1] - 2026-09-12

### Fixed

- Parse comparison expressions in `Case` clauses, including object identity
  checks such as `Case obj Is Nothing`, while preserving the distinct
  `Case Is <comparison-operator> <expression>` syntax.

## [v0.14.0] - 2026-09-11

### Added

- Gate the built browser parser artifact at 7,864,320 bytes in CI, in the
  release workflow, and in the Pages deployment before `playground/dist` is
  uploaded, below the 8MB buffer above which Chromium refuses a main-thread
  `WebAssembly.Instance` and `Language.load()` fails. The check reports every
  artifact's size on every run, and covers a further dialect artifact without
  further configuration.
- A `vb6` parser generated from the same grammar core as `vba`. The statement
  grammar lives once in `common/define-grammar.js`; `vba/grammar.js` and
  `vb6/grammar.js` are thin entry points and generated sources move to
  `vba/src/` and `vb6/src/`. `vb6` adds the `.frm`/`.ctl`/`.cls` headers as
  written by the VB6 IDE, graphics statements, VB6-only comment continuation,
  and an external scanner distinguishing a spaced from an immediate member
  operator. The npm addon, the Go module and the Wasm artifact remain the
  `vba` parser.
- The provenance of a 1,436-file VB6 acceptance corpus (`corpus/MANIFEST.md`,
  `corpus/FILES.tsv`, `scripts/fetch-corpus.mjs`) and `scripts/parse-corpus.mjs`
  to measure it. The corpus is fetched, not vendored.
- `scripts/compare-cst.mjs` diffs the trees of all 481 example files between a
  reference checkout and the working tree, positions stripped, and classifies
  every differing hunk by node type.

### Changed

- Report browser consumer load failures from the browser's own error state.
  The fixture page publishes the last completed initialization stage, whether
  initialization failed, and the outcome of the most recent parse, and the
  real-browser smoke test raises those states, console errors, page errors,
  and failing asset requests as soon as any of them appears.
- The `vba` grammar is the base grammar plus the `bang_identifier` node in
  declarations and the omitted-argument fix below. Constructs the VB6 corpus
  needed and VBA also accepts (`Let`, `LSet`/`RSet`, `GoSub`/`Return`,
  `On Local Error`, `Global`, `Dim WithEvents`, `ReDim x(n) As T`, octal
  literals, `AddressOf Module.Procedure`, chained comparisons, `#If` around
  `Case` clauses, and the Single `!` suffix in expression positions) are `vb6`
  only; see ADR 0005. The `vba` parse table returns to 15,317 states from
  21,995 and the browser artifact to 7.57 MB from 11.28 MB.
- In `vb6`, an indexed or property target on the left of `=` is an assignment.

### Fixed

- Bare calls with three or more arguments keep their callee. A per-item dynamic
  precedence on omitted-argument lists rewarded the reading that split
  `CallByName a, b, c, d` into the expression statement `CallByName` followed
  by a call to `a`, in 131 of the 481 example files, while every file still
  parsed without `ERROR`. Regression cases pin `CallByName`, procedure calls,
  member calls and `Err.Raise` structurally.
- `arr(i) = x > 0` and `.Prop(x) = y > 0` are assignments again in `vba`.
  Admitting chained comparisons made the call reading viable and it won the
  tie; the chain is now `vb6` only.
- An omitted-argument list, or a list continued on a line that begins with a
  comma, stays under one callee (`X , , a`, `Foo a, b, , c, d`,
  `obj.M "s", , 10`, `Foo a _ / , b`). The base ended the call at the comma and
  parsed the rest as a separate statement. Six example files change shape.

### Documented

- Define the browser loading size limit, the gate value, and why the gate sits
  below the limit in the browser artifact contract.

## [v0.13.0] - 2026-08-31

### Added

- Add explicit `Write #` statement support, including empty, single-value,
  multi-value, and mixed-separator output lists.
- Add shared public `output_list` and `char_position` CST nodes for
  Print-family output syntax.

### Changed

- Represent output values for `Debug.Print`, `?`, unparenthesized `Print`
  methods, `Print #`, and `Write #` through `output_list`. Print-method
  `call_statement.arguments` may now contain this node instead of an ordinary
  call argument list. This is an intentional pre-1.0 CST change.

### Fixed

- Parse trailing semicolon and comma output-position controls in Print-family
  statements without allowing semicolons as general VBA statement separators.
- Preserve call expressions, member chains, comparisons, binary expressions,
  `Spc(...)`, and `Tab(...)` as output values.

### Documented

- Define the Print-family CST field contract and the corresponding xlflow
  consumer migration requirements.

## [v0.12.2] - 2026-08-25

### Added

- Add a minimal self-contained browser consumer example for the WebAssembly
  parser, including `ERROR` and `MISSING` recovery reporting.

### Documented

- Define the supported browser Wasm artifact, release versioning, runtime
  compatibility, and downstream loading contract.

### Fixed

- Parse exported VBA procedure attributes with multi-segment names such as
  `Foo.VB_ProcData.VB_Invoke_Func` without parser recovery nodes.

## [v0.12.1] - 2026-08-11

### Added

- Add a standalone reproducible WebAssembly parser build and publish its Wasm
  artifact with a SHA-256 checksum on versioned GitHub Releases.

## [v0.12.0] - 2026-08-10

### Added

- Validate third-party fixture source and license metadata in CI.

### Changed

- Generate the parser with Tree-sitter ABI 15 for contextual reserved-word
  handling.

### Fixed

- Reject `Dim` and `ReDim` as comma-separated variable declarator names and
  expose the invalid remainder through parser recovery while preserving the
  valid declaration prefix.
- Correct three VBE-rejected stdVBA fixture statements to use colon-separated
  VBA statements.

## [v0.11.1] - 2026-08-03

### Added

- Add the MIT-licensed ROneCOne exported class as a real-world parser fixture.

### Fixed

- Parse VBE-exported procedure `Attribute` statements immediately following
  `Function`, `Sub`, and `Property` headers.
- Accept contextual procedure names such as `Load` and `Name` in exported
  attribute targets without changing ordinary identifier parsing. This prevents
  recovery nodes and spurious `Attribute` call sites in downstream consumers.

## [v0.11.0] - 2026-07-29

### Added

- Parse conditionally selected procedure headers with branch-local declarations
  and statements through `conditional_branch_body`.
- Parse `Xor`, `Eqv`, and `Imp` condition expressions, assignable `For` and
  `For Each` control variables, assignable `Next` variables, and
  colon-separated inline `Type` members.
- Add regression coverage for conditional-compilation-split `If` constructs,
  indexed-member `ReDim`, whitespace-sensitive and continued implicit-member
  calls, and calls that combine omitted positional arguments with named
  arguments.
- Expand the checked-in real-world corpus to 477 VBA source files.

### Changed

- Represent multiline `If` constructs as the flat `if_statement`,
  `elseif_fragment`, `else_fragment`, and `end_if_fragment` sequence. This is
  an intentional breaking CST change for downstream consumers.
- Allow whitespace-sensitive and omitted-then-named ambiguous calls to use a
  fieldless `call_statement`; consumers must treat `callee` and `arguments` as
  optional for these forms.
- Allow indexed-member `ReDim` targets to use a fieldless `redim_statement`
  while retaining structured declarators for ordinary forms.
- Update highlight queries for the flat `If` fragment nodes and remove
  nested-node `If` folding queries that no longer have a structural range.
- Increase focused corpus coverage from 212 to 222 cases and checked-in
  clean-parse coverage from 343 to 477 files.

### Fixed

- Cleanly parse conditional compilation that selects alternative multiline
  `If` headers while sharing the body and `End If`.
- Cleanly parse real-world implicit calls such as
  `QuickSortKeys .arrKeys, .arrItems, 0, .ub`.
- Cleanly parse omitted positional arguments followed by multiple named
  arguments without producing recovery nodes.

## [v0.10.1] - 2026-07-28

### Added

- Add regression coverage for factored expression rules and equivalent inline
  and multiline control-flow forms, including mixed shared `Next` chains.

### Changed

- Factor common expression, assignable, and control-flow grammar alternatives
  without changing the public CST or reducing the existing clean-parse range.
- Reduce the generated `parser.c` size from 66,446,096 bytes to 63,339,156
  bytes (4.68%), with 927 fewer parser states and 622 fewer large states.

## [v0.10.0] - 2026-07-27

### Added

- Parse nested colon-separated single-line `For`, `For Each`, `Do`, `While`,
  and `With` control-flow statements.
- Parse shared `Next` counter lists such as `Next inner, outer` and preserve
  their nested loop structure.
- Preserve every colon-separated statement in a single-line `If` branch through
  `inline_statement_sequence` nodes.

### Changed

- Replace the singular `next_variable` field on `For` and `For Each` with
  `next_variables: next_variable_list`. This is an intentional pre-1.0 CST
  breaking change for downstream consumers.

## [v0.9.0] - 2026-07-26

### Added

- Add permanent community regression fixtures for hexadecimal `ChrW` arguments,
  large `Select Case` blocks, inline `ElseIf` branches, and `Mid`/`Mid$`
  assignment and expression forms.
- Add generated `Select Case` parser stress coverage for 10, 50, 100, and 500
  clauses. The test checks recovery nodes and expected tree structure and runs
  as part of `pnpm test`.

### Fixed

- Parse inline statement bodies on `ElseIf` branches within block `If`
  statements.

## [v0.8.1] - 2026-06-19

- Upgrade for cache refresh

## [v0.8.0] - 2026-06-19

### Changed

- Stabilize downstream-facing AST fields for editor and LSP integrations:
  procedure declarations now expose named `end` terminator nodes, procedure
  static modifiers use the `modifiers` field, member access uses
  `receiver`/`member`, and calls expose arguments through an `arguments` field.
- Split statement-style call arguments into `unparenthesized_argument_list`
  while keeping parenthesized call-expression arguments under `argument_list`.
  This is a breaking tree-shape change for consumers that relied on positional
  call argument traversal or the previous `object`/`property` member fields.
- Stop tracking generated `src/parser.c` and `src/grammar.json` in Git. They
  are ignored locally, generated in CI, and generated during npm `prepack` so
  package tarballs still include the parser artifacts.
- Keep a Go-specific generated parser copy under `bindings/go/parser.c` so Go
  module consumers can build the Go binding from Git tags without relying on
  npm packaging artifacts.
- Skip the native binding install build when generated parser artifacts are not
  present in a development checkout; explicit test and package flows generate
  the parser before building.

## [v0.7.0] - 2026-06-19

### Added

- Add parser support for legacy numeric line labels on comment-only and empty
  statement lines, including numbered top-level procedure declarations.
- Add parser support for colon-separated single-line `Do ... Loop`,
  `For ... Next`, `For Each ... Next`, and `With ... End With` blocks.
- Add regression coverage for single-line `If ... Then _` statements continued
  across physical lines.

## [v0.6.0] - 2026-06-18

### Changed

- Split property declarations into `property_get_declaration`,
  `property_let_declaration`, and `property_set_declaration` nodes.
- Split external declarations into `declare_sub_statement` and
  `declare_function_statement` nodes.
- Add structural declaration fields and modifier nodes for downstream symbol
  extraction, including visibility, static, `WithEvents`, `PtrSafe`,
  parameter passing mode, optional/default parameter metadata, type clauses,
  and initializers.
- Expose `Implements` targets through a stable `name` field.
- Update bundled highlight, fold, and tag queries for the new declaration node
  shapes.
- Configure the Tree-sitter corpus test npm script to run with `CC=gcc` and
  `CXX=g++`, avoiding Windows parser compilation failures from the wrong
  compiler selection.

## [v0.5.1] - 2026-06-15

### Added

- Add `comparison_operator` nodes and `left`, `operator`, and `right` fields
  to `comparison_expression` for easier downstream inspection.
- Add corpus coverage for implicit member call expressions such as `.Method()`,
  `.Factory.Create()`, and leading-bang member chains inside `With` blocks.

### Changed

- Highlight `?` Debug.Print shorthand statements as keywords and highlight
  comparison operators through the dedicated `comparison_operator` node.

## [v0.5.0] - 2026-06-15

### Added

- Add parser support for `? expr` Debug.Print shorthand statements, including
  comma- and semicolon-separated output arguments, comparison expressions,
  numbered statements, single-line `If` branches, and colon-separated
  statements.

### Changed

- Split visible member access trees into `qualified_member_expression` for
  explicit object access and `implicit_member_expression` for leading-dot or
  leading-bang access, with an `operator` field for `.` and `!`.
- Normalize VBA comparison operators `=`, `<>`, `<`, `<=`, `>`, `>=`, `Is`,
  and `Like` under `comparison_expression` while preserving assignment,
  `TypeOf ... Is ...`, and `Case Is ...` parsing behavior.

## [0.4.0] - 2026-06-14

### Added

- Add dedicated statement nodes for `RaiseEvent` and `Name oldPath As newPath`.
- Add dedicated statement nodes for classic file I/O statements: `Get #`,
  `Put #`, `Lock`, `Unlock`, `Seek`, and `Reset`.
- Add dedicated statement nodes for `Stop`, `Beep`, `Load`, and `Unload`.
- Add parser support for exponent and abbreviated decimal numeric literals such
  as `1E-3`, `.5`, and `1.`.
- Add identifier type-declaration character support for Currency (`@`) and
  LongLong (`^`).
- Add parser support for old default type declaration statements such as
  `DefInt` and `DefStr`.
- Add Go binding support under `bindings/go`.

### Fixed

- Fix an obvious malformed `Name` rename example in a real-world fixture so
  example parsing continues to validate valid VBA syntax.

## [0.3.0] - 2026-06-14

### Added

- Add parser support for Access bang member access such as `rst!Field` and
  mixed dot/bang member chains.
- Add parser support for `Debug.Print`-style semicolon-separated implicit call
  arguments.
- Add parser support for Access report `Line` drawing statements that use
  coordinate ranges such as `Me.Line (x, y)-(x2, y2)`.
- Add support for bare `Shared` file locks in `Open ... For ... Access ...
Shared As ...` statements.
- Add support for dotted `TypeOf ... Is ...` type names whose final segment is
  `Line`, such as `TypeOf ctl Is Access.Line`.
- Add Access-examples, better-access-charts, IguanaTex, and related
  newly bundled third-party parser fixtures with source and license
  attribution.

### Changed

- Expand real-world validation from 262 examples to 343 VBA files.
- Treat `Line` as a valid member/property name in expression chains while
  preserving existing `Line Input #` parsing.

### Fixed

- Fix parse errors in Access and Excel real-world fixtures involving `.Line`
  member chains, bang access, shared file locks, and report drawing syntax.
- Fix an obvious damaged whitespace byte in a non-error third-party fixture
  instead of making the grammar accept invalid source encoding artifacts.

## [0.2.0] - 2026-06-13

### Added

- Add parser support for `Event` declarations.
- Add conditional compilation inside `Type` and `Enum` declarations.
- Add conditional procedure headers whose parameter or return types differ
  between `#If`, `#ElseIf`, and `#Else` branches.
- Add computed `On expression GoTo` and `On expression GoSub` statements.
- Add standalone `End`, call-site `ByVal` arguments, and logical comparison
  chains used as values and call arguments.
- Add Currency (`@`) and LongLong (`^`) literal type characters, including
  type characters on hexadecimal literals.
- Add support for colon-separated `Enum` members, single-line empty
  `While ... Wend` loops, and line continuations with trailing whitespace.
- Add VBA-Dictionary, VBA-JSON, VBA-Web, and stdVBA as MIT-licensed real-world
  parser fixtures, with source and license attribution.

### Changed

- Expand real-world validation from 100 examples to 262 VBA files.
- Allow `Erase` targets to use indexed and member expressions.
- Allow comparison expressions in `#Const` values and parenthesized logical
  comparisons in value expressions.
- Fix obvious syntax mistakes in non-error third-party fixtures instead of
  making the grammar accept invalid VBA.

### Fixed

- Fix parsing of nested conditional compilation around procedure declarations.
- Fix parsing of long logical comparison chains in assignments and arguments.
- Fix parsing of large hexadecimal LongLong constants.

## [0.1.1] - 2026-06-13

### Added

- Add `pnpm bench` for coarse parser coverage and performance reporting across
  checked-in VBA examples.
- Add `pnpm query:examples` and include it in `pnpm check` to validate bundled
  highlight, fold, and tag queries against real-world examples.
- Add recovery corpus coverage and broken example fixtures for incomplete calls
  and malformed in-progress code.
- Add parsing support for `Implements`, `Erase`, and common VBA file I/O
  statements: `Open`, `Input #`, `Line Input #`, `Print #`, and `Close`.
- Add tag query captures for labels, numeric labels, and numbered statements.

### Changed

- Exclude intentionally broken examples from normal example parsing and
  benchmarking unless they are passed explicitly.
- Document the benchmark, query validation, and broken fixture workflows.

## [0.1.0] - 2026-06-13

Subsequent changes will be documented in CHANGELOG.md.

- I have implemented the MVP.
- I have published it as an npm package.

