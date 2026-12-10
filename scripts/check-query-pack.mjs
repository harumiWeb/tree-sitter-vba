import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { REGISTRY, observePack } from "../test/query-pack/runtime.mjs";
import {
  approve,
  blob,
  canonical,
  difference,
  digest,
  git,
  inventory,
  json,
  options,
  revision,
  run,
} from "./cst-contract-diff.mjs";
export const PACK_APPROVALS = "test/query-pack/approvals.json";
export const packInputDigest = (root, sha) =>
  digest(
    inventory(root, sha)
      .filter((line) => !line.endsWith(`\t${PACK_APPROVALS}`))
      .join("\n"),
  );
export function comparePack(before, after) {
  const diffs = [];
  for (const layer of ["registry", "resources", "vocabulary", "expectations_sha256"])
    if (json(before?.[layer]) !== json(after?.[layer]))
      diffs.push(
        difference(`query-pack-${layer}`, "both", [layer], before?.[layer], after?.[layer]),
      );
  for (const key of new Set([
    ...Object.keys(before?.observations ?? {}),
    ...Object.keys(after?.observations ?? {}),
  ]))
    for (const layer of ["source_sha256", "cst", "captures", "groups"]) {
      const a = before?.observations[key]?.[layer],
        b = after?.observations[key]?.[layer];
      if (json(a) !== json(b))
        diffs.push(difference(`query-pack-${layer}`, key.split("/")[0], [key, layer], a, b));
    }
  return diffs;
}
export function canonicalPackArchive(root, sha) {
  return run("git", ["-c", "core.autocrlf=false", "archive", "--format=tar", sha], {
    cwd: root,
    encoding: null,
  });
}
function prepare(root, sha, path) {
  mkdirSync(path, { recursive: true });
  const tar = canonicalPackArchive(root, sha);
  run("tar", ["-xf", "-", "-C", path], { input: tar });
  symlinkSync(
    join(root, "node_modules"),
    join(path, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  if (!existsSync(join(path, REGISTRY))) {
    // Preserve existing tag resource bytes even before the custom registry exists.
    return {
      pack_absent: true,
      registry: null,
      resources: { "queries/tags.scm": digest(readFileSync(join(path, "queries/tags.scm"))) },
      observations: {},
    };
  }
  for (const dialect of ["vba", "vb6"]) {
    run(
      process.execPath,
      [
        join(path, "scripts/run-tree-sitter.mjs"),
        "generate",
        "--abi",
        "15",
        "--output",
        `${dialect}/src`,
        `${dialect}/grammar.js`,
      ],
      { cwd: path },
    );
    if (
      !blob(root, sha, `${dialect}/src/node-types.json`).bytes.equals(
        readFileSync(join(path, dialect, "src/node-types.json")),
      )
    )
      throw new Error("Pack schema freshness mismatch");
  }
  return observePack(path);
}
export function checkPack(opts) {
  if (Object.keys(opts).some((k) => !["repo", "base", "head", "report", "scratch"].includes(k)))
    throw new Error("Unsupported query pack checker option");
  const root = resolve(opts.repo ?? process.cwd());
  revision(root, opts.base);
  revision(root, opts.head);
  const report = {
    format_version: 1,
    base: opts.base,
    head: opts.head,
    input_digest: packInputDigest(root, opts.head),
    checker_scope:
      "Additional query pack observations; existing trusted CST checker remains required",
    diffs: [],
  };
  try {
    for (const sha of [opts.base, opts.head])
      if (
        blob(root, sha, "pnpm-lock.yaml").bytes.toString("utf8").replaceAll("\r\n", "\n") !==
        readFileSync(join(root, "pnpm-lock.yaml"), "utf8").replaceAll("\r\n", "\n")
      )
        throw new Error("Pack comparison lockfile differs");
    const scratch = mkdtempSync(
      join(opts.scratch ?? (process.platform === "win32" ? "C:/temp" : tmpdir()), "pack-contract-"),
    );
    report.scratch = scratch;
    report.before = prepare(root, opts.base, join(scratch, "b"));
    report.after = prepare(root, opts.head, join(scratch, "h"));
    if (report.before.pack_absent && report.after.pack_absent)
      throw new Error("Neither revision contains a query pack registry");
    report.introduction = Boolean(report.before.pack_absent);
    report.diffs = comparePack(report.before, report.after);
    const entries = git(root, "ls-tree", "--name-only", opts.head, PACK_APPROVALS).trim();
    const manifest = entries
      ? JSON.parse(blob(root, opts.head, PACK_APPROVALS).bytes)
      : { base: null, input_digest: null, entries: [] };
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
    report = checkPack(opts);
  } catch (error) {
    report = error.report ?? { format_version: 1, error: error.message, exit_status: 2 };
  }
  if (opts.report) {
    mkdirSync(dirname(resolve(opts.report)), { recursive: true });
    writeFileSync(opts.report, JSON.stringify(canonical(report), null, 2) + "\n");
  } else console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.exit_status;
}
