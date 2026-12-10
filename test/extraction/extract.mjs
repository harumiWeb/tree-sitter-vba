// Limited test-only CST traversal; no oracle import, no source name inference.
import { byteAt, positionedNodes } from "../../scripts/check-cst-contract.mjs";
const roleTypes = {
  sub_declaration: "sub",
  function_declaration: "function",
  property_get_declaration: "property_get",
  property_let_declaration: "property_let",
  property_set_declaration: "property_set",
  event_declaration: "event",
  conditional_sub_declaration: "sub",
  conditional_function_declaration: "function",
};
export function extract(cst, source, captures, fixture, dialect) {
  const nodes = positionedNodes(cst, source),
    bytes = Buffer.from(source),
    text = (n) => bytes.subarray(n.start, n.end).toString("utf8");
  const children = (i) => nodes.map((n, index) => ({ ...n, index })).filter((n) => n.parent === i);
  const ancestors = (i) => {
    const out = [];
    for (let at = i; at !== null; at = nodes[at].parent) out.push(at);
    return out;
  };
  const declarations = nodes.map((n, index) => ({ ...n, index })).filter((n) => roleTypes[n.type]);
  const names = (d) => children(d.index).filter((n) => n.field === "name");
  const scope = (d) =>
    `${roleTypes[d.type]}@${names(d)
      .map((n) => n.start)
      .join(",")}`;
  function context(index, position = nodes[index].start, definition = false) {
    const chain = ancestors(index);
    const d = declarations.find((d) => chain.includes(d.index));
    if (!d) return { scope: "module", branch: [] };
    const branch = [];
    if (d.type.startsWith("conditional_")) {
      const ns = names(d);
      const body = chain.map((i) => nodes[i]).find((n) => n.type === "conditional_branch_body");
      const shared = !definition && !body;
      const at = ns.findLastIndex((n) => n.start <= position);
      // Current authored subset: #If / #Else headers, no expression evaluation.
      // Additional ElseIf inputs need an explicit test/model extension.
      if (children(d.index).filter((n) => n.field === "condition").length !== 1 || ns.length !== 2)
        throw new Error("Unsupported conditional header shape in test-only extractor");
      branch.push(`${shared ? "shared" : at === 0 ? "if" : "else"}@${d.start}`);
    }
    return { scope: definition ? "module" : scope(d), branch };
  }
  const recovery = nodes
    .map((n, index) => ({ ...n, index }))
    .filter((n) => n.type === "ERROR")
    .map((n) => ({ kind: "ERROR", start: n.start, end: n.end, parent: n.parent }));
  // parseCLI already validates every row. Read only missing-node ownership here;
  // all display decoding and position validation stay in the PR79 adapter.
  const stack = [];
  let cursor = 0;
  for (const line of cst.split("\n")) {
    const row = /^\d+:\d+ +- +\d+:\d+( +)(.*)$/.exec(line);
    if (!row) continue;
    const depth = line.length - row[2].length;
    const m = /^(\d+):(\d+) +- +(\d+):(\d+)( +)MISSING: /.exec(line);
    if (!m) {
      const type = /^(?:\w+: )?•?(\w+)(?: |$)/.exec(row[2])?.[1];
      if (type && nodes[cursor]?.type === type && nodes[cursor].depth === depth) {
        while (stack.length && nodes[stack.at(-1)].depth >= depth) stack.pop();
        stack.push(cursor++);
      }
      continue;
    }
    const start = byteAt(source, +m[1], +m[2]);
    const parent = stack.findLast((i) => nodes[i].depth < depth);
    if (parent === undefined) throw new Error("Missing recovery parent");
    recovery.push({ kind: "MISSING", start, end: byteAt(source, +m[3], +m[4]), parent });
  }
  if (cursor !== nodes.length) throw new Error("Recovery traversal did not consume named nodes");
  function recoveryInfo(index) {
    const chain = ancestors(index);
    return {
      error_ancestor: chain.some((i) => nodes[i].type === "ERROR"),
      recovery_within: recovery.filter(
        (r) => r.parent !== null && ancestors(r.parent).includes(index),
      ),
      error_descendant: nodes.some(
        (n, i) => n.type === "ERROR" && i !== index && ancestors(i).includes(index),
      ),
    };
  }
  const common = { fixture, dialect },
    definitions = [],
    sites = [];
  for (const d of declarations)
    for (const n of names(d))
      definitions.push({
        ...common,
        role: roleTypes[d.type],
        name: text(n),
        start: n.start,
        end: n.end,
        ...context(d.index, n.start, true),
        ...recoveryInfo(d.index),
      });
  nodes.forEach((n, index) => {
    if (!["call_statement", "call_expression"].includes(n.type)) return;
    const callee = children(index).find(
      (c) => c.field === (n.type === "call_statement" ? "callee" : "function"),
    );
    const member = callee && children(callee.index).find((c) => c.field === "member");
    const name =
      callee?.type === "identifier" ? callee : member?.type === "identifier" ? member : null;
    sites.push({
      ...common,
      role: "call",
      start: n.start,
      end: n.end,
      ...context(index),
      node_type: n.type,
      structure: callee ? "structured" : "opaque",
      target: name ? { name: text(name), start: name.start, end: name.end } : null,
      callee: callee ? { text: text(callee), start: callee.start, end: callee.end } : null,
      semantic_resolution: "unresolved",
      unresolved_reason:
        n.type === "call_expression" ? "call-or-index-unbound" : "syntactic-call-unbound",
      ...recoveryInfo(index),
    });
  });
  function locate(c) {
    const choices = nodes
      .map((n, index) => ({ ...n, index }))
      .filter((n) => n.start === c.start && n.end === c.end);
    if (choices.length !== 1) throw new Error("Ambiguous query location");
    return choices[0];
  }
  const query_definitions = captures.tags
    .filter((c) => c.name === "name")
    .map((c) => {
      const n = locate(c),
        decl = ancestors(n.index)
          .map((i) => nodes[i])
          .find((n) => roleTypes[n.type]);
      return {
        ...common,
        role: roleTypes[decl?.type] ?? "outside-subset",
        name: c.text,
        start: c.start,
        end: c.end,
        ...context(n.index, c.start, true),
      };
    });
  const query_calls = captures.highlights
    .filter((c) => c.name === "function.call")
    .map((c) => ({
      ...common,
      role: "call",
      name: c.text,
      start: c.start,
      end: c.end,
      ...context(locate(c).index),
      semantic_resolution: "unresolved",
    }));
  return { nodes, recovery, observed: { definitions, sites, query_definitions, query_calls } };
}
