// Independent test-only adapter series. Does not change extraction report v2.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { parseCLI, positionedNodes, cstRows } from "../../scripts/check-cst-contract.mjs";
import { digest, json } from "../../scripts/cst-contract-diff.mjs";
import { groupedMatches, flatCaptures, groupMultiset, queryShapes } from "./adapter.mjs";
import { summarize } from "../../examples/code-intelligence/consumer.mjs";
const require = createRequire(import.meta.url);
export const REGISTRY = "queries/code-intelligence.json";
const exactKeys = (v, keys, label) => {
  if (!v || Array.isArray(v) || json(Object.keys(v).sort()) !== json(keys.slice().sort()))
    throw new Error(`Invalid ${label} keys`);
};
export function registryResources(root) {
  const raw = readFileSync(join(root, REGISTRY)),
    registry = JSON.parse(raw);
  exactKeys(registry, ["format_version", "dialects"], "registry");
  if (registry.format_version !== 1) throw new Error("Unsupported registry format");
  exactKeys(registry.dialects, ["vba", "vb6"], "dialects");
  const resources = { [REGISTRY]: digest(raw) },
    vocabulary = {};
  for (const dialect of ["vba", "vb6"]) {
    const entry = registry.dialects[dialect];
    exactKeys(entry, ["tags", "symbols", "calls"], "query kinds");
    vocabulary[dialect] = {};
    for (const kind of ["tags", "symbols", "calls"]) {
      const path = entry[kind];
      if (!/^queries\/[a-z-]+\.scm$/.test(path)) throw new Error("Unsafe query resource path");
      const bytes = readFileSync(join(root, path));
      resources[path] = digest(bytes);
      vocabulary[dialect][kind] = queryShapes(bytes.toString("utf8")).captureNames.slice().sort();
    }
  }
  return { registry, resources, vocabulary };
}
export function missingNodes(cst, source) {
  const nodes = [],
    stack = [],
    missing = [];
  for (const row of cstRows(cst, source)) {
    while (stack.length && stack.at(-1).depth >= row.depth) stack.pop();
    if (row.missing)
      missing.push({ start: row.start, end: row.end, parent: stack.at(-1)?.index ?? null });
    if (row.named) {
      nodes.push(row);
      stack.push({ depth: row.depth, index: nodes.length - 1 });
    }
  }
  return missing;
}
export function observePack(
  root,
  { validate = true, fixtureRoot = root, cache = join(root, "build/query-pack-libs") } = {},
) {
  if (require("tree-sitter-cli/package.json").version !== "0.26.9")
    throw new Error("Pinned CLI required");
  const cli = require.resolve("tree-sitter-cli/cli.js");
  const inventory = registryResources(root),
    bytes = readFileSync(join(fixtureRoot, "test/query-pack/expectations.json"));
  if (
    digest(bytes) !==
    readFileSync(join(fixtureRoot, "test/query-pack/expectations.sha256"), "utf8").trim()
  )
    throw new Error("Source expectation hash mismatch");
  const expected = JSON.parse(bytes);
  if (expected.format_version !== 1 || !Array.isArray(expected.cases) || !expected.cases.length)
    throw new Error("Invalid query oracle");
  const raw = [],
    observations = {};
  const execute = (dialect, args) => {
    const options = {
      cwd: join(root, dialect),
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      shell: false,
      env: { ...process.env, NO_COLOR: "1", CC: "gcc", CXX: "g++", TREE_SITTER_LIBDIR: cache },
    };
    const result = spawnSync(process.execPath, [cli, ...args], options);
    raw.push({
      dialect,
      command: process.execPath,
      args: [cli, ...args],
      cwd: options.cwd,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      stdout: result.stdout,
      stderr: result.stderr,
      source_sha256: args[0] === "--version" ? null : digest(readFileSync(args.at(-1))),
      query_sha256: args[0] === "query" ? digest(readFileSync(args[1])) : null,
    });
    return result;
  };
  try {
    const version = execute("vba", ["--version"]);
    if (
      version.error ||
      version.signal ||
      version.status !== 0 ||
      version.stdout.trim() !== "tree-sitter 0.26.9" ||
      version.stderr.trim()
    )
      throw new Error("Pinned CLI binary version required");
    for (const f of expected.cases) {
      const sourceBytes = readFileSync(join(fixtureRoot, f.path));
      if (digest(sourceBytes) !== f.sha256) throw new Error(`Source hash mismatch ${f.id}`);
      const source = sourceBytes.toString("utf8"),
        path = join(fixtureRoot, f.path);
      for (const dialect of f.dialects) {
        const result = execute(dialect, ["parse", "--cst", path]);
        let cst;
        try {
          cst = parseCLI(result, f.recovery, source, path);
        } catch (error) {
          error.message = `${dialect}/${f.id}: ${error.message}`;
          error.raw = raw;
          throw error;
        }
        const nodes = positionedNodes(cst, source),
          missing = missingNodes(cst, source),
          captures = {},
          groups = {},
          resolved = {};
        for (const kind of ["tags", "symbols", "calls"]) {
          const queryPath = join(root, inventory.registry.dialects[dialect][kind]);
          resolved[kind] = groupedMatches(
            execute(dialect, ["query", queryPath, path]),
            source,
            nodes,
            path,
            readFileSync(queryPath, "utf8"),
          );
          captures[kind] = flatCaptures(resolved[kind]);
          groups[kind] = groupMultiset(resolved[kind]);
        }
        const symbols = summarize(nodes, missing, resolved.symbols, "symbols"),
          calls = summarize(nodes, missing, resolved.calls, "calls");
        if (validate) {
          if (
            json(
              symbols
                .map(({ role, name, span }) => ({ role, name, span }))
                .sort((a, b) => a.span[0] - b.span[0]),
            ) !== json(f.symbols.slice().sort((a, b) => a.span[0] - b.span[0]))
          )
            throw new Error(
              `Source symbol oracle mismatch ${dialect}/${f.id}: ${JSON.stringify(symbols)}`,
            );
          if (calls.length !== f.calls.length)
            throw new Error(
              `Source call cardinality mismatch ${dialect}/${f.id}: ${JSON.stringify(calls)}`,
            );
          const remaining = calls.slice();
          for (const e of f.calls) {
            const type = e.kind === "statement" ? "call_statement" : "call_expression";
            const at = remaining.findIndex((c) => json(c.site) === json(e.site) && c.type === type);
            if (at < 0)
              throw new Error(
                `Source call site mismatch ${dialect}/${f.id}: ${JSON.stringify({ e, calls })}`,
              );
            const [c] = remaining.splice(at, 1),
              span = e.callee_spans[dialect];
            if (
              json(c.callee?.span ?? null) !== json(span) ||
              c.opaque !== (span === null) ||
              c.context.branch !== e.branch ||
              json(c.context.headers.map((n) => [n.start, n.end])) !== json(e.headers) ||
              Object.values(c.recovery).some(Boolean) !== (e.validity === "invalid")
            )
              throw new Error(
                `Source call details mismatch ${dialect}/${f.id}: ${JSON.stringify({ e, c })}`,
              );
          }
          for (const [start, end] of f.negatives)
            if (calls.some((c) => c.site[0] < end && c.site[1] > start))
              throw new Error("Negative became call");
        }
        observations[`${dialect}/${f.id}`] = {
          source_sha256: f.sha256,
          cst,
          nodes,
          missing,
          captures,
          groups,
          symbols,
          calls,
        };
      }
    }
    return {
      format_version: 1,
      policy:
        "Limited source-first syntactic controls; no general accuracy or independent-review claim",
      execution: {
        node: process.version,
        cli,
        cli_sha256: digest(readFileSync(cli)),
        abi: 15,
        version: version.stdout.trim(),
      },
      ...inventory,
      expectations_sha256: digest(bytes),
      observations,
      raw,
    };
  } catch (error) {
    error.raw = raw;
    throw error;
  }
}
