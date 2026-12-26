# Item472: Rust bindings / crate 配布準備の引継ぎ

Rust の実装と自己完結 crate の組立を完了した。これは実装者による検証記録であり、独立レビューではない。
公開、予約、push、PR、tag、merge は実施していない。

## 固定した入力

| 項目 | 値 |
| --- | --- |
| Issue | https://github.com/harumiWeb/tree-sitter-vba/issues/107 |
| 開始時に確認した main / base | `abe8b2c0f9a976bc453a34b5f23e0f72ce06606b` |
| 検証済み実装 source commit | `82cdb535cc7e1ce159606677cfe964f27e4e8563` |
| 実装 source tree | `c6ee55c71bcf5bd6b2336a2531cc9ad84211a667` |
| 検証ツールを含む最終 code commit | `82cdb535cc7e1ce159606677cfe964f27e4e8563` |
| release / crate version | `0.18.0`（version bump なし） |
| Tree-sitter CLI / ABI | `0.26.9` / `15` |

開始時の GitHub 最新 release は `v0.18.0`、公開日時は `2026-12-16T10:18:35Z`。
Rust 関連 Issue を確認してから #107 を作成し、本文 validator と GitHub decoded readback の validator を通した。
このレポートと inventory の追加は実装後の引継ぎ資料であり、配布対象 source は上記 commit に固定している。
最終 local HEAD は coordinator への完了通知にも記録する。
最終 code では C observer の feature macros を Cargo runtime の標準定義に揃え、
publish dry-run の失敗を command log / partial inventory に残した上で検証失敗として扱う。
配布 source commit 以降に crate の組立入力が変わっていないことを Git diff で検証し、
最終 observer でも Windows の全観測を再確認する。macOS の実行済み claim には使わない。

## 実装した内容

root `Cargo.toml` から `bindings/rust/lib.rs` と `build.rs` を使い、単一の `tree-sitter-vba` crate で
`LANGUAGE_VBA` / `LANGUAGE_VB6` を `tree-sitter-language::LanguageFn` として公開した。
利用者は `Parser::set_language(&LANGUAGE_VBA.into())` 等の標準 API を使う。
独自 Parser wrapper、文法の再実装、意味解析は追加していない。

`cc` が既存 compact VBA C、VB6 C と external scanner をコンパイルする。
build.rs は network 取得、Node/pnpm/Go/CLI 呼出し、文法生成を行わない。
Rust の build-only hash 計算で compact pin を確認し、raw/modified C を Cargo 単独 build からも拒否する。
隔離 crate の C に意味を変えない改行を付けた負例は guard で exit 101、元の bytes に戻した build は exit 0。
通常の Cargo 依存取得と、build.rs の処理は区別している。
通常依存は `tree-sitter-language` のみで、実解決版は `0.1.9`、build dependency の `cc` は `1.16.0`、`sha2` は `0.10.9`。
runtime 本体は利用者が選び、実測した版は `tree-sitter 0.25.10` / `0.26.13`。

公開 resource は `VBA_NODE_TYPES`、`VB6_NODE_TYPES`、`VBA_HIGHLIGHTS_QUERY`、`VB6_HIGHLIGHTS_QUERY`、
`FOLDS_QUERY`、`TAGS_QUERY`、`SYMBOLS_QUERY`、`CALLS_QUERY`、`CODE_INTELLIGENCE_JSON`。
両 dialect で query compile と source 由来の capture group / 所属 / 件数 / byte range を検証する。
型推論、名前解決済み call、call と index の意味的区別は保証しない。

README と日本語 Rust ガイドに、公開前であること、両 API、C compiler、ABI/runtime/OS の検証範囲、
UTF-8 byte range、legacy encoding 変換の責任、source checkout の maintainer 準備を記載した。
未生成の Git 依存が動くとは記載していない。

## crate の実測

| 項目 | 結果 |
| --- | --- |
| 実ファイル数 | 32 |
| 圧縮 bytes | **2,876,894** |
| 比較した上限 | **10,000,000 bytes** |
| 上限までの差 | 7,123,106 bytes |
| SHA-256 | `c825d551fa33f0fa26a40558209ac96d958f960c06410b9ac6de7973da39d170` |
| 2 回の固定 source 組立 | hash、inventory と圧縮ファイルの bytes が一致 |
| package / publish dry-run | 各 2 回とも exit 0、実 upload なし |

