import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const root = resolve(import.meta.dirname, "..");
const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");

// Named S-expression output avoids the CLI's existing display-text limitation
// on one LibJSON string. Every nonblank row must still be understood; this test
// checks statement ownership, not pretty-display text or capture compatibility.
function namedRows(output) {
  const nodes = [], stack = [];
  let balance = 0;
  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    const m = /^( *)(?:(\w+): )?\((\w+) \[(\d+), (\d+)\] - \[(\d+), (\d+)\](\)*)$/.exec(line);
    assert.ok(m, `Unknown named CST row: ${line}`);
    const [, indent, field, type, sr, sc, er, ec, closes] = m;
    balance += 1 - closes.length;
    assert.ok(balance >= 0);
    while (stack.length && stack.at(-1).depth >= indent.length) stack.pop();
    const node = { type, field: field ?? null, start: [+sr, +sc], end: [+er, +ec], parent: stack.at(-1)?.index ?? null, depth: indent.length };
    nodes.push(node); stack.push({ depth: indent.length, index: nodes.length - 1 });
  }
  assert.equal(balance, 0); assert.equal(nodes[0]?.type, "source_file");
  assert.ok(nodes.every(n => n.type !== "ERROR" && n.type !== "MISSING"));
  return nodes;
}

test("VBA real-world comparison repair preserves complete value/call ownership", () => {
  const work = mkdtempSync(join(tmpdir(), "comparison-realworld-"));
  try {
    const fixtures = [
      { path: "examples/third_party/VBA-FastJSON-master/src/LibJSON.bas", rows: [2349, 2350, 2356, 2357, 2358, 2361, 2362, 2363, 2364], right: "qualified_member_expression" },
      { path: "examples/third_party/wasabi-main/package/Wasabi.bas", rows: [5869], right: "binary_expression" },
    ];
    for (const f of fixtures) {
      const file = join(root, f.path), bytes = readFileSync(file);
      const lines = bytes.toString("utf8").split("\n").map(s => s.replace(/\r$/, ""));
      const r = spawnSync(process.execPath, [cli, "parse", file], {
        cwd: join(root, "vba"), encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, CC: "gcc", CXX: "g++", TREE_SITTER_LIBDIR: work },
      });
      assert.ifError(r.error); assert.equal(r.status, 0, r.stderr);
      const nodes = namedRows(r.stdout);
      for (const row of f.rows) {
        assert.match(lines[row], f.right === "binary_expression" ? /^\s*frame\(7\) = CByte\(code And &HFF\) Xor mask\(1\)$/ : /^\s*Mid\$\(buff, j(?: \+ \d+)?\) = map\(.+\)\.s$/);
        const column = Buffer.byteLength(lines[row].match(/^\s*/)[0]);
        const index = nodes.findIndex(n => n.start[0] === row && n.start[1] === column && n.type === "assignment_statement");
        assert.notEqual(index, -1, `${f.path}:${row + 1}: assignment`);
        assert.deepEqual(nodes[index].end, [row, Buffer.byteLength(lines[row])]);
        const children = nodes.filter(n => n.parent === index);
        assert.deepEqual(children.map(n => [n.type, n.field]), [["call_expression", "left"], [f.right, "right"]]);
        assert.ok(!nodes.some(n => n.start[0] === row && ["expression_statement", "call_statement"].includes(n.type)), `${f.path}:${row + 1}: no split statements`);
      }
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test("parse full legacy WebDriver and Wasabi modules and compare selected-line statement ownership", () => {
 const work=mkdtempSync(join(tmpdir(), "comparison-legacy-"));
 const oracle=JSON.parse(readFileSync(join(root,"test/comparison-boundary/baseline-ownership.json")));
 try { for(const f of oracle.fixtures){
  const file=join(root,f.path),source=readFileSync(file,"utf8"),lines=source.split("\n").map(s=>s.replace(/\r$/, ""));
  const r=spawnSync(process.execPath,[cli,"parse",file],{cwd:join(root,"vba"),encoding:"utf8",maxBuffer:64*1024*1024,env:{...process.env,CC:"gcc",CXX:"g++",TREE_SITTER_LIBDIR:work}});
  assert.ifError(r.error);assert.equal(r.status,0,r.stderr);const nodes=namedRows(r.stdout);
  for(const row of new Set(f.statements.map(s=>s.line-1))){
   const expected=f.statements.filter(s=>s.line-1===row).map(s=>{const col=lines[row].indexOf(s.source);assert.ok(col>=0);return {type:s.type,start:s.start,end:s.end};});
   const actual=nodes.filter(n=>n.start[0]===row&&["assignment_statement","call_statement","expression_statement"].includes(n.type)).map(({type,start,end})=>({type,start,end}));
   assert.deepEqual(actual,expected,f.path+":"+(row+1));
  }
 }}finally{rmSync(work,{recursive:true,force:true});}
});
