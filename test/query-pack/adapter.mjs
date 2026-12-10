// Test-only pinned CLI adapter. This is not a generic query parser or product API.
import { queryMatches } from "../../scripts/check-cst-contract.mjs";
import { json } from "../../scripts/cst-contract-diff.mjs";

export const multiset = (items) =>
  items.slice().sort((a, b) => (json(a) < json(b) ? -1 : json(a) > json(b) ? 1 : 0));
export const identity = (n) => ({ type: n.type, start: n.start, end: n.end });

// Recognize only the deliberately small shipped query subset. Unknown syntax
// fails closed; new syntax requires extending and reviewing this adapter.
export function queryShapes(query) {
  const source = query.replace(/;[^\r\n]*/g, "");
  const token = /\s+|@[\w.-]+|[A-Za-z_][\w]*:|![A-Za-z_]\w*|[A-Za-z_]\w*|[()[\].]/gy;
  const tokens = [];
  let at = 0;
  while (at < source.length) {
    token.lastIndex = at;
    const m = token.exec(source);
    if (!m) throw new Error("Unsupported pack query syntax");
    at = token.lastIndex;
    if (!/^\s+$/.test(m[0])) tokens.push(m[0]);
  }
  let i = 0;
  const take = (s) => {
    if (tokens[i++] !== s) throw new Error(`Expected pack query ${s}`);
  };
  const captures = () => {
    const out = [];
    while (tokens[i]?.startsWith("@")) out.push(tokens[i++].slice(1));
    return out;
  };
  const leaf = () => {
    take("(");
    const type = tokens[i++];
    if (!/^\w+$/.test(type ?? "")) throw new Error("Missing node type");
    take(")");
    return type;
  };
  const shapes = [];
  const captureNames = [];
  while (i < tokens.length) {
    take("(");
    const type = tokens[i++];
    if (!/^\w+$/.test(type ?? "")) throw new Error("Missing root type");
    const fields = [],
      absent = [];
    while (tokens[i] !== ")") {
      if (i >= tokens.length) throw new Error("Truncated query shape");
      if (tokens[i].startsWith("!")) {
        absent.push(tokens[i++].slice(1));
        continue;
      }
      const adjacent = tokens[i] === ".";
      if (adjacent) i++;
      const field = tokens[i++];
      if (!/^\w+:$/.test(field ?? "")) throw new Error("Unsupported query field");
      const types = [];
      if (tokens[i] === "[") {
        i++;
        while (tokens[i] !== "]") {
          if (i >= tokens.length) throw new Error("Truncated alternatives");
          types.push(leaf());
        }
        i++;
      } else types.push(leaf());
      const names = captures();
      if (names.length !== 1) throw new Error("Field must have one capture");
      fields.push({ field: field.slice(0, -1), types, captures: names, adjacent });
      for (const name of names) if (!captureNames.includes(name)) captureNames.push(name);
    }
    take(")");
    const names = captures();
    if (!names.length) throw new Error("Root capture required");
    for (const name of names) if (!captureNames.includes(name)) captureNames.push(name);
    shapes.push({ type, fields, absent, captures: names });
  }
  if (!shapes.length) throw new Error("Empty pack query");
  return { shapes, captureNames };
}

export function groupedMatches(result, source, nodes, path, query) {
  if (result.error || result.signal || result.status !== 0)
    throw new Error(
      `Pack query compile/spawn/exit failure: ${result.error?.message ?? result.stderr ?? result.status}`,
    );
  // The CLI warns on exceeded match limits; incomplete output is not success.
  if (typeof result.stderr !== "string" || result.stderr.trim())
    throw new Error("Unexpected pack query stderr");
  const { shapes, captureNames } = queryShapes(query);
  return queryMatches(result.stdout, source, path).map((group) => {
    const shape = shapes[group.pattern];
    if (!shape) throw new Error("Unknown query pattern index");
    const names = [...shape.captures, ...shape.fields.flatMap((f) => f.captures)];
    if (
      names.length !== group.captures.length ||
      new Set(names).size !== names.length ||
      names.some((n) => group.captures.filter((c) => c.name === n).length !== 1)
    )
      throw new Error("Unexpected/partial/duplicate grouped captures");
    for (const c of group.captures)
      if (c.capture_id !== null && captureNames[c.capture_id] !== c.name)
        throw new Error("Invalid capture ID/name");
    const rootCapture = group.captures.find((c) => c.name === shape.captures[0]);
    const roots = nodes
      .map((n, index) => ({ ...n, index }))
      .filter(
        (n) => n.type === shape.type && n.start === rootCapture.start && n.end === rootCapture.end,
      );
    const solutions = [];
    for (const root of roots) {
      if (
        !shape.captures.every((name) =>
          group.captures.some(
            (c) => c.name === name && c.start === root.start && c.end === root.end,
          ),
        )
      )
        continue;
      const children = nodes
        .map((n, index) => ({ ...n, index }))
        .filter((n) => n.parent === root.index);
      if (shape.absent.some((f) => children.some((n) => n.field === f))) continue;
      const resolved = new Map(shape.captures.map((name) => [name, root]));
      let previous = null,
        valid = true;
      for (const f of shape.fields) {
        const c = group.captures.find((c) => c.name === f.captures[0]);
        const choices = children.filter(
          (n) =>
            n.field === f.field &&
            (f.types.includes("_") || f.types.includes(n.type)) &&
            n.start === c.start &&
            n.end === c.end,
        );
        if (
          choices.length !== 1 ||
          (f.adjacent && children.indexOf(choices[0]) !== children.indexOf(previous) + 1)
        ) {
          valid = false;
          break;
        }
        previous = choices[0];
        resolved.set(c.name, choices[0]);
      }
      if (valid) solutions.push({ root, resolved });
    }
    if (solutions.length !== 1)
      throw new Error("Ambiguous/missing grouped root or field ownership");
    const { root, resolved } = solutions[0];
    return {
      pattern: group.pattern,
      root: identity(root),
      root_index: root.index,
      captures: group.captures.map((c) => ({
        ...c,
        type: resolved.get(c.name).type,
        node_index: resolved.get(c.name).index,
      })),
    };
  });
}
export const flatCaptures = (groups) =>
  multiset(
    groups.flatMap((g) =>
      g.captures.map(({ name, type, start, end, text }) => ({ name, type, start, end, text })),
    ),
  );
export const groupMultiset = (groups) =>
  multiset(groups.map((g) => ({ root: g.root, captures: flatCaptures([g]) })));