Cargo Book の現行 [publishing 文書](https://doc.rust-lang.org/cargo/reference/publishing.html) にある
10 MB 制限に対し、保守的に 10,000,000 bytes 未満で判定した。
展開後は約 50.4 MiB と大きい。C source は VBA 44,712,694 bytes、VB6 7,481,067 bytes を含む。
全ファイルの非圧縮 bytes / SHA-256 は同名 JSON inventory に記録した。

`scripts/check-rust-release.mjs` は既存 C 配布と同じ Git archive / stage 方針を使う。
Windows でも canonical Git bytes を使い、通常の pinned generation wrapper と compact guard を適用する。
stage の schema が Git blob と byte 一致することも確認する。
生成専用 `node_modules` link を外し、root に限定した Cargo include list を使う。
ignored C を stage に収録し、Cargo の予定 inventory と実 `.crate` inventory の一致を確認した。
両 C、scanner、headers、両 schema、queries/registry、license、README、Rust binding/tests が入り、
raw VBA C、外部 corpus、Node dependencies、巨大な生成 C の新規 Git 追跡はない。
ADR 0002、既存 compact hash、grammar、queries、公開 CST と品質 gate は変更していない。

初回の name 照会（2026-12-26）は公式 crates.io API が HTTP 403、公式 sparse index の
`tree-sitter-vba` が HTTP 404 だった。名前の利用可能性を保証・予約したという意味ではない。
初回公開時は owner が名前を再照会し、0.18.0 の使用か次の統一 release version かを決める。

## 実行した検証

| 検証 | 実測 |
| --- | --- |
| Windows x86_64 MSVC / Rust 1.101.0 / runtime 0.25.10 | 5 tests + 1 doctest、exit 0 |
| Windows x86_64 MSVC / runtime 0.26.13 | 5 tests + 1 doctest、exit 0。固定 source の展開 crate でも確認 |
| Linux x86_64 container / Rust 1.100.1 / runtime 0.25.10 | 5 tests + 1 doctest、exit 0 |
| 同 Linux / runtime 0.26.13 | 5 tests + 1 doctest、exit 0 |
| 展開 crate の最小 Cargo consumer / 両 runtime | prefetch 後、`--locked --offline` build/run 成功 |
| consumer の tool 不在 | Node / pnpm / Go / CLI が restricted PATH で全て ENOENT |
| 独立した C API / Rust API traversal | Windows 24 観測、Linux 各 runtime 12 観測、全 CST 一致 |
| 固定 base → target の CST gate | exit 0、差分 0、両 revision / 両 schema の freshness 確認 |
| 同 Query Pack gate | exit 0、差分 0 |
| 既存 C release checker | exit 0、両 archive 再現性、consumer、capture、欠落 scanner/query・checksum 負例を含む |
| Go binding / Go 1.27.5 Linux | exit 0 |
| 既存 481 VBA examples | Windows で ERROR / MISSING なし |
| 最終の既存総合 check | Ubuntu 24.04 WSL の `pnpm check` が exit 0。必須 `pnpm test`、Wasm/parity/playground/browser smoke を含む |

Wasm の実測は 7,636,850 bytes。既存の 7,864,320-byte gate と 8,388,608-byte browser limit を変更せず通過した。
全生成先に対する最後の size check と raw/packed table proof は個別 log / JSON に保存する。

MSVC compiler discovery は `14.51.36231/bin/HostX64/x64/cl.exe`、version 表示は `19.51.36247`。
Windows 独立 C observer は TDM GCC 10.3.0、Linux container は GCC 12.2.0、WSL Ubuntu は GCC 13.3.0 / GLIBC 2.39。
Linux Rust image は `rust@sha256:ee8a3230f0354f37138a93947f3e75893448215e160623e125340aa2da114b1d`。
lockfile、checksum、実コマンド、exit、個別 log は JSON と handoff に含める。

Rust tests は同一 process の両 factory/scanner、正常/不正 code、UserForm/VB6 form、
日本語/non-BMP、CRLF、明示 ERROR と zero-width MISSING、metadata 中の偽 call 不在、
bare call とその引数 call の保持、条件付き header の owner、resource の内容一致を検証する。
incremental parse は byte / Point を正しく計算した InputEdit を適用し、改行・Unicode・回復導入・修復後について
fresh parse と全 named/anonymous node、field、順序、range、extra/error/missing/has-error flag を比較する。
runtime identity の node ID / has-changes は CST equality の対象ではない。

独立 C observer は public C API で traversal し、Rust observer とは別実装で比較する。
同じ生成 grammar / runtime に対する API 観測の独立性であり、VBE semantic oracle や独立 grammar ではない。
性能回帰なし、全 VBA/VB6 の一般精度、全外部 corpus の再測定は主張しない。

## 環境の失敗と対処

- マシン共通 `CC` が無効な MSYS GCC path を指し、最初の Rust build と parser table proof が失敗した。
  Rust 子 process では `CC` を解除して MSVC discovery、既存 GCC checks は `CC=gcc` にして再検証した。
- 既存 Node rebuild が `build/` を清掃し、そこに置いたログの open handle と干渉した。
  生成 stage は独立して残っており、証拠は `tmp/item472-evidence/` に移して取り直した。
  取り直した crate も同一 SHA / bytes で、これは grammar / build.rs の不具合ではない。
- Windows Node runtime の pnpm symlink を lexical cwd にした node-gyp が依存 gyp を見失った。
  物理 package path から既存 runtime を build し、binding test を再実行した。Node 実装は変更していない。
- Debian Node image の GLIBC 2.36 では pinned CLI が要求する 2.39 を満たせなかった。
  Rust/C tests はその image 系統で動き、既存 CLI checks は Ubuntu 24.04 WSL に移した。
- WSL が Windows npm を選び、一度 Query Pack の npm pack control が UNC path error で停止した。
  Linux Node で npm CLI を実行するローカル wrapper を使い、package/version/gate を変更せず検証した。

macOS と hosted GitHub Actions は未実行。`rust.yml` の Windows/Linux/macOS × 両 runtime と package job は
設定済みだが、push をしていないため remote CI 成功とは扱わない。

## 再現と独立レビューへの受渡し

同名 JSON に差分ファイル一覧と全 crate inventory を収録した。
`tmp/item472-evidence/handoff/` に `.crate`、標準 path 依存 consumer 2 種、lockfile、個別 logs、
C/Rust TSV、CST/Query report、実装 patch をまとめる。
`.crate` を同 directory に展開し、consumer directory で依存の prefetch 後に
`cargo run --locked --offline` を実行できる。

maintainer の再組立は、依存を frozen install してから次を実行する。

```text
rtk node scripts/check-rust-release.mjs <新しい出力directory> 82cdb535cc7e1ce159606677cfe964f27e4e8563
```

このマシンの共通 CC 設定を引き継ぐ場合は、上記の環境対処を適用する。
通常の source checkout の Cargo build は `pnpm generate` が事前に必要であり、
配布 `.crate` の consumer には Node 等は不要という境界を特に確認してほしい。
reviewer は package include と ignored C、両 runtime/OS の実測範囲、grouped capture の所属、
incremental byte/Point、公開 resource と schema の一致、provenance と公開境界を重点確認できる。

## Zed の次段階

確認した Zed builder は Git `rev` を checkout し、指定 subdirectory の `src/parser.c` と scanner を直接 WASI C compile する。
今回の Rust crate では未生成 Git checkout の問題は解消しない。
owner 承認後の候補は、source SHA/compact pin/hash を記録した immutable generated-source Git ref、または独立した生成物 repository。
まずローカル検証用 extension で exact ref、dialect path、highlight、Unicode/form を確認する計画を仕様書に記録した。
生成 ref、公式 extension、LSP、下流投稿は作成していない。

参考にした最新資料は [TypeScript/TSX Rust binding](https://github.com/tree-sitter/tree-sitter-typescript/blob/master/bindings/rust/lib.rs)
（blob `c91fca8e453eb95cb0a6ecb7fce182e6e0e04e54`）、
[Cargo publishing](https://doc.rust-lang.org/cargo/reference/publishing.html)、
[Zed builder](https://github.com/zed-industries/zed/blob/main/crates/extension/src/extension_builder.rs)
（blob `6aeef59f62e4d95b55863af39ab900ea5569880f`）。
