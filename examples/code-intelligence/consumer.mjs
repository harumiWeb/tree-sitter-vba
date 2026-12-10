// Minimal consumer example, not a symbol table or the benchmark walker.
// Input is an application's positioned named CST records {type,field,start,end,
// parent} and query groups with node_index references. Native/Wasm consumers
// supply these records using their own Tree-sitter API; the repo's CLI adapter
// is test-only. Positions are original UTF-8 byte offsets.
const procedures = new Set([
  "sub_declaration",
  "function_declaration",
  "property_get_declaration",
  "property_let_declaration",
  "property_set_declaration",
  "conditional_sub_declaration",
  "conditional_function_declaration",
  "conditional_property_declaration",
]);
export function contextOf(nodes, index, position = nodes[index].start, header = false) {
  const chain = [];
  for (let at = index; at !== null; at = nodes[at].parent) chain.push(at);
  const owner = chain.find((i) => procedures.has(nodes[i].type));
  if (owner === undefined) return { scope: "module", owner: null, headers: [], branch: null };
  const n = nodes[owner],
    children = nodes.filter((c) => c.parent === owner),
    names = children.filter((c) => c.field === "name");
  const headers = names.map((name, k) => ({
    name: { start: name.start, end: name.end },
    branch:
      k === 0
        ? "if"
        : children.some(
              (c) => c.field === "condition" && c.start > names[k - 1].start && c.end <= name.start,
            )
          ? "elseif"
          : "else",
  }));
  let branch = null;
  if (n.type.startsWith("conditional_")) {
    const body = chain.map((i) => nodes[i]).find((c) => c.type === "conditional_branch_body");
    const at = names.findLastIndex((c) => c.start <= position);
    branch = !header && !body ? "shared" : (headers[at]?.branch ?? null);
  }
  return {
    scope: header && index === owner ? "module" : "procedure",
    owner: { type: n.type, start: n.start, end: n.end },
    headers: names.map((c) => ({ start: c.start, end: c.end })),
    branch,
  };
}
export function recoveryOf(nodes, missing, index) {
  const ancestors = (i) => {
    const chain = [];
    for (let at = i; at !== null; at = nodes[at].parent) chain.push(at);
    return chain;
  };
  return {
    error_ancestor: ancestors(index).some((i) => nodes[i].type === "ERROR"),
    error_descendant: nodes.some((n, i) => n.type === "ERROR" && ancestors(i).includes(index)),
    missing_within: missing.some((n) => n.parent !== null && ancestors(n.parent).includes(index)),
  };
}
export function summarize(nodes, missing, groups, kind) {
  return groups.map((group) => {
    if (kind === "symbols") {
      const name = group.captures.find((c) => c.name === "symbol.name");
      const role = group.captures.find(
        (c) => c.name !== "symbol.name" && c.name !== "symbol.accessor",
      );
      const accessor = group.captures.find((c) => c.name === "symbol.accessor");
      return {
        role: accessor ? `property_${accessor.type.replace("_accessor", "")}` : role.name.slice(7),
        name: name.text,
        span: [name.start, name.end],
        owner: group.root,
        context: contextOf(
          nodes,
          group.root_index,
          name.start,
          procedures.has(group.root.type) || group.root.type === "parameter",
        ),
      };
    }
    if (kind !== "calls") throw new Error("Example supports symbols/calls only");
    const site = group.captures.find((c) => c.name === "call.site"),
      callee = group.captures.find((c) => c.name === "call.callee");
    return {
      site: [site.start, site.end],
      type: site.type,
      callee: callee
        ? { text: callee.text, type: callee.type, span: [callee.start, callee.end] }
        : null,
      opaque: group.captures.some((c) => c.name === "call.opaque"),
      semantic_resolution: "unresolved",
      reason: site.type === "call_expression" ? "call-or-index-unbound" : "syntactic-call-unbound",
      context: contextOf(nodes, site.node_index),
      recovery: recoveryOf(nodes, missing, site.node_index),
    };
  });
}

// readResource(relativePath) may use fs.readFile in Node or fetch in a browser.
// It must reject failed reads/HTTP responses instead of returning an empty query.
export async function loadQueryResources(readResource, dialect) {
  const registry = JSON.parse(await readResource("queries/code-intelligence.json"));
  if (registry.format_version !== 1 || !["vba", "vb6"].includes(dialect))
    throw new Error("Unsupported registry/dialect");
  const entry = registry.dialects[dialect];
  return Object.fromEntries(
    await Promise.all(
      ["tags", "symbols", "calls"].map(async (kind) => {
        if (!/^queries\/[a-z-]+\.scm$/.test(entry[kind]))
          throw new Error("Invalid query resource path");
        const text = await readResource(entry[kind]);
        if (!text.trim()) throw new Error("Empty query resource");
        return [kind, text];
      }),
    ),
  );
}
