import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const FORMAT_VERSION = 1;
export const INITIAL_BASE = "34d5d0d9ad4c6b77352105944d482ab074544d5d";
export const APPROVAL_PATH = "test/contracts/approvals.json";
export const dialects = ["vba", "vb6"];
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}
export const json = (value) => JSON.stringify(canonical(value));
export const digest = (value) => createHash("sha256").update(value).digest("hex");
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    ...options,
    shell: false,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")}: ${result.error?.message ?? `exit ${result.status}`}\n${result.stderr ?? ""}\n${result.stdout ?? ""}`,
    );
  return result.stdout;
}
export const git = (root, ...args) => run("git", args, { cwd: root });
export function revision(root, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha ?? ""))
    throw new Error("An explicit full base/head SHA is required");
  const actual = git(root, "rev-parse", "--verify", `${sha}^{commit}`).trim();
  if (actual !== sha) throw new Error("Commit identity mismatch");
  return actual;
}
export function blob(root, sha, path) {
  const bytes = run("git", ["show", `${sha}:${path}`], { cwd: root, encoding: null });
  return {
    path,
    blob: git(root, "rev-parse", `${sha}:${path}`).trim(),
    sha256: digest(bytes),
    bytes,
  };
}
export function inventory(root, sha) {
  return git(root, "ls-tree", "-r", "--full-tree", sha)
    .trim()
    .split("\n")
    .filter((line) => !line.endsWith(`\t${APPROVAL_PATH}`));
}
export function inputDigest(root, sha) {
  return digest(inventory(root, sha).join("\n"));
}
function keys(value, allowed, label) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw new Error(`Invalid ${label}`);
}
function identity(node) {
  keys(node, ["type", "named"], "type identity");
  if (typeof node.type !== "string" || !node.type || typeof node.named !== "boolean")
    throw new Error("Invalid type identity");
  return `${node.named ? "named" : "anonymous"}:${node.type}`;
}
function typeSet(types) {
  if (!Array.isArray(types) || types.length === 0) throw new Error("Invalid empty type set");
  const ids = types.map(identity);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate type identity");
  return types
    .slice()
    .sort((a, b) => (identity(a) < identity(b) ? -1 : identity(a) > identity(b) ? 1 : 0));
}
function slot(value) {
  keys(value, ["required", "multiple", "types"], "field/children slot");
  if (typeof value.required !== "boolean" || typeof value.multiple !== "boolean")
    throw new Error("Invalid cardinality");
  return { required: value.required, multiple: value.multiple, types: typeSet(value.types) };
}
export function schema(value) {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error("Invalid/empty node-types schema");
  const nodes = {};
  for (const node of value) {
    keys(node, ["type", "named", "fields", "children", "subtypes", "root", "extra"], "schema node");
    const id = identity({ type: node.type, named: node.named });
    if (nodes[id]) throw new Error(`Duplicate node ${id}`);
    const normalized = { type: node.type, named: node.named };
    for (const key of ["root", "extra"])
      if (node[key] !== undefined) {
        if (typeof node[key] !== "boolean") throw new Error(`Invalid ${key}`);
        normalized[key] = node[key];
      }
    if (node.fields !== undefined) {
      keys(node.fields, Object.keys(node.fields), "fields");
      normalized.fields = Object.fromEntries(
        Object.entries(node.fields).map(([k, v]) => [k, slot(v)]),
      );
    }
    if (node.children !== undefined) normalized.children = slot(node.children);
    if (node.subtypes !== undefined) normalized.subtypes = typeSet(node.subtypes);
    nodes[id] = normalized;
  }
  return canonical(nodes);
}
export function difference(kind, dialect, path, before, after, classification = "review") {
  const detail = { kind, dialect, path, before: before ?? null, after: after ?? null };
  return { id: digest(json(detail)), ...detail, classification };
}
export function compareSchema(before, after, dialect) {
  const a = schema(before),
    b = schema(after),
    diffs = [];
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!a[id] || !b[id]) {
      diffs.push(
        difference(
          "schema-node",
          dialect,
          [id],
          a[id],
          b[id],
          a[id] ? "breaking-candidate" : "additive",
        ),
      );
      continue;
    }
    for (const field of new Set([
      ...Object.keys(a[id].fields ?? {}),
      ...Object.keys(b[id].fields ?? {}),
    ])) {
      const old = a[id].fields?.[field],
        next = b[id].fields?.[field];
      if (!old || !next) {
        diffs.push(
          difference(
            "schema-field",
            dialect,
            [id, "fields", field],
            old,
            next,
            !old && next.required === false ? "additive" : "breaking-candidate",
          ),
        );
      } else
        for (const key of ["required", "multiple", "types"]) {
          if (json(old[key]) !== json(next[key]))
            diffs.push(
              difference(
                `schema-${key}`,
                dialect,
                [id, "fields", field, key],
                old[key],
                next[key],
                "breaking-candidate",
              ),
            );
        }
    }
    for (const key of ["children", "subtypes", "root", "extra"]) {
      if (json(a[id][key]) !== json(b[id][key]))
        diffs.push(
          difference(
            `schema-${key}`,
            dialect,
            [id, key],
            a[id][key],
            b[id][key],
            "breaking-candidate",
          ),
        );
    }
  }
  return diffs;
}
export function compareBlobs(root, base, head) {
  revision(root, base);
  revision(root, head);
  const inputs = [],
    diffs = [];
  for (const dialect of dialects) {
    const path = `${dialect}/src/node-types.json`;
    const before = blob(root, base, path),
      after = blob(root, head, path);
    inputs.push({
      dialect,
      base: { ...before, bytes: undefined },
      head: { ...after, bytes: undefined },
    });
    diffs.push(...compareSchema(JSON.parse(before.bytes), JSON.parse(after.bytes), dialect));
  }
  return {
    format_version: FORMAT_VERSION,
    base,
    head,
    input_digest: inputDigest(root, head),
    inputs,
    diffs,
  };
}
export function approve(report, manifest, today = new Date().toISOString().slice(0, 10)) {
  keys(manifest, ["base", "input_digest", "entries"], "approval manifest");
  if (!Array.isArray(manifest.entries)) throw new Error("Approval entries must be an array");
  if (manifest.entries.length || manifest.base !== null || manifest.input_digest !== null) {
    if (manifest.base !== report.base || manifest.input_digest !== report.input_digest)
      throw new Error("Stale approval base/input digest");
  }
  const used = new Set();
  for (const entry of manifest.entries) {
    keys(entry, ["id", "reason", "migration", "expires"], "exact approval entry");
    if (!/^[a-f0-9]{64}$/.test(entry.id ?? "") || used.has(entry.id))
      throw new Error("Invalid/wildcard/duplicate approval ID");
    if (![entry.reason, entry.migration].every((s) => typeof s === "string" && s.trim().length > 0))
      throw new Error("Approval needs reason and migration");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.expires ?? "") ||
      !Number.isFinite(Date.parse(entry.expires)) ||
      new Date(entry.expires).toISOString().slice(0, 10) !== entry.expires ||
      entry.expires < today
    )
      throw new Error("Expired/invalid approval");
    const diff = report.diffs.find((d) => d.id === entry.id && d.classification !== "additive");
    if (!diff) throw new Error("Unused approval");
    used.add(entry.id);
  }
  for (const diff of report.diffs)
    diff.approval = used.has(diff.id) ? "exact-manifest-needs-owner-review" : "none";
  return report.diffs.some((d) => d.classification !== "additive" && !used.has(d.id)) ? 1 : 0;
}
export function options(args) {
  const result = {};
  while (args.length) {
    const key = args.shift();
    if (
      !key.startsWith("--") ||
      args.length === 0 ||
      args[0].startsWith("--") ||
      result[key.slice(2)] !== undefined
    )
      throw new Error(`Invalid option ${key}`);
    result[key.slice(2)] = args.shift();
  }
  return result;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let opts = {},
    report;
  try {
    opts = options(process.argv.slice(2));
    report = compareBlobs(opts.repo ?? process.cwd(), opts.base, opts.head);
    report.exit_status = approve(
      report,
      opts.approvals
        ? JSON.parse(readFileSync(opts.approvals))
        : { base: null, input_digest: null, entries: [] },
    );
    process.exitCode = report.exit_status;
  } catch (error) {
    report = { ...report, format_version: FORMAT_VERSION, error: error.message, exit_status: 2 };
    process.exitCode = 2;
  }
  if (opts.report) writeFileSync(opts.report, JSON.stringify(report, null, 2) + "\n");
  else console.log(JSON.stringify(report, null, 2));
}
