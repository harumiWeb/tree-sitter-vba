# tree-sitter-vba: Rust バインディング

全体の仕様・既存 npm/Go/Wasm/C 配布については [README.md](README.md) を参照してください。
この日本語ガイドは、Rust API の利用方法と配布手順を説明します。

## 導入（crates.io）

公式 crate は [crates.io](https://crates.io/crates/tree-sitter-vba) で公開されています。
VBA と VB6 の両方を同じ crate で利用できます。
[Rust API ドキュメント](https://docs.rs/tree-sitter-vba/latest/tree_sitter_vba/) も参照してください。

```toml
[dependencies]
tree-sitter-vba = "0.19.0"
tree-sitter = "0.26" # 0.25 も検証対象
```

ローカル開発では、maintainer が組み立てた自己完結 crate の展開先や、
生成済みのローカル checkout を path 依存として利用することもできます。
通常の Git checkout には生成 C が含まれないため、未生成 Git 依存はビルドできません。

```rust
use tree_sitter::Parser;
use tree_sitter_vba::{LANGUAGE_VBA, LANGUAGE_VB6};

let mut parser = Parser::new();
parser.set_language(&LANGUAGE_VBA.into()).unwrap();
let tree = parser.parse("Sub Hello()\nEnd Sub\n", None).unwrap();
assert!(!tree.root_node().has_error());
parser.set_language(&LANGUAGE_VB6.into()).unwrap();
```

両 dialect は ABI 15 で、同一プロセスへ同時リンクできます。runtime 依存は
`tree-sitter-language::LanguageFn` のみです。テスト対象 runtime は Rust Tree-sitter
0.25.10 / 0.26.13、CI 設定対象 OS は Windows MSVC / Linux / macOS です。
CI 設定とローカル実測は異なり、実行結果・未実行 OS は handoff report に記録します。

通常の C compiler が必要です。Windows は MSVC Build Tools、Linux は GCC/Clang、
macOS は Xcode Command Line Tools を用意します。配布 crate の利用者の build には
Node / pnpm / Go / Tree-sitter CLI は不要です。Cargo の通常依存取得は、cache がなければ
network を利用します。build.rs は取得や文法生成を行いません。

## リソースと位置情報

公開 const は `VBA_NODE_TYPES`、`VB6_NODE_TYPES`、`VBA_HIGHLIGHTS_QUERY`、
`VB6_HIGHLIGHTS_QUERY`、`FOLDS_QUERY`、`TAGS_QUERY`、`SYMBOLS_QUERY`、
`CALLS_QUERY`、`CODE_INTELLIGENCE_JSON` です。query は利用する言語に対して compile
してください。registry の path は crate root からの相対 path です。

capture は構文を表し、match ごとの owner と UTF-8 byte range を保持します。
型推論、名前解決済み call graph、call と index の区別は保証しません。
VBE/VB6 が出力した legacy encoding は利用者側で UTF-8 へ変換し、元 encoding の
位置へ戻す必要がある場合は、その対応表も利用者側で管理してください。

## maintainer の準備と公開境界

source checkout では `pnpm install --frozen-lockfile`、`pnpm generate`、
`cargo test --locked` の順で実行します。VBA は既存の検証済み compact C を使います。
生成 C を Git へ追加する必要はありません。

配布組立は固定 local commit に対し、次を実行します。

```text
node scripts/check-rust-release.mjs build/rust-release <SHA>
```

2 回の生成・package、inventory/hash/圧縮サイズ、publish dry-run、隔離展開した crate の
offline consumer を検証します。実 upload は行いません。今後の crate リリースも
owner が検証済み stage の `Cargo.toml` から手動公開します。
Cargo publish の入力は manifest/package root であり、
`.crate` ファイルを引数に渡す方式ではありません。
[固定 source からの手動公開手順](docs/specs/rust-bindings.md#owner-only-manual-publication)
に従い、名前・公開権限を owner 自身が確認します。release tag や既存配布の公開は別操作です。

詳細は [Rust 配布契約](docs/specs/rust-bindings.md) と
[ADR 0002](docs/adr/0002-generated-parser-artifacts.md) を参照してください。
Zed 対応は次段階です。Rust crate だけでは、生成 C のない Git checkout を直接 C から
Wasm へ compile する Zed の要件は満たせません。生成済み固定 Git ref や検証用 extension
の案は配布契約に記録していますが、今回それらを公開しません。
