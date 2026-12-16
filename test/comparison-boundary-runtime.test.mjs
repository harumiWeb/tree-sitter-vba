import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { parseCLI, positionedNodes, cstRows } from "../scripts/check-cst-contract.mjs";
import { groupedMatches, groupMultiset } from "./query-pack/adapter.mjs";

const root = resolve(import.meta.dirname, "..");
const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
const cases = JSON.parse(readFileSync(join(root, "test/comparison-boundary/cases.json")));

// Authored family controls: a comparison inside a group does not by itself
// convert an outer pure binary to the marked family. Keep the asymmetric
// legacy condition/value parenthesis choices visible in the expected trees.
const comparison = (left, right) => ["comparison_expression", ["identifier", left], "=", ["identifier", right]];
const boolean = text => ["boolean_literal", text];
cases.push(
  { id: "eqv-group-family", text: "(leftValue = firstValue Eqv leftValue = secondValue) Or enabled", tree:
    ["condition_binary_expression", ["parenthesized_condition_expression", ["condition_binary_expression", comparison("leftValue", "firstValue"), "Eqv", comparison("leftValue", "secondValue")]], "Or", ["identifier", "enabled"]] },
  { id: "right-group-family", text: "True Or (1 = 2)", tree:
    ["binary_expression", boolean("True"), "Or", ["parenthesized_expression", ["comparison_expression", ["number_literal", "1"], "=", ["number_literal", "2"]]]] },
  { id: "pure-group-chain-family", text: "(True Or False) And True And False", tree:
    ["condition_binary_expression", ["parenthesized_condition_expression", ["binary_expression", boolean("True"), "Or", boolean("False")]], "And", ["binary_expression", boolean("True"), "And", boolean("False")]] },
);

// Independent precedence-climbing oracle. It consumes only authored source
// tokens, never the candidate CST or grammar metadata. This checks operator
// order, same-rank left associativity, and which pure prefix stays unmarked.
function logicalExpectation(text) {
  const tokens = text.match(/Not|True|False|1 = 2|And|Or|Xor|Eqv|Imp/g);
  const ranks = { And: 5, Or: 4, Xor: 3, Eqv: 2, Imp: 1 };
  let cursor = 0;
  const atom = () => {
    const token = tokens[cursor++];
    if (token === "Not") {
      const child = atom();
      return { marked: child.marked, tree: ["unary_expression", "Not", child.tree] };
    }
    return token === "1 = 2"
      ? { marked: true, tree: ["comparison_expression", ["number_literal", "1"], "=", ["number_literal", "2"]] }
      : { marked: false, tree: boolean(token) };
  };
  const expression = min => {
    let left = atom();
    while (cursor < tokens.length && ranks[tokens[cursor]] >= min) {
      const operator = tokens[cursor++], right = expression(ranks[operator] + 1);
      const marked = left.marked || right.marked;
      left = { marked, tree: [marked ? "condition_binary_expression" : "binary_expression", left.tree, operator, right.tree] };
    }
    return left;
  };
  const result = expression(0);
  assert.equal(cursor, tokens.length);
  return result.tree;
}

for (const count of [2, 4, 8, 16, 32]) for (const operator of ["And", "Or", "Xor", "Eqv", "Imp"]) {
  const text = Array.from({ length: count }, (_, i) => i % 2 ? "False" : "True").join(` ${operator} `) + ` ${operator} 1 = 2`;
  cases.push({ id: `pure-prefix-${operator}-${count}`, text, tree: logicalExpectation(text) });
}
for (const left of ["And", "Or", "Xor", "Eqv", "Imp"]) for (const right of ["And", "Or", "Xor", "Eqv", "Imp"]) {
  for (const text of [`True ${left} 1 = 2 ${right} False`, `Not 1 = 2 ${left} True ${right} Not 1 = 2`]) {
    cases.push({ id: `mixed-${cases.length}`, text, tree: logicalExpectation(text) });
  }
}
const contexts = {
  inline: e => `If ${e} Then x = 1 Else x = 2\n`,
  multiline: e => `If ${e} Then\nx = 1\nEnd If\n`,
  elseif: e => `If False Then\nx = 0\nElseIf ${e} Then\nx = 1\nEnd If\n`,
  case: e => `Select Case True\nCase ${e}\nx = 1\nEnd Select\n`,
  list: e => `Select Case True\nCase 0, ${e}, 9\nx = 1\nEnd Select\n`,
  inlineGroup: e => `If (${e}) Then x = 1 Else x = 2\n`,
  leadingIsGroup: e => `Select Case True\nCase Is > (${e})\nx = 1\nEnd Select\n`,
  rangeGroup: e => `Select Case True\nCase (${e}) To (9)\nx = 1\nEnd Select\n`,
  while: e => `While ${e}\nx = 1\nWend\n`,
  doWhile: e => `Do While ${e}\nx = 1\nLoop\n`,
  doUntil: e => `Do Until ${e}\nx = 1\nLoop\n`,
  loopWhile: e => `Do\nx = 1\nLoop While ${e}\n`,
  loopUntil: e => `Do\nx = 1\nLoop Until ${e}\n`,
  directiveIf: e => `#If ${e} Then\nx = 1\n#End If\n`,
  directiveElseIf: e => `#If False Then\nx = 0\n#ElseIf ${e} Then\nx = 1\n#End If\n`,
};

