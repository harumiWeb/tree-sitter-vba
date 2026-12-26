// Shared maintainer/CI consumer. Cargo's build script never imports this module.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { PACKED_VBA_SHA256, PINNED_CLI_VERSION, RAW_VBA_SHA256 } from "./compact-vba-parser.mjs";

export const sha256 = path => createHash("sha256").update(readFileSync(path)).digest("hex");

export function validateDelivery(manifest, { source, tree, version }) {
  assert.match(source, /^[a-f0-9]{40}$/);
  assert.match(tree, /^[a-f0-9]{40}$/);
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
  assert.equal(manifest.source_commit, source, "wrong delivery source commit");
  assert.equal(manifest.source_tree, tree, "wrong delivery source tree");
  assert.equal(manifest.abi, 15);
  assert.equal(manifest.tree_sitter_cli, PINNED_CLI_VERSION);
  assert.equal(manifest.compact_vba_sha256, PACKED_VBA_SHA256);
  assert.equal(manifest.raw_vba_sha256, RAW_VBA_SHA256);
  assert.equal(manifest.reproducible, true);
  assert.equal(manifest.packages?.length, 2, "missing reproducibility provenance");
  const [first, second] = manifest.packages;
  assert.equal(first.iteration, "first");
  assert.equal(second.iteration, "second");
  for (const entry of [first, second]) {
    assert.equal(entry.version, version, "wrong delivery version");
    assert.equal(entry.filename, `tree-sitter-vba-${version}.crate`);
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(entry.compressed_bytes) && entry.compressed_bytes > 0 && entry.compressed_bytes < 10_000_000);
    assert.equal(entry.publish_dry_run_exit, 0);
  }
  assert.equal(first.sha256, second.sha256);
  assert.equal(first.compressed_bytes, second.compressed_bytes);
  assert.deepEqual(first.inventory, second.inventory, "producer inventories differ");
  assert.ok(Array.isArray(first.inventory) && first.inventory.length > 0);
  const names = new Set();
  for (const file of first.inventory) {
    assert.match(file.path, /^[\w./-]+$/);
    assert.ok(!file.path.startsWith("/") && !file.path.split("/").some(part => part === ".." || part === "." || part === ""));
    assert.ok(!names.has(file.path), "duplicate inventory path");
    names.add(file.path);
    assert.ok(Number.isSafeInteger(file.bytes) && file.bytes >= 0);
    assert.match(file.sha256, /^[a-f0-9]{64}$/);
  }
  for (const required of ["Cargo.toml", "Cargo.lock", "bindings/rust/lib.rs", "bindings/rust/build.rs", "bindings/rust/compact-vba.sha256",
    "vba/src/parser.c", "vb6/src/parser.c", "vb6/src/scanner.c", "vba/src/node-types.json", "vb6/src/node-types.json",
    "queries/highlights.scm", "queries/highlights-vb6.scm", "queries/folds.scm", "queries/tags.scm", "queries/symbols.scm", "queries/calls.scm", "queries/code-intelligence.json"])
    assert.ok(names.has(required), `missing delivery resource ${required}`);
  return first;
}

export function extractDelivery({ artifact, work, expected, checked }) {
  const manifestPath = join(artifact, "inventory.json");
  assert.match(expected.manifest_sha256, /^[a-f0-9]{64}$/);
  assert.match(expected.crate_sha256, /^[a-f0-9]{64}$/);
  assert.equal(sha256(manifestPath), expected.manifest_sha256, "transferred provenance hash mismatch");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const entry = validateDelivery(manifest, expected);
  assert.equal(entry.sha256, expected.crate_sha256, "provenance differs from producer crate hash");
  const archive = join(artifact, `first-${entry.filename}`);
  assert.ok(lstatSync(archive).isFile(), "missing delivery crate");
  assert.equal(lstatSync(archive).size, entry.compressed_bytes, "delivery crate size mismatch");
  assert.equal(sha256(archive), entry.sha256, "delivery crate hash mismatch");
  const prefix = `tree-sitter-vba-${entry.version}`;
  const listed = checked("tar", ["-tf", archive], work).trim().split(/\r?\n/).sort();
  assert.deepEqual(listed, entry.inventory.map(file => `${prefix}/${file.path}`).sort(), "archive inventory mismatch");
  checked("tar", ["-xf", archive], work);
  const crateRoot = join(work, prefix);
  for (const file of entry.inventory) {
    const path = join(crateRoot, file.path);
    assert.ok(lstatSync(path).isFile(), `not a regular delivery file: ${file.path}`);
    assert.equal(lstatSync(path).size, file.bytes, `delivery file size: ${file.path}`);
    assert.equal(sha256(path), file.sha256, `delivery file hash: ${file.path}`);
  }
  return { crateRoot, identity: { source_commit: manifest.source_commit, source_tree: manifest.source_tree, version: entry.version,
    crate_sha256: entry.sha256, compressed_bytes: entry.compressed_bytes, manifest_sha256: sha256(manifestPath), verified_files: entry.inventory.length } };
}

