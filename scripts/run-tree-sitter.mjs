import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { assertGeneratorVersion, compactVbaParser } from "./compact-vba-parser.mjs";

// Usage: node scripts/run-tree-sitter.mjs [--cwd <dir>] <tree-sitter args...>
//
// The repository holds two grammars (vba/, vb6/) under one tree-sitter.json.
// `tree-sitter test` and `tree-sitter parse` pick the grammar from the working
// directory, so `--cwd vb6` selects the VB6 parser; the default is the repo root
// (fine for `generate`, wrong for `test`, which needs a dialect directory).

const require = createRequire(import.meta.url);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

let cwd = repoRoot;
if (args[0] === "--cwd") {
  cwd = join(repoRoot, args[1]);
  args.splice(0, 2);
}

if (args.length === 0) {
  console.error("Usage: node scripts/run-tree-sitter.mjs [--cwd <dir>] <tree-sitter args...>");
  process.exit(1);
}

let generatedDialect;
let generatesVba = false;
const parserPath = join(repoRoot, "vba/src/parser.c");
function invalidateVbaParser() {
  mkdirSync(dirname(parserPath), { recursive: true });
  writeFileSync(parserPath, "#error VBA parser generation did not complete; rerun pnpm generate:vba\n");
}
if (args[0] === "generate") {
  generatesVba = resolve(cwd, args.at(-1)) === join(repoRoot, "vba/grammar.js");
  // Invalidate before loading/starting the CLI as well as on its failure. A
  // failed grammar load must never leave the previous pinned parser usable.
  if (generatesVba) invalidateVbaParser();
  assertGeneratorVersion(require("tree-sitter-cli/package.json").version);
  generatedDialect = ["vba", "vb6"].find((dialect) =>
    cwd === repoRoot && JSON.stringify(args) === JSON.stringify([
      "generate", "--abi", "15", "--output", `${dialect}/src`, `${dialect}/grammar.js`,
    ]),
  );
  if (!generatedDialect) throw new Error("Unsupported generation arguments; use pnpm generate, generate:vba or generate:vb6.");
}
const cli = require.resolve("tree-sitter-cli/cli.js");
const result = spawnSync(process.execPath, [cli, ...args], {
  cwd,
  stdio: "inherit",
  shell: false,
  env: {
    ...process.env,
    CC: "gcc",
    CXX: "g++",
  },
});

if (generatesVba && (result.error || result.status !== 0)) invalidateVbaParser();

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

if (result.status === 0 && generatedDialect === "vba") {
  try {
    const raw = readFileSync(parserPath, "utf8");
    mkdirSync(join(repoRoot, "build/parser-raw"), { recursive: true });
    writeFileSync(join(repoRoot, "build/parser-raw/vba.c"), raw);
    writeFileSync(parserPath, compactVbaParser(raw));
  } catch (error) {
    // A rejected generator output must not remain usable as an unverified
    // native/Go/Wasm artifact. Preserve it only under the ignored raw path.
    invalidateVbaParser();
    throw error;
  }
}

process.exit(result.status ?? 1);