// Source-authored RHS prefix cases. Comparison precedence does not prohibit
// a prefix operator where the comparison's right operand starts (MS-VBAL 5.6.9).
const rhsNotCases = [
  { id: "rhs-not-comparison", text: "a = Not b = c And d", tree: ["condition_binary_expression", ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "Not", comparison("b", "c")]], "And", ["identifier", "d"]] },
  { id: "rhs-not-sum", text: "a = Not b + c", tree: ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "Not", ["binary_expression", ["identifier", "b"], "+", ["identifier", "c"]]]] },
  { id: "signed-control", text: "a = -b And c", tree: ["condition_binary_expression", ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "-", ["identifier", "b"]]], "And", ["identifier", "c"]] },
  { id: "rhs-not", text: "a = Not b", tree: ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "Not", ["identifier", "b"]]] },
  { id: "rhs-not-ne", text: "a <> Not b", tree: ["comparison_expression", ["identifier", "a"], "<>", ["unary_expression", "Not", ["identifier", "b"]]] },
  { id: "both-not", text: "Not a = Not b", tree: ["unary_expression", "Not", ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "Not", ["identifier", "b"]]]] },
  { id: "rhs-not-chain", text: "a = Not Not b", tree: ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "Not", ["unary_expression", "Not", ["identifier", "b"]]]] },
  { id: "rhs-not-and", text: "a = Not b And c", tree: ["condition_binary_expression", ["comparison_expression", ["identifier", "a"], "=", ["unary_expression", "Not", ["identifier", "b"]]], "And", ["identifier", "c"]] },
  { id: "lhs-not-or", text: "Not a = b Or c = d", tree: ["condition_binary_expression", ["unary_expression", "Not", comparison("a", "b")], "Or", comparison("c", "d")] },
  { id: "rhs-group-not", text: "a = (Not b)", tree: ["comparison_expression", ["identifier", "a"], "=", ["parenthesized_expression", ["unary_expression", "Not", ["identifier", "b"]]]] },
];

function parse(dialect, source, work, name) {
  const file = join(work, name + ".bas");
  writeFileSync(file, source);
  const r = spawnSync(process.execPath, [cli, "parse", "--cst", file], {
    cwd: join(root, dialect), encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CC: "gcc", CXX: "g++", NO_COLOR: "1", TREE_SITTER_LIBDIR: join(work, dialect) },
  });
  assert.ifError(r.error);
  const parsed = parseCLI(r, r.status === 1, source, file);
  return { status: r.status, nodes: positionedNodes(parsed, source), rows: cstRows(parsed, source) };
}

