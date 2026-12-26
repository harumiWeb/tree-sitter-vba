// Maintainer packaging only. Never invoked by Cargo build.rs and never uploads.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPackedVbaParser, PACKED_VBA_SHA256, PINNED_CLI_VERSION, RAW_VBA_SHA256 } from "./compact-vba-parser.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const [destination, revision = "HEAD", ...extra] = process.argv.slice(2);
assert.ok(destination && extra.length === 0, "usage: node scripts/check-rust-release.mjs NEW_OUTPUT_DIRECTORY [COMMIT]");
const output = resolve(destination);
// mkdir without recursive rejects accidental reuse of older evidence.
mkdirSync(dirname(output), { recursive: true });
mkdirSync(output);
const scratch = mkdtempSync(join(tmpdir(), "tree-sitter-rust-release-"));
const commands = [];
const sha = path => createHash("sha256").update(readFileSync(path)).digest("hex");
function run(command, args, cwd = repo, env = process.env, allowedFailure = false) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const record = { command, args, cwd, exit: result.status, error: result.error?.message };
  const log = `${String(commands.length).padStart(3, "0")}.log`;
  commands.push({ ...record, log });
  writeFileSync(join(output, log), (result.stdout || "") + (result.stderr || ""));
  writeFileSync(join(output, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
  console.log(`${result.status}: ${command} ${args.join(" ")}`);
  if (!allowedFailure && (result.error || result.status !== 0))
    throw Error(`command failed; see ${join(output, log)}: ${result.error?.message || result.stderr}`);
  return result;
}
function checked(command, args, cwd, env) { return run(command, args, cwd, env).stdout; }
const commit = checked("git", ["rev-parse", "--verify", `${revision}^{commit}`]).trim();
const tree = checked("git", ["rev-parse", `${commit}^{tree}`]).trim();
const toolchain = { cargo: checked("cargo", ["--version"]).trim(), rustc: checked("rustc", ["-Vv"]).trim(),
  node: process.version, platform: process.platform, arch: process.arch };
const env = { ...process.env, SOURCE_DATE_EPOCH: "0", CARGO_INCREMENTAL: "0" };
const sourcePaths = ["Cargo.toml", "Cargo.lock", "LICENSE", "README.md", "README.ja.md", "docs/specs/rust-bindings.md", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
  "tree-sitter.json", "common", "queries", "vba/grammar.js", "vba/src", "vb6/grammar.js", "vb6/src", "bindings/rust",
  "scripts/run-tree-sitter.mjs", "scripts/compact-vba-parser.mjs"];
const packages = [];
let referenceInventory;
for (const iteration of ["first", "second"]) {
  const work = join(scratch, iteration);
  mkdirSync(work);
  const archive = join(work, "source.tar");
  checked("git", ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "archive", "--output", archive, commit, ...sourcePaths]);
  const source = join(work, "source");
  mkdirSync(source);
  checked("tar", ["-xf", archive], source);
  const version = JSON.parse(readFileSync(join(source, "package.json"))).version;
  assert.ok(readFileSync(join(source, "Cargo.toml"), "utf8").includes(`version = "${version}"`), "one release version");
  const schemas = ["vba", "vb6"].map(d => sha(join(source, d, "src/node-types.json")));
  symlinkSync(join(repo, "node_modules"), join(source, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  for (const dialect of ["vba", "vb6"]) {
    checked(process.execPath, ["scripts/run-tree-sitter.mjs", "generate", "--abi", "15", "--output", `${dialect}/src`, `${dialect}/grammar.js`], source, env);
  }
  assert.deepEqual(["vba", "vb6"].map(d => sha(join(source, d, "src/node-types.json"))), schemas, "tracked schemas are stale");
  checkPackedVbaParser(readFileSync(join(source, "vba/src/parser.c"), "utf8"));
  assert.equal(readFileSync(join(source, "bindings/rust/compact-vba.sha256"), "utf8").trim(), PACKED_VBA_SHA256, "Rust compact pin differs from the maintained compactor guard");
  // The maintainer dependency link is generation-only. Remove the link itself
  // (never recurse into its target) before Cargo inspects package contents.
  if (process.platform === "win32") rmdirSync(join(source, "node_modules"));
  else unlinkSync(join(source, "node_modules"));
  const list = checked("cargo", ["package", "--list", "--locked"], source, env).trim().split(/\r?\n/).map(path => path.replaceAll("\\", "/")).sort();
  const required = ["Cargo.toml", "Cargo.toml.orig", "Cargo.lock", "README.md", "LICENSE", "bindings/rust/lib.rs", "bindings/rust/build.rs", "bindings/rust/compact-vba.sha256",
    "vba/src/parser.c", "vb6/src/parser.c", "vb6/src/scanner.c", "vba/src/tree_sitter/parser.h", "vb6/src/tree_sitter/parser.h", "vb6/src/tree_sitter/alloc.h",
    "vba/src/node-types.json", "vb6/src/node-types.json", "queries/highlights.scm", "queries/highlights-vb6.scm", "queries/folds.scm",
    "queries/tags.scm", "queries/symbols.scm", "queries/calls.scm", "queries/code-intelligence.json"];
  for (const file of required) assert.ok(list.includes(file), `missing ${file}`);
  assert.ok(list.every(path => !/^(corpus|node_modules|build|common)\//.test(path)), "unnecessary assets in crate");
  if (referenceInventory) assert.deepEqual(list, referenceInventory);
  referenceInventory = list;
  checked("cargo", ["package", "--locked"], source, env);
  const dryRun = run("cargo", ["publish", "--dry-run", "--locked"], source, env, true);
  const name = `tree-sitter-vba-${version}.crate`;
  const path = join(source, "target/package", name);
  const bytes = statSync(path).size;
  const digest = sha(path);
  copyFileSync(path, join(output, `${iteration}-${name}`));
  // Inspect actual archive entries, not only Cargo's planned list.
  const entries = checked("tar", ["-tf", path], source).trim().split(/\r?\n/).map(p => p.replace(`tree-sitter-vba-${version}/`, "")).sort();
  assert.deepEqual(entries, list, "actual .crate inventory differs");
  const extracted = join(work, "extracted");
  mkdirSync(extracted);
  checked("tar", ["-xf", path], extracted);
  const crateRoot = join(extracted, `tree-sitter-vba-${version}`);
  const inventory = list.map(file => ({ path: file, bytes: statSync(join(crateRoot, file)).size, sha256: sha(join(crateRoot, file)) }));
  packages.push({ iteration, version, filename: name, sha256: digest, compressed_bytes: bytes,
    limit_bytes: 10_000_000, below_limit: bytes < 10_000_000, publish_dry_run_exit: dryRun.status, inventory });
  writeFileSync(join(output, "partial-inventory.json"), JSON.stringify({ source_commit: commit, source_tree: tree, packages }, null, 2) + "\n");
  assert.equal(dryRun.status, 0, "cargo publish --dry-run failed; inspect the retained command log (no upload was attempted)");
  assert.ok(bytes < 10_000_000, `crate exceeds 10,000,000 bytes: ${bytes}`);
  if (iteration === "first") {
    // Test the extracted crate too, so all distributed test resources are exercised.
    checked("cargo", ["test", "--locked", "--offline"], crateRoot, env);
    const vbaPath = join(crateRoot, "vba/src/parser.c");
    const reviewedC = readFileSync(vbaPath);
    try {
      // A trailing newline is valid C and preserves grammar semantics: this
      // must fail at the reviewed-byte guard, not at the C compiler.
      writeFileSync(vbaPath, Buffer.concat([reviewedC, Buffer.from("\n")]));
      const rejected = run("cargo", ["check", "--locked", "--offline"], crateRoot, env, true);
      assert.notEqual(rejected.status, 0, "Cargo accepted modified VBA C");
      assert.match(rejected.stderr, /VBA parser is not the reviewed compact artifact/);
    } finally {
      writeFileSync(vbaPath, reviewedC);
    }
    checked("cargo", ["check", "--locked", "--offline"], crateRoot, env);
    for (const runtime of ["0.25", "0.26"]) {
      const consumer = join(work, `consumer-${runtime}`);
      mkdirSync(join(consumer, "src"), { recursive: true });
      writeFileSync(join(consumer, "Cargo.toml"), `[package]\nname = "isolated-consumer"\nversion = "0.0.0"\nedition = "2021"\n[dependencies]\ntree-sitter-vba = { path = ${JSON.stringify(crateRoot.replaceAll("\\", "/"))} }\ntree-sitter = "${runtime}"\nserde_json = "1"\n`);
      writeFileSync(join(consumer, "src/main.rs"), `use tree_sitter_vba::*;\nfn main() {\nfor (factory, schema, highlights) in [(LANGUAGE_VBA, VBA_NODE_TYPES, VBA_HIGHLIGHTS_QUERY), (LANGUAGE_VB6, VB6_NODE_TYPES, VB6_HIGHLIGHTS_QUERY)] {\nlet language = factory.into(); let mut parser = tree_sitter::Parser::new(); parser.set_language(&language).unwrap();\nlet tree = parser.parse("Sub Demo()\\r\\n  Call Work(\\\"日本語😀\\\")\\r\\nEnd Sub\\r\\n", None).unwrap(); assert!(!tree.root_node().has_error());\nfor q in [highlights, FOLDS_QUERY, TAGS_QUERY, SYMBOLS_QUERY, CALLS_QUERY] { tree_sitter::Query::new(&language, q).unwrap(); }\nassert!(serde_json::from_str::<serde_json::Value>(schema).unwrap().is_array());\n} assert_eq!(serde_json::from_str::<serde_json::Value>(CODE_INTELLIGENCE_JSON).unwrap()["format_version"], 1); println!("both dialects/resources OK"); }\n`);
      checked("cargo", ["fetch"], consumer, env); // Dependency network is explicit and separate.
      const consumerLock = readFileSync(join(consumer, "Cargo.lock"));
      copyFileSync(join(consumer, "Cargo.lock"), join(output, `consumer-${runtime}.lock`));
      // Minimal PATH: Cargo/Rust, ordinary C tools/SDK, and OS only. No Node,
      // pnpm, Go, or tree-sitter CLI directories. Rustup shims need CARGO_HOME.
      const cargoPath = checked(process.platform === "win32" ? "where.exe" : "which", ["cargo"]).trim().split(/\r?\n/)[0];
      let pathEntries = [dirname(cargoPath)];
      if (process.platform === "win32") {
        pathEntries.push(join(process.env.SystemRoot, "System32"), process.env.SystemRoot);
        // cc discovers installed MSVC and the SDK through the registry.
      } else {
        const tools = join(consumer, "tool-path");
        mkdirSync(tools);
        for (const tool of ["cargo", "rustc", "rustdoc", "rustup", "cc", "gcc", "clang", "ar", "as", "ld", "ranlib", "strip", "xcrun", "xcode-select", "sw_vers", "uname"]) {
          const located = run("which", [tool], consumer, env, true);
          if (located.status === 0) symlinkSync(located.stdout.trim().split("\n")[0], join(tools, tool));
        }
        pathEntries = [tools];
      }
      const restricted = { ...env, PATH: pathEntries.join(delimiter), CARGO_NET_OFFLINE: "true" };
      // Assert the unavailable tools instead of inferring it from PATH strings.
      for (const tool of ["node", "pnpm", "go", "tree-sitter"]) {
        const probe = spawnSync(tool, ["--version"], { cwd: consumer, env: restricted, encoding: "utf8" });
        assert.equal(probe.error?.code, "ENOENT", `${tool} remains executable in isolated consumer`);
      }
      checked("cargo", ["run", "--offline", "--locked"], consumer, restricted);
      writeFileSync(join(output, `consumer-${runtime}.json`), JSON.stringify({ runtime, lock_sha256: createHash("sha256").update(consumerLock).digest("hex"),
        offline: true, unavailable: ["node", "pnpm", "go", "tree-sitter"], path: restricted.PATH }, null, 2) + "\n");
    }
  }
}
assert.equal(packages[0].sha256, packages[1].sha256, "crate is not byte-reproducible");
const manifest = { source_commit: commit, source_tree: tree, scratch, toolchain, abi: 15,
  tree_sitter_cli: PINNED_CLI_VERSION, raw_vba_sha256: RAW_VBA_SHA256, compact_vba_sha256: PACKED_VBA_SHA256,
  compact_guard_negative_control: { valid_c_with_modified_bytes_rejected: true, reviewed_bytes_restored_and_built: true },
  reproducible: true, packages, commands: "commands.json" };
writeFileSync(join(output, "inventory.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ source_commit: commit, scratch, sha256: packages[0].sha256, compressed_bytes: packages[0].compressed_bytes, reproducible: true }, null, 2));
// Retain scratch and logs deliberately for independent diagnosis and review.
