import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Intentionally one grammar/CLI snapshot, not a general C-table optimizer.
export const RAW_VBA_SHA256 = "160d297a69857b03bc5199ac85ee1086b78e98d85c44d9b8427580c5ac7b3e62";
export const PACKED_VBA_SHA256 = "056d115437c61bae18f171da101d250dfeca878bd256190fd92f414b77270e1a";
export const PINNED_CLI_VERSION = "0.26.9";
const marker = "/* VBA table layout v1: 1036 trailing dense states stored sparsely. */\n";
const digest = (text) => createHash("sha256").update(text).digest("hex");

function fail(message) {
  throw new Error(`VBA table compaction refused: ${message}`);
}

export function assertGeneratorVersion(version) {
  if (version !== PINNED_CLI_VERSION) fail(`unsupported tree-sitter-cli ${version}`);
}

export function compactVbaParser(source) {
  const hash = digest(source);
  if (hash === PACKED_VBA_SHA256) return source;
  if (hash !== RAW_VBA_SHA256) fail("unknown raw parser; review CLI/grammar and revalidate the pinned layout");
  for (const [name, value] of Object.entries({ LANGUAGE_VERSION: 15, STATE_COUNT: 16069, LARGE_STATE_COUNT: 7536, SYMBOL_COUNT: 419, TOKEN_COUNT: 181 })) {
    if (!source.includes(`#define ${name} ${value}\n`)) fail(`unexpected ${name}`);
  }
  const enumText = source.match(/enum ts_symbol_identifiers \{([\s\S]*?)\n\};/);
  if (!enumText) fail("missing symbol enum");
  const symbols = new Map([["ts_builtin_sym_end", 0]]);
  for (const m of enumText[1].matchAll(/^  (\w+) = (\d+),$/gm)) symbols.set(m[1], Number(m[2]));
  if (symbols.size !== 420 || new Set(symbols.values()).size !== 420 || symbols.get("alias_sym_line_number_literal") !== 419) fail("symbol/alias range");

  function table(type, name, dimensions) {
    const head = `static const ${type} ${name}${dimensions} = {\n`;
    const start = source.indexOf(head);
    if (start < 0 || source.indexOf(head, start + 1) >= 0) fail(`table ${name}`);
    const bodyStart = start + head.length;
    const end = source.indexOf("\n};", bodyStart);
    if (end < 0) fail(`end of ${name}`);
    return { start, end: end + 3, head, body: source.slice(bodyStart, end), text: source.slice(start, end + 3) };
  }
  const dense = table("uint16_t", "ts_parse_table", "[LARGE_STATE_COUNT][SYMBOL_COUNT]");
  const sparse = table("uint16_t", "ts_small_parse_table", "[]");
  const map = table("uint32_t", "ts_small_parse_table_map", "[]");
  const rows = [...dense.body.matchAll(/^  \[STATE\((\d+)\)\] = \{\n([\s\S]*?)^  \},/gm)];
  if (rows.length !== 7536 || dense.body.replace(/^  \[STATE\((\d+)\)\] = \{\n([\s\S]*?)^  \},/gm, "").trim()) fail("dense row syntax");
  if (new Set(rows.map((m) => Number(m[1]))).size !== 7536 || rows.some((m) => Number(m[1]) >= 7536)) fail("dense state IDs");
  const newBoundary = 6500;
  let prefix = "", offset = 0;
  const newMap = [];
  for (let state = newBoundary; state < 7536; state++) {
    const row = rows.find((m) => Number(m[1]) === state);
    const entries = [...row[2].matchAll(/^    \[(\w+)\] = ((?:ACTIONS|STATE)\((\d+)\)),\n/gm)];
    if (!entries.length || row[2].replace(/^    \[(\w+)\] = ((?:ACTIONS|STATE)\((\d+)\)),\n/gm, "").trim()) fail("dense entry syntax");
    const seen = new Set();
    for (const e of entries) {
      const id = symbols.get(e[1]), value = Number(e[3]);
      if (id === undefined || id >= 419 || value > 65535 || seen.has(id)) fail("uint16 entry or duplicate symbol");
      if (e[2].startsWith("STATE") && value >= 16069) fail("goto state width/range");
      seen.add(id);
    }
    entries.sort((a, b) => symbols.get(a[1]) - symbols.get(b[1]));
    // Consecutive equal-value runs retain the dense iterator's symbol order.
    const groups = [];
    for (const entry of entries) {
      let group = groups.at(-1);
      if (!group || group.value !== entry[2]) groups.push(group = { value: entry[2], symbols: [] });
      group.symbols.push(entry[1]);
    }
    if (groups.length > 65535 || groups.some((g) => g.symbols.length > 65535)) fail("uint16 group count");
    newMap.push(`  [SMALL_STATE(${state})] = ${offset},`);
    prefix += `  [${offset}] = ${groups.length},\n`;
    offset++;
    for (const group of groups) {
      prefix += `    ${group.value}, ${group.symbols.length},\n`;
      prefix += group.symbols.map((s) => `      ${s},\n`).join("");
      offset += 2 + group.symbols.length;
    }
  }
  const oldMapRows = [...map.body.matchAll(/^  \[SMALL_STATE\((\d+)\)\] = (\d+),$/gm)];
  if (oldMapRows.length !== 16069 - 7536 || map.body.replace(/^  \[SMALL_STATE\((\d+)\)\] = (\d+),$/gm, "").trim()) fail("sparse map syntax");
  for (let n = 0; n < oldMapRows.length; n++) {
    const m = oldMapRows[n];
    if (Number(m[1]) !== 7536 + n || Number(m[2]) + offset > 0xffffffff) fail("sparse map index/uint32 overflow");
    newMap.push(`  [SMALL_STATE(${m[1]})] = ${Number(m[2]) + offset},`);
  }
  let designators = 0;
  const shiftedSparse = sparse.body.replace(/^  \[(\d+)\] = /gm, (_, index) => {
    designators++;
    const shifted = Number(index) + offset;
    if (shifted > 0xffffffff) fail("sparse array offset overflow");
    return `  [${shifted}] = `;
  });
  if (designators !== oldMapRows.length) fail("sparse row count");
  const replacements = [
    [dense, dense.head + rows.filter((m) => Number(m[1]) < newBoundary).map((m) => m[0]).join("\n") + "\n};"],
    [sparse, sparse.head + prefix + shiftedSparse + "\n};"],
    [map, map.head + newMap.join("\n") + "\n};"],
  ].sort((a, b) => b[0].start - a[0].start);
  let packed = source;
  for (const [part, replacement] of replacements) packed = packed.slice(0, part.start) + replacement + packed.slice(part.end);
  packed = marker + packed.replace("#define LARGE_STATE_COUNT 7536\n", "#define LARGE_STATE_COUNT 6500\n");
  if (digest(packed) !== PACKED_VBA_SHA256) fail("unexpected transformed output");
  return packed;
}

export function checkPackedVbaParser(source) {
  if (digest(source) !== PACKED_VBA_SHA256) fail("artifact is not the reviewed packed parser; run pnpm generate");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), check = args[0] === "--check";
  const file = args[check ? 1 : 0];
  if (!file || args.length !== (check ? 2 : 1)) fail("usage: [--check] <vba parser.c>");
  const source = readFileSync(file, "utf8");
  if (check) checkPackedVbaParser(source);
  else {
    const packed = compactVbaParser(source);
    if (packed !== source) writeFileSync(file, packed);
  }
}
