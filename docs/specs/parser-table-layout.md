# VBA parser table storage

The supported generation entry points are `pnpm generate`, `generate:vba`,
and `generate:vb6`. The wrapper requires tree-sitter-cli 0.26.9 / ABI 15 and
the reviewed arguments. VBA generation saves the unmodified generator result
at ignored `build/parser-raw/vba.c`, then writes the reviewed compact result
to `vba/src/parser.c`. Native, Go and Wasm consume the compact result. VB6 is
not transformed. A native rebuild may remove `build/`, including the raw copy;
run `pnpm generate:vba` to reproduce it. Raw C is not a distribution artifact.

`scripts/compact-vba-parser.mjs` accepts exactly one canonical LF raw parser
SHA-256 and one already compact SHA-256. Unknown inputs, CLI versions or
generation arguments fail closed; no generic format fallback exists. Repeating
the transformation on its own output is a byte-identical no-op. A rejected raw
result remains only in the ignored raw location; the native source is replaced
with a compile-time error. Native/Wasm entry points and the Go artifact checker
also reject an unreviewed parser.

The transformation changes only `LARGE_STATE_COUNT` (7,527 to 7,511) and the
three parse-storage arrays. States 7,511 through 7,526 move to the existing
sparse format. All state/symbol/action IDs, lexer/keyword modes, aliases, action
arrays, metadata, ABI 15 and runtime contracts stay unchanged. The sparse map
is indexed by `state - large_state_count`; new rows are prepended and every
existing sparse offset is increased by the prefix length. Symbols and table
values/group counts stay uint16; map offsets stay uint32. Unknown syntax,
duplicate/range/overflow problems are rejected, not truncated.

Sparse groups retain increasing symbol order for the moved rows. Grouping all
equal actions together would change runtime lookahead iteration order; only
consecutive equal-action runs are combined. This uses slightly more space than
the earlier estimate but preserves the iterator behavior of the dense rows.

`pnpm test:parser-layout` regenerates VBA and runs an independent compiled-C
consumer of both results. It does not use the transformer to interpret tables.
It checks every one of 6,727,883 state/symbol lookups, including zero/default
values, terminal action entries and nonterminal gotos, plus both error sentinel
entry short-circuits for every state and all lookahead sequences. Alias-only
symbols and error sentinels are not legal raw lookup indices. It also verifies
all non-storage C byte-for-byte, bounds and uint16/uint32 widths, and rejects a
deliberately corrupted sparse value. Before/after lookup buffers are u16le.

CI and `pnpm check` include this gate. `pnpm check:go-parser` verifies the packed
source and its tracked Go copy. npm packaging still includes one generated C
parser per dialect; the small compactor module is included for the install-time
layout check. There is no new public runtime or distribution format.

Any grammar, semantic-version metadata or CLI update that changes the raw hash
requires an explicit review of the two pins, independent all-entry/iterator
equivalence, corpus/recovery/positioned CST tests and Wasm-size measurement.
Do not simply replace the hashes to bypass a failure. This maintenance burden
is intentional for the narrow layout experiment; broader optimization and
automatic layout selection are out of scope.