// The authored descriptors consume the source independently of the parser.
// Every named expression node, field and UTF-8 interval must match exactly.
function expectedTree(source, offset, descriptor, field = null) {
  let cursor = offset;
  const blank = () => { while (/\s/.test(source[cursor] ?? "") && cursor < source.length) cursor++; };
  const take = text => { blank(); assert.equal(source.slice(cursor, cursor + text.length), text); cursor += text.length; };
  const build = (d, nodeField) => {
    blank(); const start = cursor, children = [];
    if (d[0].startsWith("parenthesized_")) {
      take("("); children.push(build(d[1], null)); take(")");
    }
    else if (d[0] === "type_of_expression") {
      take("TypeOf"); children.push(build(["identifier", "obj"], "value")); take("Is");
      children.push(build(["type_expression", "Widget"], "type"));
    }
    else if (d.length === 2) {
      take(d[1]);
      if (d[0] === "type_expression") children.push({ type: "identifier", field: null, start: Buffer.byteLength(source.slice(0, start)), end: Buffer.byteLength(source.slice(0, cursor)), children: [] });
    }
    else if (d[0] === "unary_expression") { take(d[1]); children.push(build(d[2], null)); }
    else {
      children.push(build(d[1], d[0] === "comparison_expression" ? "left" : null));
      blank(); const opStart = cursor; take(d[2]);
      if (d[0] === "comparison_expression") children.push({ type: "comparison_operator", field: "operator", start: Buffer.byteLength(source.slice(0, opStart)), end: Buffer.byteLength(source.slice(0, cursor)), children: [] });
      children.push(build(d[3], d[0] === "comparison_expression" ? "right" : null));
    }
    return { type: d[0], field: nodeField, start: Buffer.byteLength(source.slice(0, start)), end: Buffer.byteLength(source.slice(0, cursor)), children };
  };
  return build(descriptor, field);
}

const subtree = (nodes, i) => {
  const { type, field, start, end } = nodes[i];
  return { type, field, start, end, children: nodes.flatMap((n, j) => n.parent === i ? [subtree(nodes, j)] : []) };
};

