import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PINNED_CLI_VERSION } from "./compact-vba-parser.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const abi = 15;
const runtimeCommit = "7f534862c3ec939c3a6ee147f7600ef5c1bf900f"; // upstream v0.26.9
const runtimeUrl = "https://github.com/tree-sitter/tree-sitter.git";
const manifestName = "c-parsers.json";
const checksumName = "SHA256SUMS";
const registryName = "queries/code-intelligence.json";
const dialects = {
  vba: { highlights: "queries/highlights.scm", scanner: [] },
  vb6: { highlights: "queries/highlights-vb6.scm", scanner: ["src/scanner.c", "src/tree_sitter/alloc.h"] },
};

function run(command, args, cwd, capture = false) {
  console.log(`+ (cd ${cwd}) ${command} ${args.join(" ")}`);
  return execFileSync(command, args, {
    cwd, encoding: "utf8", stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
    env: { ...process.env, LC_ALL: "C", TAR_OPTIONS: "", GZIP: "" },
  });
}

function json(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function queryPaths(root, dialect) {
  const registry = json(join(root, registryName));
  assert.equal(registry.format_version, 1);
  const entry = registry.dialects[dialect];
  assert.deepEqual(Object.keys(entry).sort(), ["calls", "symbols", "tags"]);
  const paths = [...Object.values(entry), dialects[dialect].highlights, "queries/folds.scm"];
  for (const path of paths) assert.match(path, /^queries\/[\w-]+\.scm$/);
  return { tags: entry.tags, symbols: entry.symbols, calls: entry.calls,
    highlights: dialects[dialect].highlights, folds: "queries/folds.scm" };
}

function inventory(root, dialect) {
  return [...new Set([
    "LICENSE", "src/parser.c", "src/node-types.json", "src/tree_sitter/parser.h",
    ...dialects[dialect].scanner, registryName, ...Object.values(queryPaths(root, dialect)),
  ])].sort();
}

function tarArchive(path, cwd, files) {
  run("tar", [
    "--create", "--use-compress-program=gzip -n", "--format=ustar", "--mtime=@0",
    "--owner=0", "--group=0", "--numeric-owner", "--mode=0644", "--file", path, ...files,
  ], cwd);
}

function checksumList(dir, names) {
  return names.map((name) => `${sha256(join(dir, name))}  ${name}\n`).join("");
}

function pack(work, commit, tag) {
  mkdirSync(work);
  const sourceTar = join(work, "source.tar");
  // Snapshot the actual Git inputs. Existing generated files and tracked edits
  // in the invoking checkout cannot enter the archive or its provenance.
  run("git", ["archive", "--output", sourceTar, commit,
    "LICENSE", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tree-sitter.json",
    "common", "queries", "vba/grammar.js", "vba/src", "vb6/grammar.js", "vb6/src",
    "scripts/run-tree-sitter.mjs", "scripts/compact-vba-parser.mjs"], repo);
  const source = join(work, "source");
  mkdirSync(source);
  run("tar", ["-xf", sourceTar], source);
  const version = json(join(source, "package.json")).version;
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/);
  if (tag !== null) assert.equal(tag, `v${version}`, "release tag must match package version");

  symlinkSync(join(repo, "node_modules"), join(source, "node_modules"), "dir");
  run("pnpm", ["generate"], source);
  const cli = run("pnpm", ["exec", "tree-sitter", "--version"], source, true).trim();
  assert.equal(cli.split(/\s+/)[1], PINNED_CLI_VERSION);
  console.log(cli);

  const assets = join(work, "assets");
  mkdirSync(assets);
  const archives = Object.keys(dialects).map((dialect) => {
    const staging = join(work, dialect);
    mkdirSync(staging);
    for (const file of inventory(source, dialect)) {
      const output = join(staging, file);
      mkdirSync(dirname(output), { recursive: true });
      const input = file.startsWith("src/") ? `${dialect}/${file}` : file;
      copyFileSync(join(source, input), output);
    }
    const name = `tree-sitter-${dialect}-${version}-c.tar.gz`;
    const path = join(assets, name);
    tarArchive(path, staging, inventory(staging, dialect));
    return { dialect, name, sha256: sha256(path) };
  });
  const manifest = { version, tag, commit, tree_sitter_cli: PINNED_CLI_VERSION, abi, archives };
  writeFileSync(join(assets, manifestName), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(assets, checksumName), checksumList(assets, [...archives.map(({ name }) => name), manifestName]));
  return { source, assets, manifest };
}

function verifyChecksums(assets, expected) {
  const manifest = json(join(assets, manifestName));
  assert.deepEqual(manifest, expected, "manifest metadata or archive hashes differ from the build");
  for (const { name, sha256: digest } of manifest.archives) {
    assert.equal(sha256(join(assets, name)), digest, `manifest archive hash mismatch: ${name}`);
  }
  const names = [...manifest.archives.map(({ name }) => name), manifestName];
  assert.equal(readFileSync(join(assets, checksumName), "utf8"), checksumList(assets, names), "SHA256SUMS mismatch");
}

