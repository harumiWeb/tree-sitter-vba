import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { git } from "../scripts/cst-contract-diff.mjs";
import { selectPackComparison } from "../scripts/query-pack-ci.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "pack-ci-selection-"));
  git(root, "init", "--quiet");
  git(root, "config", "user.name", "CI selection test");
  git(root, "config", "user.email", "ci@example.invalid");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "config", "core.autocrlf", "false");
  const put = (path, value) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), value);
  };
  const commit = (label) => {
    git(root, "add", ".");
    git(root, "commit", "--quiet", "--allow-empty", "-m", label);
    return git(root, "rev-parse", "HEAD").trim();
  };
  put("README.md", "base\n");
  const base = commit("base without pack");
  const manifest = {
    base,
    input_digest: "a".repeat(64),
    entries: Array.from({ length: 72 }, (_, i) => ({
      id: i.toString(16).padStart(64, "0"),
      reason: "reviewed",
      migration: "Issue82",
      expires: "2027-01-09",
    })),
  };
  put("scripts/check-query-pack.mjs", "// tracked checker\n");
  put("queries/code-intelligence.json", "{}\n");
  put("test/query-pack/approvals.json", JSON.stringify(manifest));
  const reviewedHead = commit("reviewed introduction");
  put("README.md", "correction\n");
  const head = commit("correction");
  const migration = { base, reviewedHead, branch: "feature", defaultBranch: "main" };
  const context = {
    eventName: "push",
    base: reviewedHead,
    head,
    event: {
      before: reviewedHead,
      after: head,
      ref: "refs/heads/feature",
      forced: false,
      repository: { default_branch: "main" },
    },
    fetchDefault: () => base,
  };
  return { root, put, commit, manifest, migration, context };
}
function selectionTest(name, action) {
  test(name, () => {
    const f = fixture();
    try {
      action(f, (context = f.context) => selectPackComparison(f.root, context, f.migration));
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  });
}
selectionTest(
  "introduction correction selects the PR base without changing legacy before/after",
  (f, select) => {
    const selected = select();
    assert.equal(selected.base, f.migration.base);
    assert.equal(selected.legacy_base, f.context.base);
    assert.equal(selected.before, f.context.base);
    assert.equal(selected.head, f.context.head);
    assert.equal(selected.target, f.migration.base);
    assert.equal(selected.introduction_correction, true);
  },
);
selectionTest("PR selection retains its own base and never fetches a fallback", (f, select) => {
  const selected = select({
    ...f.context,
    eventName: "pull_request",
    base: f.migration.base,
    target: f.migration.base,
    fetchDefault: () => assert.fail("PR must not fetch fallback"),
  });
  assert.equal(selected.base, f.migration.base);
  assert.equal(selected.introduction_correction, false);
});
for (const ref of ["refs/heads/main", "refs/heads/another-feature"])
  selectionTest(`${ref} push never uses the introduction override`, (f, select) => {
    const selected = select({
      ...f.context,
      event: { ...f.context.event, ref },
      fetchDefault: () => assert.fail("not the introduction branch"),
    });
    assert.equal(selected.base, f.context.base);
    assert.equal(selected.introduction_correction, false);
  });
selectionTest(
  "next default base owns the pack and never falls back to the old introduction",
  (f, select) => {
    const selected = select({ ...f.context, fetchDefault: () => f.context.base });
    assert.equal(selected.base, f.context.base);
    assert.equal(selected.target, f.context.base);
    assert.equal(selected.introduction_correction, false);
  },
);
selectionTest(
  "an old pack-free event base cannot restart introduction after default owns the pack",
  (f, select) => {
    assert.throws(
      () =>
        select({
          ...f.context,
          base: f.migration.base,
          event: { ...f.context.event, before: f.migration.base },
          fetchDefault: () => f.context.base,
        }),
      /Default branch owns the pack but the event base does not/,
    );
  },
);
for (const path of ["queries/code-intelligence.json", "scripts/check-query-pack.mjs"])
  selectionTest(`removal of ${path} stays on the trusted event base`, (f, select) => {
    git(f.root, "rm", path);
    const head = f.commit("remove pack input");
    const selected = select({ ...f.context, head });
    assert.equal(selected.base, f.context.base);
    assert.equal(selected.introduction_correction, false);
  });
selectionTest(
  "force-push and unknown force state cannot use introduction correction",
  (f, select) => {
    for (const forced of [true, undefined])
      assert.throws(
        () => select({ ...f.context, event: { ...f.context.event, forced } }),
        /[Ff]orce|non-forced/,
      );
  },
);
selectionTest(
  "missing default-branch metadata cannot trigger the introduction override",
  (f, select) => {
    assert.throws(
      () => select({ ...f.context, event: { ...f.context.event, repository: {} } }),
      /default-branch metadata/,
    );
  },
);
selectionTest(
  "non-ancestor push before fails rather than selecting a convenient baseline",
  (f, select) => {
    git(f.root, "checkout", "--quiet", f.migration.base);
    f.put("README.md", "divergent\n");
    const head = f.commit("divergent head");
    assert.throws(() => select({ ...f.context, head }), /merge-base/);
  },
);
selectionTest(
  "unavailable default ref and inconsistent default pack state fail explicitly",
  (f, select) => {
    assert.throws(
      () =>
        select({
          ...f.context,
          fetchDefault: () => {
            throw new Error("fetch failed");
          },
        }),
      /fetch failed/,
    );
    git(f.root, "checkout", "--quiet", f.migration.base);
    f.put("scripts/check-query-pack.mjs", "// without registry\n");
    const partial = f.commit("partial default pack");
    assert.throws(() => select({ ...f.context, fetchDefault: () => partial }), /Inconsistent/);
  },
);
selectionTest(
  "unreviewed default advance cannot reuse the fixed introduction baseline",
  (f, select) => {
    git(f.root, "checkout", "--quiet", f.migration.base);
    f.put("README.md", "default advance\n");
    const target = f.commit("advanced default without pack");
    assert.throws(() => select({ ...f.context, fetchDefault: () => target }), /fixed base/);
  },
);
selectionTest(
  "unreviewed manifest entries and missing reviewed ancestry cannot trigger migration",
  (f, select) => {
    f.manifest.entries[0].reason = "unreviewed change";
    f.put("test/query-pack/approvals.json", JSON.stringify(f.manifest));
    const head = f.commit("changed approvals");
    assert.throws(() => select({ ...f.context, head }), /reviewed exact approvals/);
    assert.throws(
      () =>
        selectPackComparison(f.root, f.context, { ...f.migration, reviewedHead: "f".repeat(40) }),
      /merge-base/,
    );
  },
);
selectionTest("unknown events fail with a machine-readable selection report", (f, select) => {
  assert.throws(
    () => select({ ...f.context, eventName: "workflow_dispatch" }),
    (error) =>
      error.packSelection.exit_status === 2 && error.packSelection.authority === "not executed",
  );
  const event = join(f.root, "event.json");
  writeFileSync(event, "{}");
  const r = spawnSync(process.execPath, [resolve("scripts/cst-contract-ci.mjs")], {
    cwd: f.root,
    encoding: "utf8",
    shell: false,
    env: { ...process.env, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_EVENT_PATH: event },
  });
  assert.equal(r.status, 2);
  const report = JSON.parse(readFileSync(join(f.root, "build/query-pack-selection.json")));
  assert.equal(report.authority, "not executed");
  assert.match(report.error, /Unsupported event/);
});
