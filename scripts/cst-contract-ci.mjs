import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { INITIAL_BASE, blob, git, revision } from "./cst-contract-diff.mjs";
import { runPackCI, selectPackComparison } from "./query-pack-ci.mjs";

// No pull_request_target. PR refs are data passed as argv, never shell code.
const root = process.cwd();
let report = { format_version: 1 };
try {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH));
  const name = process.env.GITHUB_EVENT_NAME;
  report = {
    ...report,
    event: name,
    before: event.before ?? null,
    head: event.pull_request?.head?.sha ?? event.after ?? null,
    target: event.pull_request?.base?.sha ?? null,
  };
  const fetch = (sha) => {
    revisionSyntax(sha);
    git(root, "fetch", "--no-tags", "origin", sha);
    return revision(root, sha);
  };
  function revisionSyntax(sha) {
    if (!/^[a-f0-9]{40}$/.test(sha ?? "") || /^0+$/.test(sha))
      throw new Error("Missing/zero/unknown event commit");
  }
  let head, base, reason, target;
  if (name === "pull_request") {
    head = fetch(event.pull_request.head.sha);
    target = fetch(event.pull_request.base.sha);
    base = git(root, "merge-base", target, head).trim();
    reason = "PR actual head vs merge-base of target base; synthetic merge excluded";
  } else if (name === "push") {
    head = fetch(event.after);
    if (/^0{40}$/.test(event.before)) {
      git(root, "fetch", "--no-tags", "origin", "refs/heads/main");
      target = git(root, "rev-parse", "FETCH_HEAD").trim();
      base = git(root, "merge-base", target, head).trim();
      reason = "Explicit new-branch bootstrap against fetched main merge-base";
      if (base === head)
        throw new Error(
          "New branch has no comparison predecessor; run an explicit local base/head comparison",
        );
    } else {
      base = fetch(event.before);
      reason = "Push before/after; requires fast-forward history";
    }
  } else throw new Error(`Unsupported event ${name}; supply explicit base/head to local checker`);
  revision(root, base);
  report = { ...report, base, head, target, before: event.before ?? null, reason };
  const pack = selectPackComparison(root, {
    eventName: name,
    event,
    base,
    head,
    target,
    fetchDefault(branch) {
      git(root, "fetch", "--no-tags", "origin", `refs/heads/${branch}`);
      return git(root, "rev-parse", "FETCH_HEAD").trim();
    },
  });
  mkdirSync("build", { recursive: true });
  writeFileSync("build/cst-selection.json", JSON.stringify(report, null, 2) + "\n");
  const bootstrap = base === INITIAL_BASE;
  let checker = join(root, "scripts/check-cst-contract.mjs");
  if (!bootstrap) {
    // Run the base-owned implementation for established contracts. Candidate
    // checker/fixtures/approvals are still reviewable, untrusted PR content.
    const trusted = join(root, "build/cst-trusted");
    for (const path of [
      "scripts/check-cst-contract.mjs",
      "scripts/cst-contract-diff.mjs",
      "playground/site/source-positions.mjs",
    ]) {
      const out = join(trusted, path);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, blob(root, base, path).bytes);
    }
    checker = join(trusted, "scripts/check-cst-contract.mjs");
  }
  const args = [
    checker,
    "--repo",
    root,
    "--base",
    base,
    "--head",
    head,
    "--report",
    "build/cst-contract.json",
  ];
  if (bootstrap) args.push("--bootstrap", INITIAL_BASE);
  const result = spawnSync(process.execPath, args, { stdio: "inherit", shell: false });
  if (result.error || result.status === null)
    throw new Error(`Checker spawn failed: ${result.error?.message}`);
  // The legacy base checker cannot observe the new registry/group contract.
  // Keep its result and run the new series separately, without a silent skip.
  process.exitCode = Math.max(result.status, runPackCI(root, pack.base, head, pack));
} catch (error) {
  mkdirSync("build", { recursive: true });
  writeFileSync(
    "build/query-pack-selection.json",
    JSON.stringify(
      error.packSelection ?? {
        ...report,
        error: error.message,
        authority: "not executed",
        exit_status: 2,
      },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(
    "build/cst-contract.json",
    JSON.stringify({ ...report, error: error.message, exit_status: 2 }, null, 2) + "\n",
  );
  console.error(error.message);
  process.exitCode = 2;
}
