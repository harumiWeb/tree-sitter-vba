import assert from "node:assert/strict";
import { test } from "node:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const root = resolve(import.meta.dirname, "..");
const packed = readFileSync(join(root, "vba/src/parser.c"));
const digest = (value) => createHash("sha256").update(value).digest("hex");
function copy(temp, file) {
  mkdirSync(dirname(join(temp, file)), { recursive: true });
  cpSync(join(root, file), join(temp, file));
}
function run(temp, args) {
  const p = spawnSync(args[0], args.slice(1), { cwd: temp, encoding: "utf8", shell: false, maxBuffer: 8 * 1024 * 1024 });
  assert.ifError(p.error);
  return p;
}
function clean(temp) {
  assert(resolve(temp).startsWith(join(resolve(tmpdir()), "vba-guard-")));
  rmSync(temp, { recursive: true, force: true });
}

test("a failed grammar generation blocks independent artifact entries and successful regeneration recovers", () => {
  const temp = mkdtempSync(join(tmpdir(), "vba-guard-generation-"));
  try {
    for (const file of ["package.json", "tree-sitter.json", "common/define-grammar.js", "vba/grammar.js", "vb6/grammar.js", "scripts/run-tree-sitter.mjs", "scripts/compact-vba-parser.mjs", "scripts/ensure-binding.mjs", "scripts/install.mjs", "scripts/build-wasm.mjs", "scripts/check-go-parser-artifact.mjs"]) copy(temp, file);
    // Physical CLI copy: no junction/symlink to a different workspace is edited.
    cpSync(realpathSync(join(root, "node_modules/tree-sitter-cli")), join(temp, "node_modules/tree-sitter-cli"), { recursive: true });
    for (const file of ["vba/src/parser.c", "bindings/go/parser.c"]) {
      mkdirSync(dirname(join(temp, file)), { recursive: true }); writeFileSync(join(temp, file), packed);
    }
    const generate = [process.execPath, "scripts/run-tree-sitter.mjs", "generate", "--abi", "15", "--output", "vba/src", "vba/grammar.js"];
    const initialCheck = run(temp, [process.execPath, "scripts/compact-vba-parser.mjs", "--check", "vba/src/parser.c"]);
    assert.equal(initialCheck.status, 0, initialCheck.stderr);
    const grammar = readFileSync(join(temp, "vba/grammar.js"));
    writeFileSync(join(temp, "vba/grammar.js"), "module.exports = ;\n");
    const failed = run(temp, generate);
    assert.notEqual(failed.status, 0);
    const invalid = readFileSync(join(temp, "vba/src/parser.c"), "utf8");
    assert.equal(invalid.startsWith("#error "), true, "failed generation must invalidate the prior parser");
    assert.notEqual(digest(invalid), digest(packed));
    const blocked = [];
    for (const [name, args] of [
      ["layout", [process.execPath, "scripts/compact-vba-parser.mjs", "--check", "vba/src/parser.c"]],
      ["native", [process.execPath, "scripts/ensure-binding.mjs"]],
      ["install", [process.execPath, "scripts/install.mjs"]],
      ["wasm", [process.execPath, "scripts/build-wasm.mjs"]],
      ["go-artifact", [process.execPath, "scripts/check-go-parser-artifact.mjs"]],
    ]) {
      const p = run(temp, args);
      assert.notEqual(p.status, 0, name);
      assert.match(p.stderr, /VBA table compaction refused/, name);
      blocked.push({ name, exit: p.status });
    }
    const script = JSON.parse(readFileSync(join(temp, "package.json"))).scripts["build:binding"];
    const nativeBuild = spawnSync(script, { cwd: temp, shell: true, encoding: "utf8" });
    assert.ifError(nativeBuild.error);
    assert.notEqual(nativeBuild.status, 0);
    assert.match(nativeBuild.stderr, /VBA table compaction refused/);
    blocked.push({ name: "build:binding", exit: nativeBuild.status });
    writeFileSync(join(temp, "vba/grammar.js"), grammar);
    const recovered = run(temp, generate);
    assert.equal(recovered.status, 0, recovered.stdout + recovered.stderr);
    assert.equal(digest(readFileSync(join(temp, "vba/src/parser.c"))), digest(packed));
    for (const args of [[process.execPath, "scripts/compact-vba-parser.mjs", "--check", "vba/src/parser.c"], [process.execPath, "scripts/check-go-parser-artifact.mjs"]]) {
      const p = run(temp, args); assert.equal(p.status, 0, p.stderr);
    }
    console.log("GENERATION_FAILURE_PROOF " + JSON.stringify({ syntaxErrorExit: failed.status, blocked, recoveredGenerateExit: recovered.status, recoveredPackedSha256: digest(packed) }));
  } finally { clean(temp); }
});

