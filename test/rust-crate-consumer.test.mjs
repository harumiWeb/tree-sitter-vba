import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { extractDelivery, sha256, validateDelivery } from "../scripts/rust-crate-consumer.mjs";
import { PACKED_VBA_SHA256, RAW_VBA_SHA256, PINNED_CLI_VERSION } from "../scripts/compact-vba-parser.mjs";

const expected = { source: "a".repeat(40), tree: "b".repeat(40), version: "0.18.0" };
const files = ["Cargo.toml", "Cargo.lock", "bindings/rust/lib.rs", "bindings/rust/build.rs", "bindings/rust/compact-vba.sha256",
  "vba/src/parser.c", "vb6/src/parser.c", "vb6/src/scanner.c", "vba/src/node-types.json", "vb6/src/node-types.json",
  "queries/highlights.scm", "queries/highlights-vb6.scm", "queries/folds.scm", "queries/tags.scm", "queries/symbols.scm", "queries/calls.scm", "queries/code-intelligence.json"];
const hash = value => createHash("sha256").update(value).digest("hex");
const checked = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: "utf8" });
const delivery = (f, overrides = {}) => extractDelivery({ ...f, checked, expected: { ...expected,
  crate_sha256: f.manifest.packages[0].sha256, manifest_sha256: sha256(join(f.artifact, "inventory.json")), ...overrides } });

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "rust-delivery-control-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const staging = join(root, "staging"), artifact = join(root, "artifact"), work = join(root, "work");
  for (const path of [staging, artifact, work]) mkdirSync(path);
  const prefix = "tree-sitter-vba-0.18.0";
  const inventory = files.map(path => {
    const data = Buffer.from(`fixture ${path}\n`), full = join(staging, prefix, path);
    mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, data);
    return { path, bytes: data.length, sha256: hash(data) };
  });
  const archive = join(artifact, `first-${prefix}.crate`);
  checked("tar", ["-czf", archive, ...files.map(path => `${prefix}/${path}`)], staging);
  const entry = { version: expected.version, filename: `${prefix}.crate`, sha256: sha256(archive), compressed_bytes: readFileSync(archive).length, publish_dry_run_exit: 0, inventory };
  const manifest = { source_commit: expected.source, source_tree: expected.tree, abi: 15, tree_sitter_cli: PINNED_CLI_VERSION,
    raw_vba_sha256: RAW_VBA_SHA256, compact_vba_sha256: PACKED_VBA_SHA256, reproducible: true,
    packages: [{ ...entry, iteration: "first" }, { ...structuredClone(entry), iteration: "second" }] };
  const save = () => writeFileSync(join(artifact, "inventory.json"), JSON.stringify(manifest));
  save();
  return { artifact, work, manifest, archive, save };
}

test("delivered archive identity and every extracted file are verified", t => {
  const f = fixture(t);
  const result = delivery(f);
  assert.equal(result.identity.crate_sha256, sha256(f.archive));
  assert.equal(result.identity.verified_files, files.length);
  assert.equal(result.identity.source_commit, expected.source);
});

for (const key of ["source", "tree", "version"]) test(`reject a delivery for another ${key}`, t => {
  const f = fixture(t);
  assert.throws(() => validateDelivery(f.manifest, { ...expected, [key]: key === "version" ? "0.19.0" : "c".repeat(40) }), /wrong delivery/);
});
test("missing artifact fails instead of skipping the consumer", t => {
  const f = fixture(t); rmSync(f.archive);
  assert.throws(() => delivery(f), /ENOENT/);
});
test("same-length archive corruption fails the transferred hash", t => {
  const f = fixture(t), bytes = readFileSync(f.archive); bytes[bytes.length - 1] ^= 1; writeFileSync(f.archive, bytes);
  assert.throws(() => delivery(f), /delivery crate hash mismatch/);
});
test("extracted resource hash mismatch cannot become consumer success", t => {
  const f = fixture(t);
  for (const entry of f.manifest.packages) entry.inventory[0].sha256 = "0".repeat(64);
  f.save();
  assert.throws(() => delivery(f), /delivery file hash/);
});
test("archive entries and producer repetitions must match the inventory", t => {
  const f = fixture(t); f.manifest.packages[1].sha256 = "0".repeat(64); f.save();
  assert.throws(() => delivery(f), /Expected values to be strictly equal/);
});
test("an archive missing a declared inventory entry fails before extraction", t => {
  const f = fixture(t);
  for (const entry of f.manifest.packages) entry.inventory.push({ path: "expected-extra.txt", bytes: 0, sha256: hash("") });
  f.save();
  assert.throws(() => delivery(f), /archive inventory mismatch/);
});
test("producer-bound provenance and archive digests cannot be replaced together", t => {
  const f = fixture(t);
  assert.throws(() => delivery(f, { manifest_sha256: "0".repeat(64) }), /transferred provenance hash mismatch/);
  assert.throws(() => delivery(f, { crate_sha256: "0".repeat(64) }), /provenance differs from producer crate hash/);
});

