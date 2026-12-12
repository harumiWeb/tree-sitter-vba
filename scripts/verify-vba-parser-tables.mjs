import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [raw, packed, output] = process.argv.slice(2).map((p) => resolve(p));
if (!raw || !packed || !output) throw Error("usage: <raw C> <packed C> <evidence directory>");
mkdirSync(output, { recursive: true });
const hash = (v) => createHash("sha256").update(v).digest("hex");
// Independent structural check: everything outside the three storage tables
// and LARGE_STATE_COUNT must stay byte-identical (lex/keyword/actions/aliases).
function nonTable(source) {
  return source
    .replace(/^\/\* VBA table layout v1: 1045 trailing dense states stored sparsely\. \*\/\n/, "")
    .replace(/^#define LARGE_STATE_COUNT \d+$/m, "#define LARGE_STATE_COUNT storage_boundary")
    .replace(/^static const uint16_t ts_parse_table\[LARGE_STATE_COUNT\]\[SYMBOL_COUNT\] = \{[\s\S]*?^\};/m, "DENSE_STORAGE")
    .replace(/^static const uint16_t ts_small_parse_table\[\] = \{[\s\S]*?^\};/m, "SPARSE_STORAGE")
    .replace(/^static const uint32_t ts_small_parse_table_map\[\] = \{[\s\S]*?^\};/m, "MAP_STORAGE");
}
const before = readFileSync(raw, "utf8"), after = readFileSync(packed, "utf8");
if (nonTable(before) !== nonTable(after)) throw Error("non-storage C changed");
function run(args) {
  const p = spawnSync(args[0], args.slice(1), { cwd: root, encoding: "utf8", shell: false });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error(`${args[0]} failed: ${p.stdout}\n${p.stderr}`);
  return p.stdout;
}
const cc = process.env.CC || "gcc", include = resolve(root, "vba/src");
for (const [label, file] of [["raw", raw], ["packed", packed]]) {
  const wrapper = resolve(output, `${label}-factory.c`), object = resolve(output, `${label}.o`);
  writeFileSync(wrapper, `#define tree_sitter_vba ${label}_language\n#include ${JSON.stringify(file.replaceAll("\\", "/"))}\n` +
    `uint32_t ${label}_small_count(void) { return sizeof(ts_small_parse_table) / sizeof(uint16_t); }\n` +
    `uint32_t ${label}_map_count(void) { return sizeof(ts_small_parse_table_map) / sizeof(uint32_t); }\n` +
    `uint32_t ${label}_action_count(void) { return sizeof(ts_parse_actions) / sizeof(TSParseActionEntry); }\n`);
  run([cc, "-std=c11", "-O0", "-I", include, "-c", wrapper, "-o", object]);
}
const exe = resolve(output, process.platform === "win32" ? "verify.exe" : "verify");
run([cc, "-std=c11", "-O0", "-I", include, resolve(root, "scripts/verify-vba-parser-tables.c"), resolve(output, "raw.o"), resolve(output, "packed.o"), "-o", exe]);
const rawLookup = resolve(output, "raw-lookups.u16le"), packedLookup = resolve(output, "packed-lookups.u16le");
const result = JSON.parse(run([exe, rawLookup, packedLookup]));
result.sentinelValidation = {
  performed: false,
  reason: "Runtime sentinel paths are outside generated-table lookups and are not exercised by this verifier.",
};
result.rawSourceSha256 = hash(before); result.packedSourceSha256 = hash(after);
result.nonStorageSourceSha256 = hash(nonTable(before));
result.rawLookupSha256 = hash(readFileSync(rawLookup)); result.packedLookupSha256 = hash(readFileSync(packedLookup));
if (result.rawLookupSha256 !== result.packedLookupSha256) throw Error("lookup buffers differ");
writeFileSync(resolve(output, "comparison.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
