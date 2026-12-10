import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { parseCLI, positionedNodes, captureMultiset } from "../scripts/check-cst-contract.mjs";

const root = resolve(import.meta.dirname, "..");
const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
const scratch = mkdtempSync(join(tmpdir(), "cst-display-"));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
const values = [
  ["review", "`"],
  ["backtick", "`"],
  ["backslash", "\\"],
  ["double quote", '"'],
  ["repeated escapes", '\\`"\\\\`"'],
  ["Unicode and nonBMP", "日本😀"],
  ["Unicode separators", "\u0085\u2028\u2029"],
  ["Unicode zero widths", "\u200b\ufeff"],
  ["combining", "e\u0301"],
  ["ERROR/MISSING words", "ERROR MISSING"],
  ["literal escape spellings", "\\n\\r\\t\\0\\v\\f\\u0041\\q"],
  ["SGR is source data", "\x1b[31m"],
  ...Array.from({ length: 32 }, (_, n) => n)
    .filter((n) => ![0, 10, 13].includes(n))
    .concat(127)
    .map((n) => [`ASCII ${n}`, String.fromCharCode(n)]),
];
for (const dialect of ["vba", "vb6"])
  test(`${dialect}: pinned CLI display matrix in LF/CRLF`, () => {
    const rows = [];
    for (const [name, value] of values)
      for (const eol of ["\n", "\r\n"]) {
        const source = [
          "Sub Probe()",
          `    Debug.Print "(" & "quote ""inside""" & "${value.replaceAll('"', '""')}"`,
          "    value = (8 \\ 2) + 1",
          "End Sub",
          "",
        ].join(eol);
        const path = join(scratch, `${dialect}.bas`),
          query = join(scratch, `${dialect}.scm`);
        writeFileSync(path, source);
        writeFileSync(query, "(string_literal) @text\n");
        const invoke = (args) =>
          spawnSync(process.execPath, [cli, ...args], {
            cwd: join(root, dialect),
            encoding: "utf8",
            shell: false,
            env: {
              ...process.env,
              NO_COLOR: "1",
              CC: "gcc",
              CXX: "g++",
              TREE_SITTER_LIBDIR: join(scratch, dialect),
            },
          });
        const p = invoke(["parse", "--cst", path]);
        assert.ifError(p.error);
        assert.equal(p.status, 0, p.stderr);
        const cst = parseCLI(p, false, source, path),
          nodes = positionedNodes(cst, source);
        const q = invoke(["query", query, path]);
        assert.ifError(q.error);
        assert.equal(q.status, 0, q.stderr);
        const captures = captureMultiset(q.stdout, source, nodes, path);
        assert.equal(captures.length, 3, `${name}/${JSON.stringify(eol)}`);
        assert.equal(
          captures.find((c) => c.text === `"${value.replaceAll('"', '""')}"`)?.type,
          "string_literal",
          name,
        );
        rows.push({
          name,
          eol: eol === "\n" ? "LF" : "CRLF",
          cli_status: p.status,
          captures: captures.length,
        });
      }
    console.log("DISPLAY_RUNTIME_PROOF " + JSON.stringify({ dialect, rows }));
  });
