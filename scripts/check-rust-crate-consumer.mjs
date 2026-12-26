import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractDelivery, runCargoConsumer } from "./rust-crate-consumer.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const [artifactArg, outputArg, runtime, source, crateHash, manifestHash, ...extra] = process.argv.slice(2);
assert.ok(artifactArg && outputArg && extra.length === 0, "usage: node scripts/check-rust-crate-consumer.mjs ARTIFACT NEW_OUTPUT RUNTIME SOURCE_SHA CRATE_SHA256 INVENTORY_SHA256");
assert.match(runtime || "", /^0\.(25|26)\.\d+$/);
assert.match(source || "", /^[a-f0-9]{40}$/);
assert.match(crateHash || "", /^[a-f0-9]{64}$/);
assert.match(manifestHash || "", /^[a-f0-9]{64}$/);
const artifact = resolve(artifactArg), output = resolve(outputArg);
mkdirSync(dirname(output), { recursive: true }); mkdirSync(output);
const work = mkdtempSync(join(tmpdir(), "tree-sitter-delivered-consumer-"));
const commands = [];
function run(command, args, cwd = repo, env = process.env, allowedFailure = false) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const log = `${String(commands.length).padStart(3, "0")}.log`;
  commands.push({ command, args, cwd, exit: result.status, error: result.error?.message, log });
  writeFileSync(join(output, log), (result.stdout || "") + (result.stderr || ""));
  writeFileSync(join(output, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
  if (!allowedFailure && (result.error || result.status !== 0)) throw Error(`command failed: ${command}; see ${join(output, log)}`);
  return result;
}
const checked = (...args) => run(...args).stdout;
const checkout = checked("git", ["rev-parse", "HEAD"]).trim();
assert.equal(checkout, source, "consumer checkout differs from expected source");
const tree = checked("git", ["rev-parse", `${source}^{tree}`]).trim();
const version = JSON.parse(readFileSync(join(repo, "package.json"))).version;
const delivered = extractDelivery({ artifact, work, expected: { source, tree, version, crate_sha256: crateHash, manifest_sha256: manifestHash }, checked });
writeFileSync(join(output, "verified-artifact.json"), JSON.stringify(delivered.identity, null, 2) + "\n");
const consumer = runCargoConsumer({ crateRoot: delivered.crateRoot, work, output, runtime, checked, run, env: process.env });
writeFileSync(join(output, "result.json"), JSON.stringify({ ...delivered.identity, consumer, work,
  platform: process.platform, arch: process.arch, cargo: checked("cargo", ["--version"]).trim(), rustc: checked("rustc", ["-Vv"]).trim() }, null, 2) + "\n");
console.log(JSON.stringify({ ...delivered.identity, runtime: consumer.resolved_runtime, offline: consumer.offline }));
