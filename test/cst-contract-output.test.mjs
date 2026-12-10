import test from "node:test";
import assert from "node:assert/strict";
import {
  parseCLI,
  positionedNodes,
  captureMultiset,
  byteAt,
} from "../scripts/check-cst-contract.mjs";

const source = "Sub X()\nEnd Sub\n",
  path = "fixture.bas";
const cst = "0:0 - 2:0    source_file\n0:4 - 0:5      identifier `X`\n";
const parsed = (stdout) => parseCLI({ status: 0, stdout, stderr: "" }, false, source, path);
const nodes = positionedNodes(cst, source);
const row = "    capture: 0 - name, start: (0, 4), end: (0, 5), text: `X`\n";
const query = path + "\n  pattern: 0\n" + row;
test("pinned CST and complete query/zero-capture output remain valid", () => {
  assert.equal(parsed(cst), cst);
  assert.equal(captureMultiset(query, source, nodes, path).length, 1);
  assert.deepEqual(captureMultiset(path + "\n", source, nodes, path), []);
});
for (const [name, mutate] of [
  ["unknown row", (s) => s + "unexpected-output-row\n"],
  ["unrecognized position", (s) => s + "0:bad - 0:0 identifier\n"],
  ["truncated leaf", (s) => s.replace("`X`", "`X")],
  ["trailing garbage", (s) => s.replace("`X`", "`X` garbage")],
  ["reversed range", (s) => s.replace("0:4 - 0:5", "0:5 - 0:4")],
  ["out-of-source position", (s) => s.replace("0:4 - 0:5", "0:40 - 0:41")],
  ["truncated root", (s) => s.replace("2:0", "1:0")],
  ["second root", (s) => s + "0:0 - 2:0    source_file\n"],
])
  test(`reject CST ${name}`, () => {
    assert.throws(() => parsed(mutate(cst)));
    assert.throws(() => positionedNodes(mutate(cst), source));
  });
for (const [name, stdout] of [
  ["unknown only", "unexpected-query-output\n"],
  ["unknown appended", query + "unexpected-query-output\n"],
  ["empty stdout", ""],
  ["wrong header", "other.bas\n"],
  ["truncated pattern", path + "\n  pattern: 0\n"],
  ["truncated capture", query.replace("`X`", "`X")],
  ["invalid suffix", query.replace("`X`", "`X` junk")],
  ["capture outside pattern", path + "\n" + row],
  ["reversed range", query.replace("end: (0, 5)", "end: (0, 3)")],
  ["incorrect text", query.replace("`X`", "`Y`")],
  ["out-of-source range", query.replace("end: (0, 5)", "end: (99, 0)")],
])
  test(`reject query ${name}`, () =>
    assert.throws(() => captureMultiset(stdout, source, nodes, path)));
test("invalid UTF-8 numeric coordinates are rejected", () => {
  for (const [row, col] of [
    [-1, 0],
    [0, -1],
    [NaN, 0],
    [0, Infinity],
    [0.5, 0],
  ])
    assert.throws(() => byteAt(source, row, col));
  assert.throws(() => byteAt("日\n", 0, 1));
});
test("recovery words inside valid leaf text are ordinary source, not recovery", () => {
  const source = "' ERROR MISSING\n";
  const tree = "0:0 - 1:0    source_file\n0:0 - 0:15      comment `' ERROR MISSING`\n";
  assert.equal(parseCLI({ status: 0, stdout: tree }, false, source, path), tree);
});
test("recovery status and complete summary must agree", () => {
  const tree = '0:0 - 2:0    •source_file\n0:5 - 0:5      MISSING: ")"\n';
  const summary = path + '\tParse: 0.25 ms\t10 bytes/ms\t(MISSING ")" [0, 5] - [0, 5])\n';
  assert.equal(parseCLI({ status: 1, stdout: tree + summary }, true, source, path), tree);
  for (const [status, stdout] of [
    [1, tree],
    [0, tree + summary],
    [1, tree + summary.trimEnd().slice(0, -1)],
    [1, tree + summary.replace("[0, 5]", "[0, 4]")],
  ])
    assert.throws(() => parseCLI({ status, stdout }, true, source, path));
});
