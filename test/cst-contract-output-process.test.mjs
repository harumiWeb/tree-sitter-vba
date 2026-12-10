import test from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { git } from "../scripts/cst-contract-diff.mjs";

test("real checker process rejects injected stdout and emits machine exit2 diagnostics", () => {
  const root = resolve(import.meta.dirname, "..");
  const scratch = mkdtempSync(
    join(process.platform === "win32" ? "C:/temp" : tmpdir(), "cst-output-process-"),
  );
  try {
    const repo = join(scratch, "repo");
    mkdirSync(repo);
    const files = [
      "common/define-grammar.js",
      "vba/grammar.js",
      "vb6/grammar.js",
      "vb6/src/scanner.c",
      "vba/src/node-types.json",
      "vb6/src/node-types.json",
      "scripts/run-tree-sitter.mjs",
      "scripts/compact-vba-parser.mjs",
      "tree-sitter.json",
      "package.json",
      "pnpm-lock.yaml",
      "queries/highlights.scm",
      "queries/highlights-vb6.scm",
      "queries/folds.scm",
      "queries/tags.scm",
      "test/contracts/cases.json",
      ...["normal", "opaque", "recovery"].map((n) => `test/contracts/fixtures/${n}.bas`),
    ];
    for (const file of files) {
      const target = join(repo, file);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(root, file), target);
    }
    // Exercise the review counterexample and related display representations
    // through the real main entrypoint, both dialects, and machine report.
    const controls = Array.from({ length: 32 }, (_, n) => n)
      .filter((n) => ![0, 10, 13].includes(n))
      .concat(127)
      .map((n) => String.fromCharCode(n));
    const literals = [
      "(",
      'quote "inside"',
      "`",
      "\\",
      '\\`"\\\\',
      "日本😀\u0085\u2028\u2029",
      "ERROR MISSING",
      "\x1b[31m",
      ...controls,
    ].map((value) => '"' + value.replaceAll('"', '""') + '"');
    const normalPath = join(repo, "test/contracts/fixtures/normal.bas");
    const normal = readFileSync(normalPath, "utf8")
      .replace("End Sub", `    Debug.Print ${literals.join(" & ")}\nEnd Sub`)
      .replaceAll(/\r?\n/g, "\r\n");
    writeFileSync(normalPath, normal);
    const casesPath = join(repo, "test/contracts/cases.json"),
      cases = JSON.parse(readFileSync(casesPath));
    for (const dialect of ["vba", "vb6"])
      cases
        .find((c) => c.id === "normal")
        .expected[dialect].calls.push({ text: "Debug.Print", reason: "syntactic-call-unbound" });
    writeFileSync(casesPath, JSON.stringify(cases, null, 2) + "\n");
    writeFileSync(
      join(repo, "test/contracts/approvals.json"),
      JSON.stringify({ base: null, input_digest: null, entries: [] }),
    );
    symlinkSync(
      join(root, "node_modules"),
      join(repo, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    git(repo, "init", "--quiet");
    git(repo, "config", "core.autocrlf", "false");
    git(repo, "config", "core.hooksPath", join(scratch, "no-hooks"));
    git(repo, "add", "--", ...files, "test/contracts/approvals.json");
    git(
      repo,
      "-c",
      "user.name=Output parser test",
      "-c",
      "user.email=parser@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "fixed fixture baseline",
    );
    const sha = git(repo, "rev-parse", "HEAD").trim();
    const preload = join(scratch, "inject.mjs");
    writeFileSync(
      preload,
      `import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
const original=cp.spawnSync;
cp.spawnSync=function(command,args,options){ const r=original(command,args,options); if(r.status===0 && args?.[1]===process.env.CST_STDOUT_INJECTION && typeof r.stdout==='string') r.stdout+='unexpected-output-row\\n'; return r; };
syncBuiltinESMExports();
`,
    );
    const proofs = [];
    for (const mode of ["none", "parse", "query"]) {
      const reportPath = join(scratch, `${mode}.json`);
      const p = spawnSync(
        process.execPath,
        [
          "--import",
          pathToFileURL(preload).href,
          process.env.CST_CHECKER_UNDER_TEST ?? join(root, "scripts/check-cst-contract.mjs"),
          "--repo",
          repo,
          "--base",
          sha,
          "--head",
          sha,
          "--report",
          reportPath,
          "--scratch",
          scratch,
        ],
        { encoding: "utf8", shell: false, env: { ...process.env, CST_STDOUT_INJECTION: mode } },
      );
      assert.ifError(p.error);
      assert.ok(
        existsSync(reportPath),
        `checker produced no machine report: ${p.status}\n${p.stderr}\n${p.stdout}`,
      );
      const report = JSON.parse(readFileSync(reportPath));
      proofs.push({
        mode,
        status: p.status,
        report_status: report.exit_status,
        error: report.error,
      });
      if (mode === "none") assert.deepEqual(report.diffs, []);
    }
    console.log("OUTPUT_PROCESS_PROOF " + JSON.stringify(proofs));
    for (const proof of proofs) {
      const expected = proof.mode === "none" ? 0 : 2;
      assert.equal(proof.status, expected, JSON.stringify(proofs));
      assert.equal(proof.report_status, expected);
      if (proof.mode !== "none")
        assert.match(proof.error, /Unsupported CLI .*unexpected-output-row/);
    }
  } finally {
    assert(
      resolve(scratch).startsWith(
        join(resolve(process.platform === "win32" ? "C:/temp" : tmpdir()), "cst-output-process-"),
      ),
    );
    rmSync(scratch, { recursive: true, force: true });
  }
});
