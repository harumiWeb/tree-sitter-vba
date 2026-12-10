import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { createSourcePositionIndex } from "../playground/site/source-positions.mjs";
import {
  INITIAL_BASE,
  APPROVAL_PATH,
  FORMAT_VERSION,
  dialects,
  approve,
  blob,
  canonical,
  compareBlobs,
  difference,
  digest,
  git,
  json,
  options,
  run,
} from "./cst-contract-diff.mjs";

export const CONTRACT_CASES = "test/contracts/cases.json";
const require = createRequire(import.meta.url);
export function assertFresh(tracked, generated, path) {
  if (!tracked.equals(generated)) throw new Error(`Generated schema freshness mismatch: ${path}`);
}
export function assertQueryDrift(root) {
  const vba = readFileSync(join(root, "queries/highlights.scm"), "utf8").replaceAll("\r\n", "\n");
  const vb6 = readFileSync(join(root, "queries/highlights-vb6.scm"), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  if (
    vba.split("(ptrsafe_modifier) @keyword\n").length !== 2 ||
    vba.replace("(ptrsafe_modifier) @keyword\n", "") !== vb6
  )
    throw new Error("Unexpected dialect highlights drift");
  const grammars = JSON.parse(readFileSync(join(root, "tree-sitter.json"))).grammars;
  for (const d of dialects) {
    const g = grammars.find((g) => g.name === d);
    if (
      g?.highlights !== `queries/highlights${d === "vb6" ? "-vb6" : ""}.scm` ||
      g?.tags !== "queries/tags.scm"
    )
      throw new Error("Unexpected dialect query entrypoint");
  }
}
export function byteAt(source, row, column, lineEnding = false) {
  const lines = source.split("\n");
  if (
    !Number.isSafeInteger(row) ||
    !Number.isSafeInteger(column) ||
    row < 0 ||
    column < 0 ||
    row >= lines.length ||
    column > Buffer.byteLength(lines[row] + (lineEnding && row < lines.length - 1 ? "\n" : ""))
  )
    throw new Error("Invalid CLI UTF-8 position");
  const offset =
    Buffer.byteLength(
      lines
        .slice(0, row)
        .map((s) => s + "\n")
        .join(""),
    ) + column;
  // Reuse the playground's independently tested UTF-8/UTF-16 adapter.
  const index = createSourcePositionIndex(source).byteOffsetToCodeUnitIndex(offset);
  if (Buffer.byteLength(source.slice(0, index)) !== offset)
    throw new Error("CLI position splits a UTF-8 code point");
  return offset;
}
// Small adapter for pinned CLI 0.26.9 pretty CST only. Preserve its complete
// ordered text separately; do not advertise this as a generic tree serializer.
// render_node_text in CLI 0.26.9 parse.rs escapes exactly these nine characters.
// Query text instead uses Display on utf8_text, with no escaping at all.
const cstEscapes = new Map([
  ["\n", "n"],
  ["\r", "r"],
  ["\t", "t"],
  ["\0", "0"],
  ["\\", "\\"],
  ["\v", "v"],
  ["\f", "f"],
  ["`", "`"],
  ['"', '"'],
]);
const cstUnescapes = new Map(Array.from(cstEscapes, ([value, escape]) => [escape, value]));
export function encodeCstText(source) {
  return Array.from(source, (c) => (cstEscapes.has(c) ? "\\" + cstEscapes.get(c) : c)).join("");
}
export function decodeCstText(display) {
  let source = "";
  for (let i = 0; i < display.length; i++) {
    const c = display[i];
    if (c !== "\\") source += c;
    else {
      const value = cstUnescapes.get(display[++i]);
      if (value === undefined) throw new Error("Unknown/truncated CLI CST display escape");
      source += value;
    }
  }
  if (encodeCstText(source) !== display) throw new Error("Noncanonical CLI CST display text");
  return source;
}
export function validateCliText(display, source, format) {
  if (format !== "cst" && format !== "query") throw new Error("Unknown CLI text display format");
  if ((format === "cst" ? decodeCstText(display) : display) !== source)
    throw new Error(`Invalid CLI ${format} text`);
}
function outputLines(output) {
  if (typeof output !== "string") throw new Error("Missing CLI stdout");
  if (output && !output.endsWith("\n")) throw new Error("Truncated CLI output line");
  // NO_COLOR=1 is required for CST. Never strip SGR-like source characters.
  return output.replaceAll("\r\n", "\n").split("\n");
}
function cstRow(line, source) {
  const match = /^(\d+):(\d+) +- +(\d+):(\d+)( +)([^\r\n]*)$/d.exec(line);
  if (!match) throw new Error(`Unsupported CLI CST row: ${line}`);
  const [, sr, sc, er, ec, spaces, content] = match;
  const fieldMatch = /^(\w+): ([^\r\n]*)$/.exec(content);
  const field = fieldMatch && fieldMatch[1] !== "MISSING" ? fieldMatch[1] : null;
  const token = field ? fieldMatch[2] : content;
  const named = /^•?([A-Za-z_]\w*)(?: (`[^\r\n]*`))?$/.exec(token);
  const quoted = '"(?:[^"\\\\\r\n]|\\\\[^\r\n])*"';
  // Missing labels are raw node.kind(), not render_node_text output.
  const missing = /^MISSING: ("[^"\r\n]*"|[A-Za-z_]\w*)$/.exec(token);
  const anonymous = new RegExp(`^(?:${quoted}|\u0060[^\r\n]*\u0060)$`).test(token);
  if (!named && !missing && !anonymous) throw new Error(`Unsupported CLI CST node: ${line}`);
  if (token.startsWith('"')) decodeCstText(token.slice(1, -1));
  const rawText = token.startsWith("`");
  const start = byteAt(source, +sr, +sc),
    end = byteAt(source, +er, +ec, rawText);
  if (start > end || (missing && start !== end)) throw new Error(`Invalid CLI CST range: ${line}`);
  if (named?.[2] || rawText)
    validateCliText(
      (named?.[2] ?? token).slice(1, -1),
      Buffer.from(source).subarray(start, end).toString("utf8"),
      "cst",
    );
  return {
    type: named?.[1] ?? (missing ? "MISSING" : null),
    field,
    start,
    end,
    depth: match.indices[6][0],
    named: Boolean(named),
    missing: missing?.[1] ?? null,
    position: [+sr, +sc, +er, +ec],
  };
}
export function cstRows(cst, source) {
  const rows = [];
  for (const line of outputLines(cst)) {
    if (!line.trim()) continue;
    rows.push(cstRow(line, source));
  }
  if (
    !rows.length ||
    rows[0].type !== "source_file" ||
    rows[0].field ||
    rows[0].start !== 0 ||
    rows[0].end !== Buffer.byteLength(source)
  )
    throw new Error("Missing/unsupported CLI CST root range");
  if (rows.slice(1).some((row) => row.type === "source_file"))
    throw new Error("Unexpected extra CLI CST root");
  return rows;
}
export function positionedNodes(cst, source) {
  const nodes = [],
    stack = [];
  for (const row of cstRows(cst, source)) {
    if (!row.named) continue; // Anonymous/MISSING rows were fully validated above.
    const { type, field, start, end, depth } = row;
    while (stack.length && stack.at(-1).depth >= depth) stack.pop();
    const node = {
      type,
      field,
      start,
      end,
      parent: stack.at(-1)?.index ?? null,
      depth,
    };
    nodes.push(node);
    stack.push({ depth, index: nodes.length - 1 });
  }
  if (!nodes.length || nodes[0].type !== "source_file")
    throw new Error("Missing/unsupported CLI CST output");
  return nodes;
}
export function queryMatches(output, source, path) {
  const groups = [];
  const lines = outputLines(output);
  if (!path || lines.shift() !== path)
    throw new Error("Missing/unsupported CLI query filename header");
  let group;
  for (const line of lines) {
    if (!line.trim()) continue;
    const metadata = /^  pattern: (\d+)$/.exec(line);
    if (metadata) {
      if ((group && group.captures.length === 0) || !Number.isSafeInteger(+metadata[1]))
        throw new Error("Truncated/invalid CLI query pattern");
      group = { pattern: +metadata[1], captures: [] };
      groups.push(group);
      continue;
    }
    const match =
      /^    capture: (?:(\d+) - )?([A-Za-z_][\w.-]*), start: \((\d+), (\d+)\), end: \((\d+), (\d+)\)(?:, text: `([\s\S]*)`)?$/.exec(
        line,
      );
    if (!match) throw new Error(`Unsupported CLI capture output: ${line}`);
    const [, id, name, sr, sc, er, ec, text] = match;
    if (
      !group ||
      (id !== undefined && !Number.isSafeInteger(+id)) ||
      (+sr === +er) !== (id !== undefined && text !== undefined) ||
      (+sr !== +er && (id !== undefined || text !== undefined))
    )
      throw new Error(`Invalid CLI capture form: ${line}`);
    const start = byteAt(source, +sr, +sc),
      end = byteAt(source, +er, +ec);
    if (start > end) throw new Error(`Invalid CLI capture range/text: ${line}`);
    if (text !== undefined)
      validateCliText(text, Buffer.from(source).subarray(start, end).toString("utf8"), "query");
    group.captures.push({
      name,
      start,
      end,
      text: Buffer.from(source).subarray(start, end).toString("utf8"),
      capture_id: id === undefined ? null : +id,
    });
  }
  if (group && group.captures.length === 0)
    throw new Error("Truncated CLI query pattern without captures");
  return groups;
}
export function captureMultiset(output, source, nodes, path) {
  const captures = [];
  for (const { captures: group } of queryMatches(output, source, path))
    for (const { name, start, end, text } of group) {
      const targets = nodes.filter((n) => n.start === start && n.end === end);
      if (targets.length !== 1)
        throw new Error(`Ambiguous/missing capture target ${name}: ${start}-${end}`);
      captures.push({
        name,
        type: targets[0].type,
        start,
        end,
        text,
      });
    }
  // Sort an array, never a Set: identical captures remain duplicated.
  return captures.sort((a, b) => (json(a) < json(b) ? -1 : json(a) > json(b) ? 1 : 0));
}
export function candidates(nodes, source) {
  const text = (n) => Buffer.from(source).subarray(n.start, n.end).toString("utf8");
  const declarations = [],
    calls = [],
    unresolved = [];
  nodes.forEach((n, index) => {
    if (n.type === "sub_declaration") {
      const name = nodes.find((c) => c.parent === index && c.field === "name");
      if (!name) throw new Error("Declaration without name in contract fixture");
      declarations.push({ name: text(name), start: name.start, end: name.end });
    }
    if (!["call_statement", "call_expression"].includes(n.type)) return;
    const callee = nodes.find(
      (c) =>
        c.parent === index && c.field === (n.type === "call_statement" ? "callee" : "function"),
    );
    if (!callee)
      unresolved.push({
        text: text(n),
        start: n.start,
        end: n.end,
        reason: "opaque-call-no-callee",
      });
    else
      calls.push({
        name: text(callee),
        start: callee.start,
        end: callee.end,
        reason: n.type === "call_expression" ? "call-or-index-unbound" : "syntactic-call-unbound",
      });
  });
  return { declarations, calls, unresolved };
}
export function expectedCandidates(source, expected) {
  function anchor(item) {
    const at = source.indexOf(item.text, item.from ?? 0);
    if (at < 0 || source.indexOf(item.text, at + 1) >= 0)
      throw new Error(`Nonunique/missing human anchor ${item.text}`);
    return {
      start: Buffer.byteLength(source.slice(0, at)),
      end: Buffer.byteLength(source.slice(0, at + item.text.length)),
    };
  }
  return {
    declarations: expected.declarations.map((i) => ({ name: i.text, ...anchor(i) })),
    calls: expected.calls.map((i) => ({ name: i.text, ...anchor(i), reason: i.reason })),
    unresolved: expected.unresolved.map((i) => ({ text: i.text, ...anchor(i), reason: i.reason })),
  };
}
export function parseCLI(result, recovery, source, path) {
  if (result.error || result.signal || result.status === null || ![0, 1].includes(result.status))
    throw new Error(`CLI parse spawn/exit error: ${result.error?.message ?? result.status}`);
  const lines = [],
    summaries = [];
  for (const line of outputLines(result.stdout)) {
    if (!line.trim()) continue;
    if (/^\d+:\d+ +-/.test(line) && summaries.length === 0) lines.push(line);
    else if (path && line.startsWith(path + "\tParse:")) summaries.push(line);
    else throw new Error(`Unsupported CLI CST stdout: ${line}`);
  }
  if (!lines.length) throw new Error(`Empty CLI tree: ${result.stderr}`);
  const cst = lines.join("\n") + "\n";
  const rows = cstRows(cst, source),
    errors = rows.filter((r) => r.type === "ERROR" || r.type === "MISSING");
  if (
    recovery !== Boolean(errors.length) ||
    result.status !== (errors.length ? 1 : 0) ||
    summaries.length !== (errors.length ? 1 : 0)
  )
    throw new Error(`Unexpected parse status/recovery/summary ${result.status}`);
  if (errors.length) {
    const summary = summaries[0].slice(path.length);
    const match =
      /^\tParse: +\d+(?:\.\d+)? ms\t *\d+(?:\.\d+)? bytes\/ms\t\((ERROR|MISSING (?:"[^"\r\n]*"|\w+)) \[(\d+), (\d+)\] - \[(\d+), (\d+)\]\)$/.exec(
        summary,
      );
    if (
      !match ||
      !errors.some(
        (r) =>
          (r.type === "MISSING" ? `MISSING ${r.missing}` : r.type) === match[1] &&
          json(r.position) === json(match.slice(2).map(Number)),
      )
    )
      throw new Error(`Unsupported CLI recovery summary: ${summaries[0]}`);
  }
  return cst;
}
function archive(root, sha, destination) {
  mkdirSync(destination, { recursive: true });
  const tar = run("git", ["-c", "core.autocrlf=false", "archive", "--format=tar", sha], {
    cwd: root,
    encoding: null,
  });
  run("tar", ["-xf", "-", "-C", destination], { input: tar });
  symlinkSync(
    join(root, "node_modules"),
    join(destination, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
}
function prepare(root, sha, destination) {
  archive(root, sha, destination);
  const tracked = Object.fromEntries(
    dialects.map((d) => [d, blob(root, sha, `${d}/src/node-types.json`).bytes]),
  );
  const freshness = [];
  for (const d of dialects) {
    run(
      process.execPath,
      [
        join(destination, "scripts/run-tree-sitter.mjs"),
        "generate",
        "--abi",
        "15",
        "--output",
        `${d}/src`,
        `${d}/grammar.js`,
      ],
      { cwd: destination },
    );
    const generated = readFileSync(join(destination, d, "src/node-types.json"));
    assertFresh(tracked[d], generated, `${d}/src/node-types.json`);
    freshness.push({
      dialect: d,
      tracked_sha256: digest(tracked[d]),
      generated_sha256: digest(generated),
      equal: true,
    });
  }
  return freshness;
}
function queryFile(root, dialect, kind) {
  if (kind === "folds") return join(root, "queries/folds.scm");
  const entry = JSON.parse(readFileSync(join(root, "tree-sitter.json"))).grammars.find(
    (g) => g.name === dialect,
  );
  return join(root, entry[kind]);
}
export function runtime(root, fixtureRoot, cases, cli, bootstrap, before) {
  const observations = {};
  for (const dialect of dialects)
    for (const fixture of cases) {
      const source = readFileSync(join(fixtureRoot, fixture.path), "utf8");
      const path = join(root, `contract-${fixture.id}.bas`);
      writeFileSync(path, source);
      const env = {
        ...process.env,
        NO_COLOR: "1",
        CC: "gcc",
        CXX: "g++",
        TREE_SITTER_LIBDIR: join(root, ".contract-libs"),
      };
      const opts = {
        cwd: join(root, dialect),
        env,
        encoding: "utf8",
        shell: false,
        maxBuffer: 16 * 1024 * 1024,
      };
      const result = spawnSync(process.execPath, [cli, "parse", "--cst", path], opts);
      const cst = parseCLI(result, fixture.recovery, source, path);
      const nodes = positionedNodes(cst, source);
      const extracted = candidates(nodes, source);
      const oracle = expectedCandidates(source, fixture.expected[dialect]);
      if (json(extracted) !== json(oracle))
        throw new Error(
          `Independent candidate oracle mismatch ${dialect}/${fixture.id}\n${JSON.stringify({ extracted, oracle }, null, 2)}`,
        );
      const captures = {},
        diagnostics = {};
      for (const kind of ["highlights", "folds", "tags"]) {
        const args = [cli, "query", queryFile(root, dialect, kind), path];
        const result = spawnSync(process.execPath, args, opts);
        if (
          bootstrap &&
          before &&
          dialect === "vb6" &&
          kind === "highlights" &&
          result.status === 1 &&
          !result.signal &&
          !result.error &&
          result.stdout === "" &&
          /Invalid node type "ptrsafe_modifier"/.test(result.stderr)
        ) {
          captures[kind] = {
            bootstrap_compile_error: "Invalid node type ptrsafe_modifier",
            query_sha256: digest(readFileSync(queryFile(root, dialect, kind))),
          };
          diagnostics[kind] = {
            stderr: result.stderr.replaceAll(root, "<archive>"),
            status: result.status,
          };
        } else {
          if (result.error || result.signal || result.status !== 0)
            throw new Error(
              `Query compile/spawn failed ${dialect}/${kind}: ${result.error?.message ?? result.stderr}`,
            );
          captures[kind] = captureMultiset(result.stdout, source, nodes, path);
        }
      }
      observations[`${dialect}/${fixture.id}`] = {
        source_sha256: digest(Buffer.from(source)),
        cst,
        candidates: extracted,
        captures,
        diagnostics,
      };
    }
  return observations;
}
function contractFiles(root, sha) {
  return git(root, "ls-tree", "-r", "--name-only", sha, "test/contracts")
    .trim()
    .split("\n")
    .filter((p) => p && p !== APPROVAL_PATH);
}
export function compareContractFiles(root, base, head, bootstrap = false) {
  const baseFiles = contractFiles(root, base),
    headFiles = contractFiles(root, head),
    diffs = [];
  for (const p of new Set([...baseFiles, ...headFiles])) {
    const a = baseFiles.includes(p) ? blob(root, base, p).bytes.toString("utf8") : null;
    const b = headFiles.includes(p) ? blob(root, head, p).bytes.toString("utf8") : null;
    if (a !== b)
      diffs.push(
        difference(
          "fixture-coverage",
          "both",
          [p],
          a,
          b,
          bootstrap && a === null ? "additive" : "review",
        ),
      );
  }
  return diffs;
}
export function compareObservations(before, after) {
  const diffs = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    for (const layer of ["source_sha256", "cst", "candidates"]) {
      if (json(before[key]?.[layer]) !== json(after[key]?.[layer]))
        diffs.push(
          difference(
            `runtime-${layer}`,
            key.split("/")[0],
            [key, layer],
            before[key]?.[layer],
            after[key]?.[layer],
          ),
        );
    }
    for (const query of new Set([
      ...Object.keys(before[key]?.captures ?? {}),
      ...Object.keys(after[key]?.captures ?? {}),
    ])) {
      if (json(before[key]?.captures?.[query]) !== json(after[key]?.captures?.[query]))
        diffs.push(
          difference(
            "runtime-captures",
            key.split("/")[0],
            [key, "captures", query],
            before[key]?.captures?.[query],
            after[key]?.captures?.[query],
          ),
        );
    }
  }
  return diffs;
}
export function check(opts) {
  const root = resolve(opts.repo ?? process.cwd());
  const report = compareBlobs(root, opts.base, opts.head);
  try {
    const baseFiles = contractFiles(root, opts.base),
      headFiles = contractFiles(root, opts.head);
    const bootstrap = opts.bootstrap !== undefined;
    if (
      bootstrap &&
      (opts.bootstrap !== INITIAL_BASE || opts.base !== INITIAL_BASE || baseFiles.length !== 0)
    )
      throw new Error("Bootstrap is limited to the exact pre-contract initial base");
    if (!bootstrap && !baseFiles.includes(CONTRACT_CASES))
      throw new Error("Base lacks contract fixtures; explicit initial --bootstrap SHA required");
    if (!headFiles.includes(CONTRACT_CASES)) throw new Error("Candidate fixture registry missing");
    report.diffs.push(...compareContractFiles(root, opts.base, opts.head, bootstrap));
    // Both archives use an explicitly identical pinned dependency lock; do not
    // silently load a candidate runtime for a base with another toolchain.
    for (const sha of [opts.base, opts.head]) {
      // This is source-text EOL adaptation only; generated JSON and raw/packed C
      // below still use strict bytes in canonical archives.
      if (
        blob(root, sha, "pnpm-lock.yaml").bytes.toString("utf8").replaceAll("\r\n", "\n") !==
        readFileSync(join(root, "pnpm-lock.yaml"), "utf8").replaceAll("\r\n", "\n")
      )
        throw new Error(
          "Lockfile differs from installed comparison toolchain; provision matching runtimes explicitly",
        );
    }
    const cli = require.resolve("tree-sitter-cli/cli.js");
    if (
      require("tree-sitter-cli/package.json").version !== "0.26.9" ||
      !run(process.execPath, [cli, "--version"]).startsWith("tree-sitter 0.26.9")
    )
      throw new Error("Contract CLI must be 0.26.9");
    const tempRoot = opts.scratch ?? (process.platform === "win32" ? "C:/temp" : tmpdir());
    mkdirSync(tempRoot, { recursive: true });
    const scratch = mkdtempSync(join(tempRoot, "cst-"));
    report.scratch = scratch;
    const base = join(scratch, "b"),
      head = join(scratch, "h");
    report.freshness = {
      base: prepare(root, opts.base, base),
      head: prepare(root, opts.head, head),
    };
    report.runtime_inputs = Object.fromEntries(
      [
        ["base", base],
        ["head", head],
      ].map(([side, dir]) => [
        side,
        Object.fromEntries(
          dialects.map((d) => [
            d,
            Object.fromEntries(
              [
                "common/define-grammar.js",
                `${d}/grammar.js`,
                `${d}/src/parser.c`,
                `${d}/src/node-types.json`,
                ...(d === "vb6" ? ["vb6/src/scanner.c"] : []),
                ...["highlights", "folds", "tags"].map((q) =>
                  queryFile(dir, d, q).slice(dir.length + 1),
                ),
              ].map((p) => [p.replaceAll("\\", "/"), digest(readFileSync(join(dir, p)))]),
            ),
          ]),
        ),
      ]),
    );
    assertQueryDrift(head);
    const headCases = JSON.parse(readFileSync(join(head, CONTRACT_CASES)));
    const baseCases = bootstrap ? headCases : JSON.parse(readFileSync(join(base, CONTRACT_CASES)));
    for (const cases of [baseCases, headCases]) {
      if (
        !Array.isArray(cases) ||
        cases.length < 3 ||
        new Set(cases.map((c) => c.id)).size !== cases.length ||
        !["normal", "opaque", "recovery"].every((id) => cases.some((c) => c.id === id))
      )
        throw new Error("Required representative fixtures missing/duplicated");
    }
    report.runtime = {};
    report.runtime.base = runtime(base, bootstrap ? head : base, baseCases, cli, bootstrap, true);
    report.runtime.head = runtime(head, head, headCases, cli, false, false);
    report.diffs.push(...compareObservations(report.runtime.base, report.runtime.head));
    report.bootstrap = bootstrap
      ? {
          base: INITIAL_BASE,
          reason:
            "First contract introduction: fixtures absent; original VB6 highlights fails at ptrsafe_modifier",
          fixtures_from: opts.head,
        }
      : null;
    report.toolchain = {
      cli: "0.26.9",
      abi: 15,
      positioned_cst: "pinned CLI pretty output; ordered text, not stable serialization API",
      capture_units: "UTF-8 bytes, zero based, end exclusive; multiset",
    };
    const manifest = JSON.parse(blob(root, opts.head, APPROVAL_PATH).bytes);
    report.exit_status = approve(report, manifest);
    return report;
  } catch (error) {
    error.report = { ...report, error: error.message, exit_status: 2 };
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let opts = {},
    report;
  try {
    opts = options(process.argv.slice(2));
    report = check(opts);
    process.exitCode = report.exit_status;
  } catch (error) {
    report = error.report ?? {
      format_version: FORMAT_VERSION,
      base: opts.base,
      head: opts.head,
      error: error.message,
      exit_status: 2,
    };
    process.exitCode = 2;
  }
  if (opts.report) {
    mkdirSync(dirname(resolve(opts.report)), { recursive: true });
    writeFileSync(opts.report, JSON.stringify(canonical(report), null, 2) + "\n");
  } else console.log(JSON.stringify(report, null, 2));
}
