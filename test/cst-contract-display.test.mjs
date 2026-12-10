import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeCstText,
  decodeCstText,
  validateCliText,
  parseCLI,
  captureMultiset,
  positionedNodes,
} from "../scripts/check-cst-contract.mjs";

const pairs = [
  ["\n", "\\n"],
  ["\r", "\\r"],
  ["\t", "\\t"],
  ["\0", "\\0"],
  ["\\", "\\\\"],
  ["\v", "\\v"],
  ["\f", "\\f"],
  ["`", "\\`"],
  ['"', '\\"'],
];
for (const [source, display] of [
  ...pairs,
  ["日本😀", "日本😀"],
  ["\u2028\u2029", "\u2028\u2029"],
  ["\x07\x08\x1b[31m\x7f", "\x07\x08\x1b[31m\x7f"],
  ["ERROR MISSING", "ERROR MISSING"],
])
  test(`CST codec ${JSON.stringify(source)}`, () => {
    assert.equal(encodeCstText(source), display);
    assert.equal(decodeCstText(display), source);
    validateCliText(display, source, "cst");
    validateCliText(source, source, "query");
  });
test("all ASCII bytes and mixed escapes round-trip with only the pinned nine mappings", () => {
  const map = new Map(pairs);
  const source =
    Array.from({ length: 128 }, (_, n) => String.fromCharCode(n)).join("") + '\\`"\\\\`"日本😀\r\n';
  const display = Array.from(source, (c) => map.get(c) ?? c).join("");
  assert.equal(encodeCstText(source), display);
  assert.equal(decodeCstText(display), source);
});
for (const bad of [
  "\\",
  "\\q",
  "\\b",
  "\\x01",
  "\\u0000",
  "\\u{0}",
  "`",
  '"',
  "\t",
  "\n",
  "\r",
  "\0",
  "\v",
  "\f",
])
  test(`reject noncanonical CST display ${JSON.stringify(bad)}`, () =>
    assert.throws(() => decodeCstText(bad)));
test("query display is raw, and encoding modes cannot be interchanged", () => {
  const source = '"\\`日本😀\x1b[31m"';
  const display = encodeCstText(source);
  validateCliText(source, source, "query");
  assert.throws(() => validateCliText(display, source, "query"));
  assert.throws(() => validateCliText(source, source, "cst"));
  assert.throws(() => validateCliText(source, source, "unknown"));
});
test("SGR source bytes remain data while unknown colored metadata still fails", () => {
  const source = '"\x1b[31m"\n',
    end = Buffer.byteLength(source) - 1;
  const cst = `0:0 - 1:0    source_file\n0:0 - 0:${end}      string_literal \`${encodeCstText(source.slice(0, -1))}\`\n`;
  assert.equal(parseCLI({ status: 0, stdout: cst }, false, source, "source.bas"), cst);
  const nodes = positionedNodes(cst, source);
  const stdout = `source.bas\n  pattern: 0\n    capture: 0 - text, start: (0, 0), end: (0, ${end}), text: \`${source.slice(0, -1)}\`\n`;
  assert.equal(captureMultiset(stdout, source, nodes, "source.bas")[0].text, source.slice(0, -1));
  assert.throws(() =>
    parseCLI({ status: 0, stdout: "\x1b[31m" + cst }, false, source, "source.bas"),
  );
});
test("MISSING punctuation and its summary carry raw node kinds, not JSON/CST escapes", () => {
  const source = "x\n",
    path = "source.bas";
  const cst = '0:0 - 1:0    •source_file\n0:1 - 0:1      MISSING: "\\"\n';
  const summary = path + '\tParse: 0.25 ms\t8 bytes/ms\t(MISSING "\\" [0, 1] - [0, 1])\n';
  assert.equal(parseCLI({ status: 1, stdout: cst + summary }, true, source, path), cst);
});