function extractArchive(path, cwd, expectedFiles) {
  const entries = run("tar", ["-tf", path], cwd, true).trimEnd().split("\n").sort();
  assert.deepEqual(entries, expectedFiles, "archive file inventory mismatch");
  run("tar", ["-xf", path], cwd);
  for (const file of expectedFiles) assert.ok(statSync(join(cwd, file)).isFile(), file);
}

function verifyConsumer({ source, assets, manifest }, work, runtime) {
  mkdirSync(work);
  const fixture = join(repo, "test/c-release/consumer.c");
  const expected = json(join(repo, "test/c-release/captures.json"));
  for (const { dialect, name } of manifest.archives) {
    const cwd = join(work, dialect);
    mkdirSync(cwd);
    // Compare to the committed registry and then resolve the copies from the
    // extracted registry before invoking the consumer in the extracted root.
    const files = inventory(source, dialect);
    extractArchive(join(assets, name), cwd, files);
    const paths = queryPaths(cwd, dialect);
    assert.deepEqual(paths, queryPaths(source, dialect));
    assert.ok(Array.isArray(json(join(cwd, "src/node-types.json"))));
    copyFileSync(fixture, join(cwd, "consumer.c"));
    run("cc", ["-std=c11", `-DGRAMMAR=tree_sitter_${dialect}`, `-DABI=${abi}`,
      ...(dialect === "vb6" ? ["-DVB6"] : []), "-Isrc", "-I", join(runtime, "lib/include"),
      "consumer.c", "src/parser.c", ...dialects[dialect].scanner.filter((file) => file.endsWith(".c")),
      join(runtime, "runtime.o"), "-o", "consumer"], cwd);
    const output = run("./consumer", [manifest.version.split(/[-+]/, 1)[0], ...Object.values(paths)], cwd, true);
    process.stdout.write(output);
    assert.deepEqual(output.trimEnd().split("\n").sort(), [...expected[dialect]].sort(), `${dialect} captures`);

    if (dialect === "vb6") {
      for (const missing of ["src/scanner.c", paths.calls]) {
        const incomplete = join(work, "incomplete.tar.gz");
        tarArchive(incomplete, cwd, files.filter((file) => file !== missing));
        assert.throws(() => extractArchive(incomplete, cwd, files), /archive file inventory mismatch/);
        console.log(`Rejected archive missing ${missing}`);
      }
    }
  }
}

const [output, tag = null, ...extra] = process.argv.slice(2);
assert.ok(output && extra.length === 0, "usage: node scripts/check-c-release.mjs NEW_OUTPUT_DIRECTORY [TAG]");
assert.equal(process.platform, "linux", "C release verification uses the Linux toolchain");
const outputDir = resolve(output);
const commit = run("git", ["rev-parse", "HEAD"], repo, true).trim();
if (tag !== null) {
  const taggedCommit = run("git", ["rev-parse", "--verify", `refs/tags/${tag}^{commit}`], repo, true).trim();
  assert.equal(taggedCommit, commit, "release tag must point to the built commit");
}

const work = mkdtempSync(join(tmpdir(), "tree-sitter-c-release-"));
try {
  const first = pack(join(work, "first"), commit, tag);
  const second = pack(join(work, "second"), commit, tag);
  const { assets, manifest } = first;
  verifyChecksums(assets, manifest);
  verifyChecksums(second.assets, manifest);
  const names = [...manifest.archives.map(({ name }) => name), manifestName, checksumName];
  for (const name of names) {
    assert.ok(readFileSync(join(assets, name)).equals(readFileSync(join(second.assets, name))), `${name} is not reproducible`);
    console.log(`Identical: ${sha256(join(assets, name))}  ${name}`);
  }

  const runtime = join(work, "runtime");
  mkdirSync(runtime);
  run("git", ["init", "-q"], runtime);
  run("git", ["fetch", "--no-tags", "--depth=1", runtimeUrl, runtimeCommit], runtime);
  assert.equal(run("git", ["rev-parse", "FETCH_HEAD"], runtime, true).trim(), runtimeCommit);
  run("git", ["checkout", "--detach", runtimeCommit], runtime);
  run("cc", ["--version"], runtime);
  run("cc", ["-std=c11", "-D_DEFAULT_SOURCE", "-Ilib/include", "-Ilib/src", "-c", "lib/src/lib.c", "-o", "runtime.o"], runtime);
  verifyConsumer(first, join(work, "consumer"), runtime);

  const checksumFile = join(second.assets, checksumName);
  const checksums = readFileSync(checksumFile, "utf8");
  writeFileSync(checksumFile, `${checksums[0] === "0" ? "1" : "0"}${checksums.slice(1)}`);
  assert.throws(() => verifyChecksums(second.assets, manifest), /SHA256SUMS mismatch/);
  console.log("Rejected mismatched SHA256SUMS");

  mkdirSync(dirname(outputDir), { recursive: true });
  mkdirSync(outputDir);
  for (const name of names) copyFileSync(join(assets, name), join(outputDir, name));
} finally {
  rmSync(work, { recursive: true, force: true });
}
