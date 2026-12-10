import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { blob, git, json, revision } from "./cst-contract-diff.mjs";

// One reviewed introduction, not an automatic fallback for future pack changes.
export const PACK_INTRODUCTION = Object.freeze({
  base: "564e60716a0e94fb69ea95b940bf59821284fc33",
  reviewedHead: "ae576840c226c0eaf0cf8a2b57ba55026d8c88f8",
  branch: "feat/code-intelligence-item181",
  defaultBranch: "main",
});
const checkerPath = "scripts/check-query-pack.mjs";
const registryPath = "queries/code-intelligence.json";
const approvalPath = "test/query-pack/approvals.json";
const tracked = (root, sha, path) => git(root, "ls-tree", "--name-only", sha, path).trim() === path;
const ancestor = (root, before, after) => git(root, "merge-base", "--is-ancestor", before, after);

export function selectPackComparison(root, context, migration = PACK_INTRODUCTION) {
  const { eventName, event, base, head, fetchDefault } = context;
  const selection = {
    event: eventName,
    base,
    legacy_base: base,
    before: eventName === "push" ? event.before : null,
    head,
    target: context.target ?? null,
    ref: event.ref ?? null,
    introduction_correction: false,
    reason: "Use the ordinary event comparison base",
  };
  try {
    if (!["push", "pull_request"].includes(eventName)) throw new Error("Unsupported pack CI event");
    revision(root, base);
    revision(root, head);
    if (eventName !== "push") return selection;
    if (event.forced === true) throw new Error("Force-push CI comparison is not supported");
    if (!/^0{40}$/.test(event.before ?? "")) {
      if (event.before !== base) throw new Error("Push before differs from legacy base");
      ancestor(root, base, head);
    }
    if (event.ref !== `refs/heads/${migration.branch}`) return selection;
    if (event.repository?.default_branch !== migration.defaultBranch)
      throw new Error("Introduction branch needs the known default-branch metadata");

    // Always fetch the actual default branch. Once it owns the pack, retain the
    // event base and its trusted checker, even on this same feature branch.
    const target = revision(root, fetchDefault(migration.defaultBranch));
    selection.target = target;
    const targetChecker = tracked(root, target, checkerPath);
    const targetRegistry = tracked(root, target, registryPath);
    if (targetChecker !== targetRegistry) throw new Error("Inconsistent default-branch pack state");
    if (targetChecker) {
      if (!tracked(root, base, checkerPath) || !tracked(root, base, registryPath))
        throw new Error(
          "Default branch owns the pack but the event base does not; integrate the current default base",
        );
      selection.reason = "Default branch owns the pack; retain the event base";
      return selection;
    }
    const baseChecker = tracked(root, base, checkerPath);
    const baseRegistry = tracked(root, base, registryPath);
    if (baseChecker !== baseRegistry) throw new Error("Inconsistent event-base pack state");
    if (!baseChecker) return selection;
    if (!tracked(root, head, checkerPath) || !tracked(root, head, registryPath)) {
      selection.reason = "Pack removal stays on the event base and trusted checker";
      return selection;
    }
    if (event.forced !== false)
      throw new Error("Introduction correction needs an explicit non-forced push");
    if (target !== migration.base)
      throw new Error("Introduction default branch differs from the fixed base");
    ancestor(root, migration.reviewedHead, base);
    ancestor(root, target, base);
    ancestor(root, target, head);
    if (git(root, "merge-base", target, head).trim() !== migration.base)
      throw new Error("Introduction merge-base differs from the fixed base");
    const approved = JSON.parse(blob(root, migration.reviewedHead, approvalPath).bytes);
    const candidate = JSON.parse(blob(root, head, approvalPath).bytes);
    if (
      approved.base !== migration.base ||
      candidate.base !== migration.base ||
      approved.entries.length !== 72 ||
      json(candidate.entries) !== json(approved.entries)
    )
      throw new Error("Introduction correction must preserve the reviewed exact approvals");
    selection.base = migration.base;
    selection.introduction_correction = true;
    selection.reason =
      "Issue82 introduction correction: pack uses the PR main merge-base; legacy keeps push before/after";
    return selection;
  } catch (error) {
    error.packSelection = {
      ...selection,
      error: error.message,
      authority: "not executed",
      exit_status: 2,
    };
    throw error;
  }
}

export function runPackCI(root, base, head, selection = {}) {
  const path = "scripts/check-query-pack.mjs";
  const trusted = git(root, "ls-tree", "--name-only", base, path).trim() === path;
  let checker = join(root, path);
  if (trusted) {
    const dir = join(root, "build/query-pack-trusted");
    for (const file of [
      path,
      "scripts/check-cst-contract.mjs",
      "scripts/cst-contract-diff.mjs",
      "test/query-pack/runtime.mjs",
      "test/query-pack/adapter.mjs",
      "examples/code-intelligence/consumer.mjs",
      "playground/site/source-positions.mjs",
    ]) {
      const target = join(dir, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, blob(root, base, file).bytes);
    }
    checker = join(dir, path);
  }
  writeFileSync(
    join(root, "build/query-pack-selection.json"),
    JSON.stringify(
      {
        ...selection,
        base,
        head,
        authority: trusted ? "base-owned checker" : "candidate introduction; owner review required",
        migration:
          "Existing base CST checker runs separately; next base owns pack checker including removal checks",
      },
      null,
      2,
    ) + "\n",
  );
  const r = spawnSync(
    process.execPath,
    [
      checker,
      "--repo",
      root,
      "--base",
      base,
      "--head",
      head,
      "--report",
      join(root, "build/query-pack-contract.json"),
    ],
    { stdio: "inherit", shell: false },
  );
  if (r.error || r.signal || r.status === null) throw new Error("Pack checker process failed");
  return r.status;
}