test("real Git autocrlf checkouts keep the tracked Go parser at exact LF bytes and reject corruption", () => {
  const temp = mkdtempSync(join(tmpdir(), "vba-guard-eol-"));
  try {
    for (const file of [".gitattributes", "scripts/check-go-parser-artifact.mjs", "scripts/compact-vba-parser.mjs"]) copy(temp, file);
    for (const file of ["vba/src/parser.c", "bindings/go/parser.c"]) {
      mkdirSync(dirname(join(temp, file)), { recursive: true }); writeFileSync(join(temp, file), packed);
    }
    writeFileSync(join(temp, "control.txt"), "ordinary\ntext\n");
    writeFileSync(join(temp, "empty-attributes"), "");
    mkdirSync(join(temp, "empty-hooks"));
    const git = (...args) => {
      const p = run(temp, ["git", ...args]); assert.equal(p.status, 0, p.stdout + p.stderr); return p.stdout;
    };
    git("init", "--quiet");
    git("config", "core.autocrlf", "true"); git("config", "core.safecrlf", "false");
    git("config", "core.attributesFile", join(temp, "empty-attributes"));
    git("config", "core.hooksPath", join(temp, "empty-hooks"));
    git("add", "--", ".gitattributes", "bindings/go/parser.c", "control.txt");
    git("-c", "user.name=Parser test", "-c", "user.email=parser-test@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    const proofs = [];
    for (const autocrlf of ["true", "false"]) {
      git("config", "core.autocrlf", autocrlf);
      unlinkSync(join(temp, "bindings/go/parser.c")); unlinkSync(join(temp, "control.txt"));
      git("checkout-index", "--force", "--", "bindings/go/parser.c", "control.txt");
      const eol = git("ls-files", "--eol", "--", "bindings/go/parser.c", "control.txt");
      const go = readFileSync(join(temp, "bindings/go/parser.c"));
      assert.equal(digest(go), digest(packed), "checkout must retain the exact reviewed LF bytes");
      assert.match(eol, /i\/lf\s+w\/lf\s+attr\/text eol=lf\s+bindings\/go\/parser\.c/);
      assert.equal(readFileSync(join(temp, "control.txt"), "utf8"), autocrlf === "true" ? "ordinary\r\ntext\r\n" : "ordinary\ntext\n");
      const guard = run(temp, [process.execPath, "scripts/check-go-parser-artifact.mjs"]);
      assert.equal(guard.status, 0, guard.stderr);
      proofs.push({ autocrlf, gitEol: eol, goSha256: digest(go), guardExit: guard.status });
    }
    for (const corrupt of [packed.toString().replace("VBA table layout v1", "VBA table layout v2"), packed.toString().replaceAll("\n", "\r\n")]) {
      writeFileSync(join(temp, "bindings/go/parser.c"), corrupt);
      const p = run(temp, [process.execPath, "scripts/check-go-parser-artifact.mjs"]);
      assert.notEqual(p.status, 0); assert.match(p.stderr, /VBA table compaction refused/);
    }
    console.log("GO_EOL_PROOF " + JSON.stringify({ checkouts: proofs, nonEolCorruptionRejected: true, manualCrlfRejected: true, rawGeneratorNormalizationAdded: false }));
  } finally { clean(temp); }
});
