# Rust bindings and self-contained crate staging

Issue #107 adds one `tree-sitter-vba` crate with two standard `LanguageFn`
constants. Root `Cargo.toml` points to `bindings/rust/lib.rs` and its cc build
script. The runtime-facing dependency is `tree-sitter-language` 0.1; tests use
Tree-sitter 0.25.10 and 0.26.13. Grammar ABI remains 15. No parser wrapper or
semantic analysis is introduced.

## Build inputs and resources

The build script compiles the reviewed compact `vba/src/parser.c`, the ordinary
`vb6/src/parser.c`, and `vb6/src/scanner.c`. It uses cc's normal C compiler
discovery. It neither generates grammar nor invokes Node, pnpm, Go, the CLI or
network tools. Cargo dependency fetching remains Cargo's normal responsibility.
The Rust build hashes VBA C with the build-only `sha2` dependency and rejects
anything except the reviewed compact pin in `bindings/rust/compact-vba.sha256`.
Updating the existing compact layout pins therefore also requires updating this
small Rust pin; the maintainer staging check validates against the original
compactor guard as well. Raw or modified VBA C cannot bypass the Cargo entry.
Fresh source checkouts require maintainer generation before Cargo builds;
missing generated C produces an explicit preparation error. Ordinary Git
dependencies are therefore not self-contained.

The crate contains both schemas and dialect highlights, all shared folds/tags/
symbols/calls queries and `queries/code-intelligence.json`, exposed through
documented `include_str!` constants. Query results keep match membership and
UTF-8 byte spans. They do not resolve types, names, active compilation branches
or call-versus-index semantics. Applications handle legacy-encoding conversion.

## Fixed-source packaging

`node scripts/check-rust-release.mjs NEW_OUTPUT_DIRECTORY [COMMIT]` snapshots a
fixed Git commit using `git archive`, mirroring the existing generated-C release
staging pattern. It runs the standard pinned generation wrapper in two distinct
temporary source directories with the installed locked maintainer dependencies.
It rejects schema drift and an unreviewed compact parser. No generated C is
added to Git. ADR 0002 remains unchanged.

The explicit Cargo include list selects parsers, scanner, headers, schemas,
queries/registry, Rust sources/tests, README and license. Generation-only tools,
external corpus, Node dependencies, raw VBA C and unrelated bindings are excluded.
Stage roots are outside the repository, so parent Git ignore rules cannot omit
generated files. Cargo's planned list is checked against required inputs and
the actual `.crate` inventory. Each archived file has a byte length and SHA-256.

The script runs `cargo package --list`, `cargo package --locked` and
`cargo publish --dry-run --locked`; the latter never uploads. A failed dry-run
is retained with its exit/log rather than replaced by publication. Two builds
must yield identical compressed bytes. The compressed `.crate` must be below
10,000,000 bytes, conservatively interpreting the Cargo Book's current 10 MB
limit. Both dialects remain included. Provenance records source commit/tree,
CLI/ABI, compact/raw pins, toolchain, lockfiles, inventories and command exits.
Temporary stages are retained for independent review; output is never reused.

The extracted crate is tested, then separate minimal consumers resolve 0.25 and
0.26 runtime dependencies. Dependency prefetch is explicit. Each final build/run
uses `--locked --offline` and a restricted PATH with Rust/C/OS tools. Executable
probes must demonstrate that Node, pnpm, Go and the Tree-sitter CLI are absent.
The implementation version remains 0.18.0. Before initial publication, the owner
chooses either that matching version (if available and reviewed) or a later
coordinated project release; this task does not reserve names or publish.

## Verification boundaries

`cargo test --locked` covers same-process dialect loading, valid/recovery inputs,
UserForm/VB6 forms, Japanese/non-BMP UTF-8, CRLF, resource byte identity, complete
source-authored grouped captures and incremental/fresh full-node comparisons.
The snapshot includes every named/anonymous node in order, field ownership,
byte/point ranges, extra/error/missing/has-error flags. Node IDs and has-changes
are runtime identity/edit metadata and are not CST equality properties.

`node scripts/check-rust-native.mjs OUTPUT` independently compiles an ordinary
C executable against the resolved Tree-sitter crate's C runtime source and the
generated grammars. It traverses through the public C API and compares every
snapshot row with the Rust API traversal on identical original bytes. Source
controls additionally check real call ownership, absent metadata calls, forms
and conditional header grouping. This is independent API traversal, not an
independent grammar or VBE semantic oracle. The native checker requires GCC/
Clang-compatible command arguments (GCC is the default), separately from normal
MSVC crate builds. Hosted Windows Rust jobs run the Rust suite; native parity
is configured on Linux/macOS. Existing C release tests remain unchanged.

`rust.yml` retains the Windows MSVC/Linux/macOS source-test matrix and builds the
crate twice in one Ubuntu producer job. The producer uploads one verified crate
and its inventory. A separate three-OS × two-runtime consumer matrix downloads
that same artifact, verifies its source commit/tree/version, compressed hash and
complete extracted file inventory, then executes a separate Cargo consumer.
Missing or mismatched delivery fails the job; no OS is skipped. The consumer
helper is shared with maintainer staging, separates dependency prefetch from
the restricted-PATH offline run, and pins each CI row's exact runtime version.
Node orchestrates verification on the host but is absent from the consumer PATH.
No consumer row regenerates grammar or installs pnpm/Go/the CLI.
The workflow never publishes. Existing npm/Go/Wasm/C, schema/CST/query,
compaction and size gates remain unchanged. Configured jobs are not proof of
local or hosted execution; handoff evidence states actual results and failures.

## Next phase: Zed generated-source inputs

The inspected upstream Zed `extension_builder.rs` checks out a grammar repository
at `rev`, joins the optional grammar `path`, then passes `src/parser.c` and an
existing `src/scanner.c` directly to the WASI C compiler. It does not consume a
Rust grammar crate or run this repository's maintainer generation wrapper.

Candidate follow-ups require owner approval:

1. A dedicated immutable generated-source Git reference from a fixed release,
   with compact VBA/VB6 sources, scanner/headers, matching queries and a manifest
   linking source commit, reviewed pins and hashes. Keep ordinary main free of
   generated C; verify the published ref by a clean fetch before using its SHA.
2. A separate generated-source repository with the same provenance, reducing
   ordinary source history coupling but adding repository ownership/release work.

A safe next experiment is a local development extension referencing an exact
generated snapshot, using the appropriate dialect subdirectory, both highlighting
resources and syntax-only checks. Check WASI compilation, editor loading,
Unicode ranges, highlighting and forms before considering an official extension.
Creating/publishing refs, extension registration, LSP integration and downstream
posts are outside this implementation.

## References checked on 2026-12-26

- [Upstream TypeScript/TSX Rust binding](https://github.com/tree-sitter/tree-sitter-typescript/blob/master/bindings/rust/lib.rs): one crate, multiple LanguageFn constants.
- [Cargo Book publishing](https://doc.rust-lang.org/cargo/reference/publishing.html): package inventory, dry-run and 10 MB compressed crate limit.
- [Zed grammar builder](https://github.com/zed-industries/zed/blob/main/crates/extension/src/extension_builder.rs): generated C expected in the checked-out Git source.
- Official crates.io API was HTTP 403 locally; the official sparse index returned
  HTTP 404 for `tree-sitter-vba` on this date. That observation is read-only,
  is time-dependent and does not reserve or guarantee the name.
