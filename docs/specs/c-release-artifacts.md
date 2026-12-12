# Generated C release artifacts

Download the assets for a single `tree-sitter-vba` GitHub Release tag. The C
assets first ship with a version released after v0.15.0.

| Asset | Contents |
| --- | --- |
| `tree-sitter-vba-<version>-c.tar.gz` | Compact VBA parser and queries |
| `tree-sitter-vb6-<version>-c.tar.gz` | VB6 parser, external scanner and queries |
| `c-parsers.json` | Package version, tag, source commit, generator CLI version, ABI, and each archive's dialect, filename and SHA-256 |
| `SHA256SUMS` | SHA-256 of both archives and the manifest |

Download the two archives, manifest and checksum list from the same release.
Run `sha256sum --check SHA256SUMS` from their download directory before
extraction. Each archive has paths relative to its root. Extract into separate
directories so the two `src/` and `queries/` trees do not overlap.

```sh
version='VERSION'  # replace with the version number without the leading v
mkdir vba-c vb6-c
tar -xzf "tree-sitter-vba-$version-c.tar.gz" -C vba-c
tar -xzf "tree-sitter-vb6-$version-c.tar.gz" -C vb6-c
```

Each root contains `LICENSE`, `src/parser.c`, `src/node-types.json`, and
`src/tree_sitter/parser.h`. VB6 also contains `src/scanner.c` and
`src/tree_sitter/alloc.h`. The `queries/` inventory includes
`code-intelligence.json`, each `.scm` resource referenced for that dialect,
`folds.scm`, and `highlights.scm` (VBA) or `highlights-vb6.scm` (VB6).

## Build and link

Use a C compiler and a native Tree-sitter runtime that accepts language ABI 15.
The release smoke test uses [upstream Tree-sitter v0.26.9](https://github.com/tree-sitter/tree-sitter/releases/tag/v0.26.9).
An application should check the result of `ts_parser_set_language`. Compile
using the headers from the extracted archive for the generated sources.

Run the VBA commands from `vba-c/` and the VB6 commands from `vb6-c/`. The link
examples assume `consumer.c` is your application and `pkg-config` can find your
installed native runtime. If the runtime was built separately, pass its API
include path and library or object directly to the compiler instead.

```sh
# VBA
cc -std=c11 -Isrc -c src/parser.c -o parser.o
cc -std=c11 $(pkg-config --cflags tree-sitter) consumer.c parser.o \
  $(pkg-config --libs tree-sitter) -o consumer

# VB6
cc -std=c11 -Isrc -c src/parser.c -o parser.o
cc -std=c11 -Isrc -c src/scanner.c -o scanner.o
cc -std=c11 $(pkg-config --cflags tree-sitter) consumer.c parser.o scanner.o \
  $(pkg-config --libs tree-sitter) -o consumer
```

In your C application, include `<tree_sitter/api.h>` and declare the exported
language function for the chosen dialect.

```c
extern const TSLanguage *tree_sitter_vba(void);
extern const TSLanguage *tree_sitter_vb6(void);
```

Pass `tree_sitter_vba()` or `tree_sitter_vb6()` to `ts_parser_set_language`.
The application needs only the extracted sources and the native runtime for
this build. The Tree-sitter generator and npm are used when preparing releases.

## Queries

Read `queries/code-intelligence.json` from the extracted root and select
`dialects.vba` or `dialects.vb6`. Resolve `tags`, `symbols` and `calls` paths
relative to that same root. Use their bytes with `ts_query_new` and the same
language passed to the parser, then run a query cursor on the parsed tree.
Highlights and folds have the explicit paths listed above. Consumers implement
any query predicate and directive handling they need for highlighting.

Definition and call captures are syntactic candidates. They do not resolve
names or identify the procedure that would run. See the
[Query Pack contract](code-intelligence-queries.md) for capture groups and
zero-based, half-open UTF-8 byte ranges.

## Release verification

On Linux, install the frozen pnpm dependencies and run
`node scripts/check-c-release.mjs build/c-release`. The output directory must
be new. The script generates twice from clean snapshots of `HEAD` using the
pinned CLI and ABI 15. It compares the archives and provenance byte for byte
within one Linux toolchain. It uses GNU tar with fixed path order, ownership,
file permissions and time, plus gzip without timestamps or input names. The
check applies to the tested Linux toolchain. CI smoke-tests consumers in fresh
extraction directories with the C runtime fetched directly from the upstream
Git repository by full commit SHA. It checks the fetched revision before build.

On a tag build the workflow also requires the tag to point to the built commit
and match `v<version>` in `package.json`. The workflow uploads the verified C
assets with the [standalone VBA Wasm and its checksum](wasm-artifact.md).
