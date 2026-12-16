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

Before a supported VBA generation attempt (including CLI loading/version
validation), the wrapper invalidates `vba/src/parser.c`. CLI/spawn failures and
compaction failures leave a compile-time error there, rather than the previous
pinned parser. Independent native build/ensure/install, Wasm build and Go
artifact checks therefore fail even if an older packed parser was available
before the attempt. Successful regeneration restores the same reviewed bytes.
The tracked Go copy is not overwritten by a failed generation attempt; its
artifact check rejects the invalid generated counterpart.

The transformation changes only `LARGE_STATE_COUNT` (8,049 to 6,500) and the
three parse-storage arrays. States 6,500 through 8,048 (1,549 rows) move to the existing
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
It checks every one of 7,411,439 state/symbol lookups, including zero/default
values, terminal action entries and nonterminal gotos, and all lookahead
sequences. Alias-only symbols and error sentinels are not legal raw lookup
indices. Runtime sentinel short-circuits are outside this generated-table
verification and are not exercised or reported as an equivalence proof. The
runtime itself is unchanged. The verifier also checks
all non-storage C byte-for-byte, bounds and uint16/uint32 widths, and rejects a
deliberately corrupted sparse value. Before/after lookup buffers are u16le.
The same test entry also exercises an isolated grammar syntax failure and
successful regeneration, independent artifact guards, and real Git autocrlf
checkouts with strict Go-copy corruption checks.

Issue #93 selects the fixed 6,500 boundary after comparing storage and parse
costs. On that original grammar it moved 1,011 more states than the previous
7,511 layout. The raw boundary after Issue #103 is 8,049.
The proof requires these exact raw/packed boundaries
and its negative control corrupts an action in the first moved sparse row.
The existing Wasm size gate remains unchanged. A 7 MiB planning target and
the observed-performance reference points (+5% large-fixture median and
+5 microseconds small-fixture latency) are interpretation aids only, not CI
thresholds or automatic boundary-selection rules.

CI and `pnpm check` include this gate. `pnpm check:go-parser` verifies the packed
source and its tracked Go copy. npm packaging still includes one generated C
parser per dialect; the small compactor module is included for the install-time
layout check. There is no new public runtime or distribution format.

`bindings/go/parser.c` has Git attributes `text eol=lf`; normal Windows
`core.autocrlf=true` checkouts and canonical LF snapshots therefore have the
same reviewed bytes. Both artifact hashes and the equality check remain exact.
Manual CRLF conversion or any other corruption is rejected. This does not
normalize unknown raw generator output or loosen the pinned-content check.
An existing worktree can retain its old CRLF copy until that generated file is
refreshed. Refresh the Go copy from the newly generated, validated packed C
using the existing synchronization procedure; the checker does not silently
repair it.

Any grammar, semantic-version metadata or CLI update that changes the raw hash
requires an explicit review of the two pins, independent all-entry/iterator
equivalence, corpus/recovery/positioned CST tests and Wasm-size measurement.
Do not simply replace the hashes to bypass a failure. This maintenance burden
is intentional for the narrow layout experiment; broader optimization and
automatic layout selection are out of scope.

## DefType keyword column (Issue #103)

The DefType spellings share a single lexical choice. Every spelling starts
the same letter-range list and is hidden in the public CST. VBA includes
`DefLngLng` and `DefLngPtr`, while VB6 excludes both. The grammar retains
case-insensitive matching and the identifier word boundary. Keep the full
keyword set, mixed case, shared prefixes and longer identifiers covered when
changing this token. The source text preserves the actual spelling.

This reduces the raw VBA table from 440 to 427 symbols with the same 17,357
states. The change precedes compaction and requires no consumer-side rewrite.
Internal token and state numbers are generated details. Consumers should
compile queries against the language they load.
