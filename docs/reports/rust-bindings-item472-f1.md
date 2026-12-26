# Item472 Rust 独立 Pass 1 F1 修正引継ぎ

F1（P2）は妥当だった。既存の source test matrix は3 OS ×2 runtimeだったが、配布 `.crate` を展開して別の標準Cargo consumerから使う恒久CI経路はUbuntuのpackage job内だけだった。source matrixを維持し、Ubuntuで組み立てる同じartifactを全6行へ渡すconsumer jobを追加した。この報告は実装者の自己検証であり、独立 Pass 2 の代用ではない。

## 固定対象と境界

- 修正base: `99bded79f8f92dc51caaa0d28a7594e84bf8191f`。
- 実装・実測source: `be3f2d3ef075943267ecd86c25ca3e3959209fd4`、tree `25b8e5283704e4b9d763901c0f24453af052d301`。
- 実装commit: `952b9a4fc0d8fe759a6d1df9102cdf5f7a21a1fa` と `be3f2d3ef075943267ecd86c25ca3e3959209fd4`。この後の引継ぎcommitは報告・進捗だけを固定する。最終target/tree、全差分path/blob OID、clean状態は永続引継ぎの `handoff.json` に保存する。
- 読み取った確定Pass 1 report: `C:/Users/HARUMI/orca/artifacts/item472/rust-independent-review-pass1/report.ja.md`、SHA256 `5f63eccf65fd6f6ea3b8a9d6ad7663d49de25d5c43617ee9edeb3168b6f198bd`。元のartifactは変更していない。
- Issueは既存Rust実装の継続。新規公開・push・PR・merge・tag・名前予約・下流投稿は行っていない。Cargo publishは既存stagingの `--dry-run` のみ。
- grammar/query/CST/ABI/compact pins/version/Cargo依存/既存品質gateは変更していない。巨大な生成Cは追加追跡していない。

## 修正内容

`.github/workflows/rust.yml` の既存source matrixを保持した。Ubuntu package jobの2回組立を再利用し、最初のcrateと `inventory.json` を `rust-crate-delivery` artifactとして一度だけuploadする。producerの固定commit、crate SHA256、inventory SHA256をjob outputsへ束縛する。新しいconsumer jobはWindows MSVC/Linux/macOS × `0.25.10`/`0.26.13` の6行すべてで同じartifactをdownloadし、producerのcommitをcheckoutして検証する。consumer側では文法生成・pnpm installを実行しない。

`scripts/rust-crate-consumer.mjs` に既存stagingのconsumerを抽出し、producerと新CLI `scripts/check-rust-crate-consumer.mjs` で共有した。検証はproducer outputsのhash、source commit/tree/version、ABI・生成器・compact pins、2回組立一致、圧縮bytes、tar収録pathの完全一致、展開後の全ファイルのbytes/hashを確認する。artifact紛失・取り違え・改変は失敗する。artifact uploadも `if-no-files-found: error`。consumer実行stepにOSを除外する条件はない。権限は `contents: read` のまま。

独立した最小Cargo projectは展開crateへの標準path依存を持ち、各行のruntimeをexact指定する。`cargo fetch` 後にlockを保存し、Node/pnpm/Go/tree-sitter CLIが実行できないPATHと `CARGO_NET_OFFLINE=true` で `cargo run --offline --locked` を行う。両LanguageFnを同じprocessへloadし、UTF8/CRLFのソース、ABI15、両schema、dialect highlights、共有Folds/Tags/Symbols/Callsのquery compile、Code Intelligence JSONを実行確認する。ホスト上のNodeは検証の起動役であり、consumerのPATHには含まれない。

## 実測

| 対象 | 結果 | 根拠 |
| --- | --- | --- |
| Windows source固定の2回組立 | exit 0、crate完全一致 | `producer-final/commands.json`、`inventory.json` |
| cargo package --list / package / publish --dry-run | 2回ともexit 0 | 同commandsと個別log |
| 展開crate cargo test、compact guardの正負例 | 成功、意図した改変のみexit 101 | 同commandsと個別log |
| Windows MSVC consumer / 0.25.10 | exit 0、offline | `windows-025/result.json`、commands、lock |
| Windows MSVC consumer / 0.26.13 | exit 0、offline | `windows-026/result.json`、commands、lock |
| Linux consumer / 0.25.10 | exit 0、offline | `runtime-0.25.10/result.json`、commands、lock |
| Linux consumer / 0.26.13 | exit 0、offline | `runtime-0.26.13/result.json`、commands、lock |
| focused Node tests | Windows/WSLとも11件成功、skip 0 | `focused-test.log`、`pnpm-test.log`冒頭 |
| 実artifactに誤ったproducer hashを指定 | 期待したexit 1、Cargo前に拒否 | `negative-wrong-digest.log` |
| actionlint 1.7.12 | exit 0 | `actionlint.log`（空は成功） |
| PyYAML 6.0.3でbefore/after経路監査 | exit 0、旧consumer matrix 0行→新6行 | `workflow-routes.json`、`workflow-routes.py` |
| 必須 pnpm test（WSL Ubuntu24.04） | exit 0 | `pnpm-test.log`、`run-pnpm-test.sh` |