export function runCargoConsumer({ crateRoot, work, output, runtime, checked, run, env }) {
  assert.match(runtime, /^0\.(25|26)(?:\.\d+)?$/);
  const consumer = join(work, `consumer-${runtime}`);
  mkdirSync(join(consumer, "src"), { recursive: true });
  const selector = runtime.split(".").length === 3 ? `=${runtime}` : runtime;
  writeFileSync(join(consumer, "Cargo.toml"), `[package]\nname = "isolated-consumer"\nversion = "0.0.0"\nedition = "2021"\n[dependencies]\ntree-sitter-vba = { path = ${JSON.stringify(crateRoot.replaceAll("\\", "/"))} }\ntree-sitter = "${selector}"\nserde_json = "1"\n`);
  writeFileSync(join(consumer, "src/main.rs"), `use tree_sitter_vba::*;\nfn main() {\nfor (factory, schema, highlights) in [(LANGUAGE_VBA, VBA_NODE_TYPES, VBA_HIGHLIGHTS_QUERY), (LANGUAGE_VB6, VB6_NODE_TYPES, VB6_HIGHLIGHTS_QUERY)] {\nlet language = factory.into(); let mut parser = tree_sitter::Parser::new(); parser.set_language(&language).unwrap(); assert_eq!(language.abi_version(), 15);\nlet tree = parser.parse("Sub Demo()\\r\\n  Call Work(\\\"日本語😀\\\")\\r\\nEnd Sub\\r\\n", None).unwrap(); assert!(!tree.root_node().has_error());\nfor q in [highlights, FOLDS_QUERY, TAGS_QUERY, SYMBOLS_QUERY, CALLS_QUERY] { tree_sitter::Query::new(&language, q).unwrap(); }\nassert!(serde_json::from_str::<serde_json::Value>(schema).unwrap().is_array());\n} assert_eq!(serde_json::from_str::<serde_json::Value>(CODE_INTELLIGENCE_JSON).unwrap()["format_version"], 1); println!("both dialects/resources OK"); }\n`);
  checked("cargo", ["fetch"], consumer, env);
  const lockPath = join(consumer, "Cargo.lock");
  const lock = readFileSync(lockPath, "utf8");
  const resolved = lock.match(/\[\[package\]\]\s+name = "tree-sitter"\s+version = "([^"]+)"/)?.[1];
  assert.ok(resolved, "missing resolved runtime");
  assert.ok(runtime.split(".").length === 3 ? resolved === runtime : resolved.startsWith(`${runtime}.`), "wrong resolved runtime");
  copyFileSync(lockPath, join(output, `consumer-${runtime}.lock`));
  const cargoPath = checked(process.platform === "win32" ? "where.exe" : "which", ["cargo"], consumer, env).trim().split(/\r?\n/)[0];
  let paths = [dirname(cargoPath)];
  if (process.platform === "win32") paths.push(join(process.env.SystemRoot, "System32"), process.env.SystemRoot);
  else {
    const tools = join(consumer, "tool-path"); mkdirSync(tools);
    for (const tool of ["cargo", "rustc", "rustdoc", "rustup", "cc", "gcc", "clang", "ar", "as", "ld", "ranlib", "strip", "xcrun", "xcode-select", "sw_vers", "uname"]) {
      const located = run("which", [tool], consumer, env, true);
      if (located.status === 0) symlinkSync(located.stdout.trim().split("\n")[0], join(tools, tool));
    }
    paths = [tools];
  }
  const restricted = { ...env, PATH: paths.join(delimiter), CARGO_NET_OFFLINE: "true" };
  for (const tool of ["node", "pnpm", "go", "tree-sitter"]) {
    const probe = spawnSync(tool, ["--version"], { cwd: consumer, env: restricted, encoding: "utf8" });
    assert.equal(probe.error?.code, "ENOENT", `${tool} remains executable in isolated consumer`);
  }
  checked("cargo", ["run", "--offline", "--locked"], consumer, restricted);
  const result = { runtime, resolved_runtime: resolved, lock_sha256: sha256(lockPath), offline: true,
    unavailable: ["node", "pnpm", "go", "tree-sitter"], path: restricted.PATH };
  writeFileSync(join(output, `consumer-${runtime}.json`), JSON.stringify(result, null, 2) + "\n");
  return result;
}
