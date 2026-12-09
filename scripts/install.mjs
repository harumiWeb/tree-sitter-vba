import { existsSync, readFileSync } from "node:fs";
import { checkPackedVbaParser } from "./compact-vba-parser.mjs";
import { spawnSync } from "node:child_process";

if (!existsSync("vba/src/parser.c")) {
  console.log("Skipping native binding build: vba/src/parser.c is generated during development.");
  process.exit(0);
}

checkPackedVbaParser(readFileSync("vba/src/parser.c", "utf8"));

const result = spawnSync("node-gyp-build", {
  stdio: "inherit",
  shell: true,
});

process.exit(result.status ?? 1);
