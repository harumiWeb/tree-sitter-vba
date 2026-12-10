import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { captureMultiset, parseCLI, positionedNodes } from "./check-cst-contract.mjs";
import { digest, git, options } from "./cst-contract-diff.mjs";
import { extract } from "../test/extraction/extract.mjs";
import {
  evaluate,
  loadAnnotations,
  summaries,
  validateReport,
  FORMAT_VERSION,
} from "../test/extraction/evaluate.mjs";

const require = createRequire(import.meta.url);
export function assertProcess(r, label, statuses = [0]) {
  if (
    r.error ||
    r.signal ||
    !statuses.includes(r.status) ||
    typeof r.stdout !== "string" ||
    typeof r.stderr !== "string"
  )
    throw new Error(
      `CLI ${label} execution failed: ${r.error?.message ?? r.error ?? r.signal ?? r.status}: ${r.stderr ?? ""}`,
    );
}
export function benchmark({
  root = resolve(import.meta.dirname, ".."),
  cli = require.resolve("tree-sitter-cli/cli.js"),
  invoke,
} = {}) {
  const ann = loadAnnotations(root);
  const scratch = mkdtempSync(join(tmpdir(), "extraction-benchmark-"));
  const calls = [];
  function call(d, args, label) {
    const env = {
      ...process.env,
      NO_COLOR: "1",
      CC: "gcc",
      CXX: "g++",
      TREE_SITTER_LIBDIR: join(scratch, d),
    };
    const opts = {
      cwd: join(root, d),
      env,
      encoding: "utf8",
      shell: false,
      maxBuffer: 32 * 1024 * 1024,
    };
    const r = (invoke ?? ((args, opts) => spawnSync(process.execPath, [cli, ...args], opts)))(
      args,
      opts,
    );
    const record = {
      label,
      args,
      status: r.status,
      signal: r.signal ?? null,
      error: r.error?.message ?? r.error ?? null,
      stdout: r.stdout ?? null,
      stderr: r.stderr ?? null,
    };
    calls.push(record);
    if (r.error || r.signal || r.status === null) {
      const error = new Error(`CLI ${label} could not execute: ${record.error ?? record.signal}`);
      error.raw = calls;
      throw error;
    }
    return record;
  }
  try {
    const version = call("vba", ["--version"], "version");
    assertProcess(version, "version");
    if (
      version.stdout.trim() !== "tree-sitter 0.26.9" ||
      require("tree-sitter-cli/package.json").version !== "0.26.9"
    )
      throw new Error("Pinned CLI 0.26.9 required");
    const provenancePaths = [
      "package.json",
      "pnpm-lock.yaml",
      "common/define-grammar.js",
      "tree-sitter.json",
      "scripts/run-tree-sitter.mjs",
      "scripts/compact-vba-parser.mjs",
      "scripts/check-cst-contract.mjs",
      "scripts/cst-contract-diff.mjs",
      "playground/site/source-positions.mjs",
      "scripts/benchmark-extraction.mjs",
      "test/extraction/extract.mjs",
      "test/extraction/evaluate.mjs",
      "test/extraction/report-format.json",
      "test/extraction/annotations.json",
      "test/extraction/annotations.sha256",
      "vba/grammar.js",
      "vb6/grammar.js",
      "vba/src/parser.c",
      "vb6/src/parser.c",
      "vba/src/node-types.json",
      "vb6/src/node-types.json",
      "vb6/src/scanner.c",
      "queries/tags.scm",
      "queries/highlights.scm",
      "queries/highlights-vb6.scm",
      "queries/folds.scm",
      ...ann.fixtures.map((f) => f.source),
      ...ann.fixtures[0].provenance.references,
    ];
    const fileHashes = Object.fromEntries(
      provenancePaths.map((p) => [p, digest(readFileSync(join(root, p)))]),
    );
    const results = [];
    for (const f of ann.fixtures)
      for (const d of f.dialects) {
        const source = readFileSync(join(root, f.source), "utf8"),
          path = resolve(root, f.source);
        const parsed = call(d, ["parse", "--cst", path], `${d}/${f.id}/parse`);
        const cst = parseCLI(parsed, f.recovery, source, path),
          nodes = positionedNodes(cst, source);
        const captures = {},
          raw = { parse: parsed };
        for (const kind of ["tags", "highlights", "folds"]) {
          const q = join(
            root,
            "queries",
            `${kind}${kind === "highlights" && d === "vb6" ? "-vb6" : ""}.scm`,
          );
          const p = call(d, ["query", q, path], `${d}/${f.id}/${kind}`);
          assertProcess(p, `${d}/${f.id}/${kind}`);
          captures[kind] = captureMultiset(p.stdout, source, nodes, path);
          raw[kind] = p;
        }
        const extraction = extract(cst, source, captures, f.id, d);
        results.push({
          fixture: f.id,
          dialect: d,
          source_sha256: f.source_sha256,
          cst,
          captures,
          raw,
          ...extraction,
          evaluation: evaluate(f, d, extraction.observed),
        });
      }
    const report = {
      format_version: FORMAT_VERSION,
      status: "ok",
      policy: "report-only-no-accuracy-threshold",
      provenance: {
        revision: git(root, "rev-parse", "HEAD").trim(),
        tree: git(root, "rev-parse", "HEAD^{tree}").trim(),
        worktree_status: git(root, "status", "--porcelain", "--untracked-files=no"),
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        cli: version,
        abi: 15,
        annotation_sha256: fileHashes["test/extraction/annotations.json"],
        format_sha256: fileHashes["test/extraction/report-format.json"],
        input_sha256: digest(JSON.stringify(fileHashes)),
        files: fileHashes,
        generation_owner: "caller, sequential; benchmark never generates or modifies parsers",
        native_cache: scratch,
        independent_annotation_review: ann.independent_review,
      },
      limitations: [
        "Six authored snippets per dialect only; no general precision/recall claim",
        "No active branch choice or semantic binding",
        "Test-only walker and released queries are separate series",
        "No speed, real Excel, remote CI or third-party accuracy measurement",
      ],
      results,
      summary: summaries(results),
    };
    return validateReport(report, ann, root);
  } catch (error) {
    error.raw ??= calls;
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let opts = {},
    report;
  try {
    opts = options(process.argv.slice(2));
    if (Object.keys(opts).some((k) => !["report", "cli", "validate-report"].includes(k)))
      throw new Error("Unsupported benchmark option");
    if (opts["validate-report"]) {
      if (opts.cli) throw new Error("--cli cannot be used with --validate-report");
      const root = resolve(import.meta.dirname, "..");
      report = validateReport(
        JSON.parse(readFileSync(opts["validate-report"])),
        loadAnnotations(root),
        root,
      );
    } else report = benchmark({ cli: opts.cli });
  } catch (error) {
    report = {
      format_version: FORMAT_VERSION,
      status: "infra-failure",
      exit_status: 2,
      error: error.message,
      raw: error.raw ?? [],
    };
    process.exitCode = 2;
  }
  if (opts.report) {
    mkdirSync(dirname(resolve(opts.report)), { recursive: true });
    writeFileSync(opts.report, JSON.stringify(report, null, 2) + "\n");
  } else console.log(JSON.stringify(report, null, 2));
}
