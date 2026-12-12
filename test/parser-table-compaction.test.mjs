import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { compactVbaParser, checkPackedVbaParser, assertGeneratorVersion, RAW_VBA_SHA256, PACKED_VBA_SHA256 } from "../scripts/compact-vba-parser.mjs";

const root = resolve(import.meta.dirname, "..");
const rawPath = join(root, "build/parser-raw/vba.c"), packedPath = join(root, "vba/src/parser.c");
const hash = (v) => createHash("sha256").update(v).digest("hex");

test("only the reviewed generator snapshot is compacted, deterministically and idempotently", () => {
  const raw = readFileSync(rawPath, "utf8"), packed = readFileSync(packedPath, "utf8");
  assert.equal(hash(raw), RAW_VBA_SHA256);
  assert.equal(hash(packed), PACKED_VBA_SHA256);
  assert.equal(compactVbaParser(raw), packed);
  assert.equal(compactVbaParser(raw), compactVbaParser(raw));
  assert.equal(compactVbaParser(packed), packed);
  assert.doesNotThrow(() => checkPackedVbaParser(packed));
  assert.throws(() => checkPackedVbaParser(raw), /not the reviewed packed parser/);
  assert.throws(() => compactVbaParser(raw + "\n"), /unknown raw parser/);
  assert.throws(() => compactVbaParser(raw.replace("LARGE_STATE_COUNT 7527", "LARGE_STATE_COUNT 65536")), /unknown raw parser/);
  assert.throws(() => compactVbaParser(packed.replace("LARGE_STATE_COUNT 6500", "LARGE_STATE_COUNT 6499")), /unknown raw parser/);
  assert.throws(() => compactVbaParser(raw.replaceAll("\n", "\r\n")), /unknown raw parser/);
  assert.doesNotThrow(() => assertGeneratorVersion("0.26.9"));
  assert.throws(() => assertGeneratorVersion("0.26.10"), /unsupported tree-sitter-cli/);
});

test("independent compiled runtime lookups and iterator order agree; storage corruption is detected", () => {
  const temp = mkdtempSync(join(tmpdir(), "vba-table-proof-"));
  try {
    const run = (file, evidence) => spawnSync(process.execPath, [join(root, "scripts/verify-vba-parser-tables.mjs"), rawPath, file, evidence], {
      cwd: root, encoding: "utf8", shell: false, maxBuffer: 4 * 1024 * 1024,
    });
    const evidence = join(temp, "good"), good = run(packedPath, evidence);
    assert.equal(good.status, 0, good.stdout + good.stderr);
    const proof = JSON.parse(readFileSync(join(evidence, "comparison.json")));
    assert.equal(proof.lookupEntries, 6727883);
    assert.equal(proof.lookaheadSequences, 16057);
    assert.equal(proof.rawLargeStates, 7527);
    assert.equal(proof.packedLargeStates, 6500);
    assert.equal("sentinelEntryChecks" in proof, false);
    assert.equal(proof.sentinelValidation.performed, false);
    assert.equal(proof.differences, 0);
    assert.equal(proof.rawLookupSha256, proof.packedLookupSha256);
    const packed = readFileSync(packedPath, "utf8");
    const altered = packed.replace(/(static const uint16_t ts_small_parse_table\[\] = \{\n  \[0\] = \d+,\n    )ACTIONS\((\d+)\)/, (_, prefix, value) => `${prefix}ACTIONS(${Number(value) + 2})`);
    assert.notEqual(altered, packed);
    const mutant = join(temp, "mutant.c"); writeFileSync(mutant, altered);
    const bad = run(mutant, join(temp, "bad"));
    assert.notEqual(bad.status, 0, "independent verifier must reject changed table values");
    assert.match(bad.stderr, /table verification failed|lookup mismatch/);
  } finally {
    assert(temp.startsWith(join(tmpdir(), "vba-table-proof-")));
    rmSync(temp, { recursive: true, force: true });
  }
});