WindowsはRust/Cargo 1.101.0、host `x86_64-pc-windows-msvc`、MSVC compiler 19.51.36247（tools directory 14.51.36231）、Node22.23.4で実行した。既存の環境変数CCが無効なMSYS GCCを指していたため、Windows検証childではCCだけをunsetした。Linux consumerはDocker Desktop上の `rust@sha256:ee8a3230f0354f37138a93947f3e75893448215e160623e125340aa2da114b1d`（Rust/Cargo1.100.1、Debian bookworm/GCC12.2）とNode22.23.3で実行した。sourceはGit archiveの固定treeと元commit objectを復元し、checkout HEAD/tree一致を検証した。依存取得のonline prefetchと最終offline build/runを分離している。

今回のローカルproducerはWindowsであり、CIのUbuntu producer自体をhosted実行した証拠ではない。4 consumerは同じローカルproducerのcrateを別ディレクトリ／Linuxコンテナへ渡した。macOS実行、GitHub artifact service経由の転送、GitHub hosted 6行は未実行。YAML/式/共通CLI/Windows PowerShellとPOSIXのpath処理をactionlint・経路監査・実行で確認したが、macOS成功とは主張しない。

最終 `pnpm test` は既存corpus、comparison ownership、stressを実行した。grammar等の無変更を差分で確認し、今回の限定変更に関係しない全重量 `pnpm check`、raw/packed proof、Wasm/Go/C/native 24組の全再実行は行っていない。既存gateの定義は維持し、Pass 1の固定結果と今回の実測を混同しない。

## 配布物の同一性とcrate inputへの影響

- crate: `tree-sitter-vba-0.18.0.crate`、32ファイル、2,877,102 compressed bytes。
- crate SHA256: `928ba3d2dd2bb56daaa817d78944d096e77a4e87bfa2e76a0ebcbbfef1e3f8ea`。2回組立と4 consumerで一致。
- 配送inventory SHA256: `ecf353e83a856bc3a9ec18ef5436fcf3da230c4d9f759cfa11a4280e770f4165`。4 consumerで一致。
- producer inventoryの全32 path/bytes/hash、2回の比較結果、runtimeごとのlock hashは機械inventoryに収録する。manifestはsource/toolchain/temp pathを含むため、別producerでmanifestそのものの同じhashになるとは主張しない。
- 既存stagingの `sourcePaths` と差分の積集合は `docs/specs/rust-bindings.md` だけ。CI説明を配布specへ反映したため、旧crate（2,876,894 bytes）から208 bytes増え、hashも変わる。Cargo/bindings/grammar/query/generated-C入力は同一である。追加CI/helper/test/reportはcrate include対象外。版番号は0.18.0のまま。
- 10,000,000 bytesとの差は7,122,898 bytes。今回の不変なcompact C/両dialectを除外してサイズを調整していない。

## Pass 2 用の再現手順と保存先

永続保存先は `C:/Users/HARUMI/orca/artifacts/item472/rust-f1-remediation/`。`handoff.json` が最終target/tree/clean状態/全path blob OIDを示す。`evidence/` に実crate2個・inventory・全producer/consumer commands/exit/log・lock・focused tests・監査スクリプトを保存する。`source.bundle` で固定commitを別workspaceへ復元できる。`files.sha256.json` で保存物のhashを検査できる。元Pass 1保存先は読み取りのみ。

```powershell
rtk git show be3f2d3ef075943267ecd86c25ca3e3959209fd4
rtk proxy actionlint .github/workflows/rust.yml
rtk node --test test/rust-crate-consumer.test.mjs
# producerは通常のmaintainer準備後、未存在の出力先で実行する
rtk node scripts/check-rust-release.mjs build/review-package be3f2d3ef075943267ecd86c25ca3e3959209fd4
# 配送済みartifactをconsumerへ渡す例（出力先は未存在であること）
rtk node scripts/check-rust-crate-consumer.mjs <delivery-dir> <new-output-dir> 0.25.10 be3f2d3ef075943267ecd86c25ca3e3959209fd4 928ba3d2dd2bb56daaa817d78944d096e77a4e87bfa2e76a0ebcbbfef1e3f8ea ecf353e83a856bc3a9ec18ef5436fcf3da230c4d9f759cfa11a4280e770f4165
```

Pass 2ではbase→最終targetの限定差分、producer outputsとartifactの束縛、欠損時の失敗、全6行の到達性、OSのshell/path妥当性を確認する。公開はowner/coordinatorの後続承認が必要であり、今回の修正やdry-runで公開権限を得たことにはしない。