function assertWorkflowRouting(workflowText) {
  // This guards this workflow's literal routing contract. actionlint separately
  // validates full YAML and GitHub expression/shell semantics.
  // Normalize checkout line endings only for static workflow assertions.
  // Artifact/parser/schema byte and hash verification remains untouched.
  const text = workflowText.replace(/\r\n/g, "\n");
  const job = name => {
    const start = text.indexOf(`\n  ${name}:\n`); assert.notEqual(start, -1, `missing ${name} job`);
    const tail = text.slice(start + 1), next = tail.slice(1).search(/\n  [\w-]+:\n/);
    return next < 0 ? tail : tail.slice(0, next + 1);
  };
  const consumer = job("consumer"), producer = job("package"), source = job("test");
  for (const block of [consumer, source]) {
    assert.match(block, /os: \[windows-latest, ubuntu-latest, macos-latest\]/);
    assert.match(block, /runtime: \[0\.25\.10, 0\.26\.13\]/);
    assert.match(block, /runs-on: \$\{\{ matrix\.os \}\}/);
  }
  assert.match(consumer, /needs: package/);
  assert.match(producer, /source: \$\{\{ steps\.source\.outputs\.commit \}\}/);
  assert.match(consumer, /ref: \$\{\{ needs\.package\.outputs\.source \}\}/);
  assert.match(producer, /uses: actions\/upload-artifact@v4[\s\S]*name: rust-crate-delivery/);
  assert.match(producer, /build\/rust-release\/first-\*\.crate\s+build\/rust-release\/inventory\.json\s+if-no-files-found: error/);
  assert.match(consumer, /uses: actions\/download-artifact@v4\s+with:\s+name: rust-crate-delivery\s+path: build\/rust-crate-delivery/);
  assert.match(consumer, /run: node scripts\/check-rust-crate-consumer\.mjs build\/rust-crate-delivery build\/rust-crate-consumer '\$\{\{ matrix\.runtime \}\}' '\$\{\{ needs\.package\.outputs\.source \}\}' '\$\{\{ needs\.package\.outputs\.crate_sha256 \}\}' '\$\{\{ needs\.package\.outputs\.inventory_sha256 \}\}'/);
  assert.deepEqual([...consumer.matchAll(/^\s+if: (.+)$/gm)].map(match => match[1]), ["always()"]);
  assert.doesNotMatch(consumer, /run:.*(?:pnpm|generate)/);
}

const workflowText = () => readFileSync(resolve(import.meta.dirname, "../.github/workflows/rust.yml"), "utf8");

test("every literal workflow OS/runtime row reaches the producer artifact consumer", () => {
  assertWorkflowRouting(workflowText());
});

for (const [name, newline] of [["LF", "\n"], ["CRLF", "\r\n"]]) {
  const canonical = () => workflowText().replace(/\r\n/g, "\n");
  const checkout = text => text.replace(/\n/g, newline);
  test(`${name} checkout preserves the same source workflow routing contract`, () => {
    const source = canonical(), text = checkout(source);
    assert.equal(text.replace(/\r\n/g, "\n"), source);
    assert.equal(text.includes("\r\n"), name === "CRLF");
    assertWorkflowRouting(text);
  });
  test(`${name} checkout still rejects every missing required job`, () => {
    for (const job of ["consumer", "package", "test"]) {
      const source = canonical(), broken = source.replace(`\n  ${job}:\n`, `\n  absent-${job}:\n`);
      assert.notEqual(broken, source);
      assert.throws(() => assertWorkflowRouting(checkout(broken)), new RegExp(`missing ${job} job`));
    }
  });
  test(`${name} checkout still rejects broken artifact routing and borrowing from the next job`, () => {
    const source = canonical();
    const wrongArtifact = source.replace("name: rust-crate-delivery\n          path: build/rust-crate-delivery", "name: wrong-artifact\n          path: build/rust-crate-delivery");
    assert.notEqual(wrongArtifact, source);
    assert.throws(() => assertWorkflowRouting(checkout(wrongArtifact)), assert.AssertionError);
    const borrowedNeeds = source.replace("    needs: package\n", "") + "\n  decoy:\n    needs: package\n";
    assert.notEqual(borrowedNeeds, source);
    assert.throws(() => assertWorkflowRouting(checkout(borrowedNeeds)), assert.AssertionError);
  });
}
