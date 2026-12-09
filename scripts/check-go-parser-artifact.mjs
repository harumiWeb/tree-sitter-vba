import { readFileSync } from "node:fs";
import { checkPackedVbaParser } from "./compact-vba-parser.mjs";

const generatedParser = readFileSync("vba/src/parser.c", "utf8");
const goParser = readFileSync("bindings/go/parser.c", "utf8");
checkPackedVbaParser(generatedParser);
checkPackedVbaParser(goParser);

if (generatedParser !== goParser) {
  console.error("bindings/go/parser.c is out of sync with vba/src/parser.c.");
  console.error("Run `pnpm generate` and copy vba/src/parser.c to bindings/go/parser.c.");
  process.exit(1);
}