for (const dialect of ["vba", "vb6"]) test(`${dialect}: source-first comparison boundary, ownership and positioned conditions`, () => {
  const work = mkdtempSync(join(tmpdir(), "comparison-boundary-"));
  try {
    for (const newline of ["\n", "\r\n"]) {
      let source = "' 日本語 😀: byte columns differ from UTF-16\n";
      const checks = [];
      for (const [i, c] of cases.entries()) for (const [context, wrap] of Object.entries(contexts)) {
        if (i >= 9 && !["inline", "case"].includes(context)) continue;
        const prefix = `Sub Probe${checks.length}()\n`;
        const body = wrap(c.text);
        checks.push({ c, context, offset: source.length + prefix.length + body.indexOf(c.text) });
        source += prefix + body + "End Sub\n";
      }
      source = source.replaceAll("\n", newline);
      const r = parse(dialect, source, work, newline.length === 1 ? "lf" : "crlf");
      assert.equal(r.status, 0);
      assert.deepEqual(r.rows.filter(n => n.type === "ERROR" || n.missing), []);
      for (const check of checks) {
        const lfPrefix = source.replaceAll("\r\n", "\n").slice(0, check.offset);
        const offset = newline.length === 1 ? check.offset : check.offset + (lfPrefix.match(/\n/g) ?? []).length;
        const field = ["case", "list", "inlineGroup", "leadingIsGroup", "rangeGroup"].includes(check.context) ? null : "condition";
        const expected = expectedTree(source, offset, check.c.tree, field);
        const index = r.nodes.findIndex(n => n.start === expected.start && n.end === expected.end && n.type === expected.type);
        assert.notEqual(index, -1, `${check.c.id}/${check.context}: complete expression node`);
        assert.deepEqual(subtree(r.nodes, index), expected, `${check.c.id}/${check.context}`);
        if (check.context === "inline") {
          const owner = r.nodes[index].parent;
          const branches = r.nodes.filter(n => n.parent === owner && ["consequence", "alternative"].includes(n.field));
          assert.deepEqual(branches.map(n => [n.type, n.field]), [["assignment_statement", "consequence"], ["assignment_statement", "alternative"]]);
          assert.deepEqual(branches.map(n => Buffer.from(source).subarray(n.start, n.end).toString()), ["x = 1", "x = 2"]);
        }
      }
      // Japanese identifiers plus a non-BMP comment on the same line exercise byte columns.
      const unicode = "Sub Probe()\nIf True Or 変数 = 2 Then x = 1 Else x = 2 ' 😀\nEnd Sub\n".replaceAll("\n", newline);
      const u = parse(dialect, unicode, work, "unicode");
      assert.equal(u.status, 0);
      const expected = expectedTree(unicode, unicode.indexOf("True"), ["condition_binary_expression", ["boolean_literal", "True"], "Or", ["comparison_expression", ["identifier", "変数"], "=", ["number_literal", "2"]]], "condition");
      const index = u.nodes.findIndex(n => n.start === expected.start && n.end === expected.end && n.type === expected.type);
      assert.notEqual(index, -1);
      assert.deepEqual(subtree(u.nodes, index), expected);
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

for (const dialect of ["vba", "vb6"]) test(`${dialect}: explicit barriers, Case boundaries and recovery retain later ownership`, () => {
  const work = mkdtempSync(join(tmpdir(), "comparison-controls-"));
  try {
    const one = ["comparison_expression", ["number_literal", "1"], "=", ["number_literal", "2"]];
    const inner = ["condition_binary_expression", ["boolean_literal", "True"], "Or", one];
    const source = "Sub Probe()\nIf (True Or 1 = 2) Then x = 1 Else x = 2\nSelect Case True\nCase (True Or 1 = 2) To (9), Is > (True Or 1 = 2), obj Is Nothing, 5\nx = 1\nCase Else\nx = 2\nEnd Select\nEnd Sub\n";
    const r = parse(dialect, source, work, "barriers");
    assert.equal(r.status, 0);
    assert.deepEqual(r.rows.filter(n => n.type === "ERROR" || n.missing), []);
    const expect = (offset, descriptor, field) => {
      const e = expectedTree(source, offset, descriptor, field);
      const i = r.nodes.findIndex(n => n.type === e.type && n.start === e.start && n.end === e.end);
      assert.notEqual(i, -1); assert.deepEqual(subtree(r.nodes, i), e);
    };
    expect(source.indexOf("(True"), ["parenthesized_condition_expression", inner], "condition");
    for (const anchor of ["Case (", "Is > ("]) expect(source.indexOf("(True", source.indexOf(anchor)), ["parenthesized_expression", inner], null);
    const clauses = r.nodes.filter(n => n.type === "case_clause");
    assert.equal(clauses.length, 2);
    const bodies = r.nodes.filter(n => clauses.some(c => r.nodes[n.parent] === c) && n.field === "body");
    assert.equal(bodies.length, 2);
    assert.ok(Buffer.from(source).subarray(bodies[0].start, bodies[0].end).toString().startsWith("x = 1"));
    assert.ok(Buffer.from(source).subarray(bodies[1].start, bodies[1].end).toString().startsWith("x = 2"));
    // These existing unsupported bare Case operands must not become accepted.
    for (const line of ["Case True Or 1 = 2 To 9", "Case Is > True Or 1 = 2", "If True Or @ 1 = 2 Then x = 1", "If a = Not @ b Then x = 1"]) {
      const bad = line.startsWith("Case") ? `Sub Probe()\nSelect Case True\n${line}\nx = 1\nEnd Select\nEnd Sub\nSub Later()\nCall AfterTarget(7)\nEnd Sub\n` : `Sub Probe()\n${line}\nEnd Sub\nSub Later()\nCall AfterTarget(7)\nEnd Sub\n`;
      const b = parse(dialect, bad, work, "recovery");
      assert.equal(b.status, 1, line);
      assert.ok(b.rows.some(n => n.type === "ERROR" || n.missing), line);
      const after = b.nodes.find(n => n.type === "identifier" && n.field === "callee" && Buffer.from(bad).subarray(n.start, n.end).toString() === "AfterTarget");
      assert.ok(after, line);
      const owner = b.nodes[b.nodes[after.parent].parent];
      assert.equal(owner.type, "block");
      assert.equal(b.nodes[owner.parent].type, "sub_declaration");
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

for (const dialect of ["vba", "vb6"]) test(`${dialect}: source-authored RHS Not across condition consumers`, () => {
  const work = mkdtempSync(join(tmpdir(), "rhs-not-conditions-"));
  try {
    // Keep CLI position validation bounded by parsing one short matrix at a time.
    for (const newline of ["\n", "\r\n"]) for (const c of rhsNotCases) {
      let source = "' 日本語 😀\n";
      const checks = [];
      for (const [context, wrap] of Object.entries(contexts)) {
        const prefix = `Sub Probe${checks.length}()\n`, body = wrap(c.text);
        checks.push({ c, context, offset: source.length + prefix.length + body.indexOf(c.text) });
        source += prefix + body + "End Sub\n";
      }
      const lf = source;
      source = source.replaceAll("\n", newline);
      const r = parse(dialect, source, work, "conditions");
      assert.equal(r.status, 0);
      assert.deepEqual(r.rows.filter(n => n.type === "ERROR" || n.missing), []);
      assertCalls(dialect, work, "conditions", source, r.nodes, []);
      for (const check of checks) {
        const offset = check.offset + (newline.length - 1) * (lf.slice(0, check.offset).match(/\n/g) ?? []).length;
        const field = ["case", "list", "inlineGroup", "leadingIsGroup", "rangeGroup"].includes(check.context) ? null : "condition";
        const expected = expectedTree(source, offset, check.c.tree, field);
        const i = r.nodes.findIndex(n => n.type === expected.type && n.start === expected.start && n.end === expected.end);
        assert.notEqual(i, -1, `${check.c.id}/${check.context}`);
        assert.deepEqual(subtree(r.nodes, i), expected, `${check.c.id}/${check.context}`);
        const prefix = source.slice(0, offset).split("\n");
        const row = prefix.length - 1, col = Buffer.byteLength(prefix.at(-1));
        const inside = r.rows.filter(n => n.start >= expected.start && n.end <= expected.end);
        assert.deepEqual(inside[0].position, [row, col, row, col + Buffer.byteLength(c.text)]);
        const operators = [...c.text.matchAll(/<>|[=+()\-]/g)].map(m => [row, col + m.index, row, col + m.index + m[0].length]);
        assert.deepEqual(inside.filter(n => !n.named).map(n => n.position), operators);
      }
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

// Source-authored zero-based rows and UTF-8 byte columns. Keep CR bytes when
// converting positions to offsets, independently of the CLI capture decoder.
function expectedCall(source, row, column, type, site, callee = site) {
  const lines = source.split("\n");
  const start = lines.slice(0, row).reduce((n, line) => n + Buffer.byteLength(line) + 1, column);
  const width = Buffer.byteLength(site);
  assert.equal(Buffer.from(lines[row]).subarray(column, column + width).toString(), site);
  const index = site.indexOf(callee);
  assert.notEqual(index, -1);
  const calleeStart = start + Buffer.byteLength(site.slice(0, index));
  const root = { type, start, end: start + width };
  return { root, captures: [
    { name: "call.site", ...root, text: site },
    { name: "call.callee", type: "identifier", start: calleeStart, end: calleeStart + Buffer.byteLength(callee), text: callee },
  ] };
}

function assertCalls(dialect, work, name, source, nodes, expected) {
  const file = join(work, name + ".bas"), path = join(root, "queries/calls.scm");
  // Avoid discovery warnings on fresh machines without suppressing query errors.
  const config = join(work, "config.json");
  writeFileSync(config, JSON.stringify({ "parser-directories": [work] }));
  const query = spawnSync(process.execPath, [cli, "query", "--config-path", config, path, file], {
    cwd: join(root, dialect), encoding: "utf8", env: { ...process.env, CC: "gcc", CXX: "g++", NO_COLOR: "1", TREE_SITTER_LIBDIR: join(work, dialect) },
  });
  const actual = groupedMatches(query, source, nodes, file, readFileSync(path, "utf8"));
  assert.deepEqual(groupMultiset(actual), groupMultiset(expected), `${dialect}/${name}`);
}

for (const dialect of ["vba", "vb6"]) test(`${dialect}: RHS Not loop has one whole condition and no false Query callee`, () => {
  const work = mkdtempSync(join(tmpdir(), "rhs-not-ownership-"));
  try {
    for (const newline of ["\n", "\r\n"]) {
      const source = "Sub Run()\nDo\n  DoIt\nLoop While Found = Not Negate\nCall AfterTarget(7)\nEnd Sub\n".replaceAll("\n", newline);
      const r = parse(dialect, source, work, "loop");
      assert.equal(r.status, 0);
      assert.deepEqual(r.rows.filter(n => n.type === "ERROR" || n.missing), []);
      const expected = expectedTree(source, source.indexOf("Found"), ["comparison_expression", ["identifier", "Found"], "=", ["unary_expression", "Not", ["identifier", "Negate"]]], "condition");
      const i = r.nodes.findIndex(n => n.type === expected.type && n.start === expected.start && n.end === expected.end);
      assert.notEqual(i, -1, "condition owns the entire Not operand");
      assert.deepEqual(subtree(r.nodes, i), expected);
      assert.equal(r.nodes[r.nodes[i].parent].type, "do_condition");
      assert.equal(r.nodes[r.nodes[r.nodes[i].parent].parent].type, "do_statement");
      const bytes = Buffer.from(source);
      const text = n => bytes.subarray(n.start, n.end).toString();
      const callees = r.nodes.filter(n => n.field === "callee");
      assert.deepEqual(callees.map(text), ["DoIt", "AfterTarget"]);
      for (const n of callees) {
        let owner = n;
        while (owner && owner.type !== "sub_declaration") owner = r.nodes[owner.parent];
        assert.ok(owner && text(owner).startsWith("Sub Run()"));
      }
      // Positioned rows include anonymous tokens; unary Not stays hidden in
      // this grammar, so assert its original source gap instead of inventing a node.
      const rhs = r.nodes.find(n => n.field === "right" && n.type === "unary_expression" && text(n) === "Not Negate");
      assert.equal(bytes.subarray(rhs.start, r.nodes.find(n => n.parent === r.nodes.indexOf(rhs)).start).toString(), "Not ");
      assertCalls(dialect, work, "loop", source, r.nodes, [
        expectedCall(source, 2, 2, "call_statement", "DoIt"),
        expectedCall(source, 4, 0, "call_statement", "Call AfterTarget(7)", "AfterTarget"),
      ]);

      const lines = ["Sub Run()", "If a = Not Foo(x) Then DoIt", "If a = Not obj.p Then DoIt",
        "result = a = Not b", "Call Sink(a = Not b)", "Call Sink(ary(i))", "End Sub", ""];
      const controls = lines.join(newline);
      const parsed = parse(dialect, controls, work, "controls");
      assert.equal(parsed.status, 0);
      assert.deepEqual(parsed.rows.filter(n => n.missing || n.type === "ERROR"), []);
      // Columns are UTF-8 byte offsets. All control lines here are ASCII.
      const at = (line, col, token, type, field, parent) => {
        const start = Buffer.byteLength(lines.slice(0, line).join(newline) + newline) + col;
        assert.equal(lines[line].slice(col, col + token.length), token);
        const row = parsed.rows.find(n => n.start === start && n.end === start + token.length && n.type === type);
        assert.ok(row, token);
        assert.deepEqual(row.position, [line, col, line, col + token.length]);
        assert.equal(row.field, field);
        if (type) {
          const node = parsed.nodes.find(n => n.start === start && n.type === type);
          assert.equal(parsed.nodes[node.parent].type, parent);
        }
      };
      for (const [line, operand] of [[1, "Foo(x)"], [2, "obj.p"]]) {
        at(line, 3, "a = Not " + operand, "comparison_expression", "condition", "single_line_if_statement");
        at(line, 5, "=", null, null);
        at(line, 7, "Not " + operand, "unary_expression", "right", "comparison_expression");
      }
      at(1, 11, "Foo(x)", "call_expression", null, "unary_expression");
      at(1, 11, "Foo", "identifier", "function", "call_expression");
      at(1, 14, "(", null, null);
      at(1, 16, ")", null, null);
      at(2, 11, "obj.p", "qualified_member_expression", null, "unary_expression");
      at(2, 11, "obj", "identifier", "receiver", "qualified_member_expression");
      // VB6 consumes the member separator through its hidden scanner token.
      if (dialect === "vba") at(2, 14, ".", null, null);
      else assert.ok(!parsed.rows.some(n => n.position[0] === 2 && n.position[1] === 14));
      at(2, 15, "p", "identifier", "member", "qualified_member_expression");
      at(3, 9, "a = Not b", "comparison_expression", "right", "assignment_statement");
      at(4, 10, "a = Not b", "comparison_expression", null, "argument_list");
      at(5, 10, "ary(i)", "call_expression", null, "argument_list");
      assertCalls(dialect, work, "controls", controls, parsed.nodes, [
        expectedCall(controls, 1, 11, "call_expression", "Foo(x)", "Foo"),
        expectedCall(controls, 1, 23, "call_statement", "DoIt"),
        expectedCall(controls, 2, 22, "call_statement", "DoIt"),
        expectedCall(controls, 4, 0, "call_statement", "Call Sink(a = Not b)", "Sink"),
        expectedCall(controls, 5, 0, "call_statement", "Call Sink(ary(i))", "Sink"),
        expectedCall(controls, 5, 10, "call_expression", "ary(i)", "ary"),
      ]);
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});
