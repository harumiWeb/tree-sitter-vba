// Report consistency checks, not an execution attestation or owner signature.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { digest, git, json } from "../../scripts/cst-contract-diff.mjs";

export const REPORT_VERSION = 2;
export const LIMITATIONS = Object.freeze([
  "Six authored snippets per dialect only; no general precision/recall claim",
  "No active branch choice or semantic binding",
  "Test-only walker and released queries are separate series",
  "No speed, real Excel, remote CI or third-party accuracy measurement",
]);
export const GENERATION_OWNER = "caller, sequential; benchmark never generates or modifies parsers";
const require = createRequire(import.meta.url);
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
export function exactKeys(value, keys, label) {
  check(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      json(Object.keys(value).sort()) === json(keys.slice().sort()),
    `Invalid ${label} fields`,
  );
}
export function absolutePath(value) {
  check(
    typeof value === "string" && value.length > 0 && !/[\0\r\n]/.test(value),
    "Invalid absolute provenance path",
  );
  const path = value.replaceAll("\\", "/");
  const drive = /^[A-Za-z]:\//.test(path),
    unc = path.startsWith("//");
  check(drive || path.startsWith("/"), "Relative provenance path is not allowed");
  const tail = drive ? path.slice(3) : unc ? path.slice(2) : path.slice(1);
  check(
    tail.length > 0 && tail.split("/").every((part) => part && part !== "." && part !== ".."),
    "Aliased/traversing provenance path",
  );
  if (unc) check(tail.split("/").length >= 2, "Invalid UNC provenance path");
  return path;
}
export const sourcePath = (root, path) => `${absolutePath(root)}/${path}`;
export function queryPath(dialect, kind) {
  check(
    ["vba", "vb6"].includes(dialect) && ["tags", "highlights", "folds"].includes(kind),
    "Invalid query kind/dialect",
  );
  return `queries/${kind}${dialect === "vb6" && kind === "highlights" ? "-vb6" : ""}.scm`;
}
export function executionContext(root, cli) {
  return {
    root: absolutePath(resolve(root)),
    node: absolutePath(process.execPath),
    cli: absolutePath(resolve(cli)),
    cli_sha256: digest(readFileSync(cli)),
    environment: { NO_COLOR: "1", CC: "gcc", CXX: "g++" },
  };
}
export function validateExecution(e) {
  exactKeys(e, ["root", "node", "cli", "cli_sha256", "environment"], "execution context");
  for (const k of ["root", "node", "cli"]) absolutePath(e[k]);
  check(
    absolutePath(e.cli).endsWith("/tree-sitter-cli/cli.js"),
    "CLI entry must identify the pinned package wrapper",
  );
  check(
    e.cli_sha256 === digest(readFileSync(require.resolve("tree-sitter-cli/cli.js"))),
    "CLI entry hash differs from pinned installed wrapper",
  );
  check(
    require("tree-sitter-cli/package.json").version === "0.26.9",
    "Pinned CLI package required",
  );
  exactKeys(e.environment, ["NO_COLOR", "CC", "CXX"], "execution environment");
  check(
    json(e.environment) === json({ NO_COLOR: "1", CC: "gcc", CXX: "g++" }),
    "Invalid execution environment",
  );
}
export function validateInvocation(
  record,
  p,
  { dialect, label, args, source = null, query = null },
) {
  exactKeys(
    record,
    [
      "label",
      "args",
      "command",
      "cli",
      "cwd",
      "source_sha256",
      "query_sha256",
      "status",
      "signal",
      "error",
      "stdout",
      "stderr",
    ],
    "raw invocation",
  );
  check(
    record.label === label &&
      absolutePath(record.command) === absolutePath(p.execution.node) &&
      absolutePath(record.cli) === absolutePath(p.execution.cli) &&
      absolutePath(record.cwd) === sourcePath(p.execution.root, dialect),
    "Raw invocation entry/cwd mismatch",
  );
  check(
    Array.isArray(record.args) && record.args.length === args.length,
    "Invalid invocation argv",
  );
  for (let i = 0; i < args.length; i++) {
    const wanted = args[i];
    check(
      wanted.path
        ? absolutePath(record.args[i]) === sourcePath(p.execution.root, wanted.path)
        : record.args[i] === wanted,
      "Raw source/query argv mismatch",
    );
  }
  check(
    record.source_sha256 === (source ? p.files[source] : null) &&
      record.query_sha256 === (query ? p.files[query] : null),
    "Raw invocation input hash mismatch",
  );
}
export function worktreeStatus(root, revision, files) {
  // Compare only hashed benchmark inputs. Neither the current index nor current
  // porcelain status is the oracle for a past measurement.
  const entries = git(root, "ls-tree", "-r", "-z", revision, "--", ...Object.keys(files))
    .split("\0")
    .filter(Boolean);
  const blobs = new Map(
    entries.map((line) => {
      const m = /^\d+ blob ([a-f0-9]{40})\t(.+)$/.exec(line);
      check(m, "Invalid fixed-tree input entry");
      return [m[2], m[1]];
    }),
  );
  const changes = [];
  for (const [path, hash] of Object.entries(files)) {
    const bytes = readFileSync(resolve(root, path));
    check(digest(bytes) === hash, "Measured input hash changed while validating status");
    const measuredBlob = createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    if (measuredBlob !== blobs.get(path))
      changes.push({ path, revision_blob: blobs.get(path) ?? null, measured_sha256: hash });
  }
  return {
    format: "hashed-inputs-v1",
    basis: "fixed-revision-tree-vs-measured-input-bytes",
    scope: "provenance.files",
    state: changes.length ? "dirty" : "clean",
    changes,
    other_tracked_files: "not-observed",
    index: "not-observed",
    untracked_files: "outside-hashed-inputs-not-observed",
  };
}
