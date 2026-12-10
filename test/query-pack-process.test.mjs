import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const root = resolve(import.meta.dirname, "..");
test("fresh-user CLI configuration removes discovery warning without changing query output", () => {
  const temp = mkdtempSync(join(tmpdir(), "query-pack-config-"));
  const env = {
    ...process.env,
    HOME: temp,
    USERPROFILE: temp,
    APPDATA: temp,
    XDG_CONFIG_HOME: temp,
    TREE_SITTER_LIBDIR: join(temp, "libs"),
    NO_COLOR: "1",
    CC: "gcc",
    CXX: "g++",
  };
  const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
  const measure = (name) => {
    const path = join(temp, name + ".json");
    const result = spawnSync(
      process.execPath,
      [join(root, "test/query-pack/measure.mjs"), root, path],
      { encoding: "utf8", shell: false, env },
    );
    assert.ifError(result.error);
    return { result, report: JSON.parse(readFileSync(path)) };
  };
  const before = measure("unconfigured");
  assert.equal(before.result.status, 2);
  assert.equal(before.report.error, "Unexpected pack query stderr");
  const query = before.report.raw.find((r) => r.args[1] === "query");
  assert.equal(query.status, 0);
  assert.match(query.stderr, /You have not configured any parser directories/);
  const initialized = spawnSync(process.execPath, [cli, "init-config"], {
    encoding: "utf8",
    shell: false,
    env,
  });
  assert.ifError(initialized.error);
  assert.equal(initialized.status, 0, initialized.stderr);
  const after = measure("configured");
  assert.equal(after.result.status, 0, after.report.error);
  assert.equal(Object.keys(after.report.observations).length, 17);
  const sameQuery = after.report.raw.find((r) => r.args[1] === "query");
  assert.equal(sameQuery.stderr, "");
  assert.equal(sameQuery.stdout, query.stdout);
});
test("real grouped measurement process rejects unknown/empty/partial/corrupt/failed CLI results with exit2", () => {
  const temp = mkdtempSync(join(tmpdir(), "query-pack-injection-")),
    preload = join(temp, "inject.mjs");
  writeFileSync(
    preload,
    `import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
const original=cp.spawnSync;
cp.spawnSync=function(command,args,options){
  const r=original(command,args,options),mode=process.env.PACK_INJECT;
  if(args?.[1]==='query'&&r.status===0){
    if(mode==='unknown')r.stdout+='unknown row\\n';
    if(mode==='empty')r.stdout='';
    if(mode==='partial')r.stdout=r.stdout.split('\\n').filter(line=>!line.includes('symbol.name')).join('\\n');
    if(mode==='corrupt')r.stdout=r.stdout.replace(/end: \\(\\d+, \\d+\\)/,'end: (9999, 0)');
    if(mode==='failed')r.status=1;
    if(mode==='signal')r.signal='SIGTERM';
    if(mode==='warning')r.stderr='Query exceeded maximum number of in-progress captures!';
    if(mode==='boundary')r.stdout=args.at(-1)+'\\n';
    if(mode==='unknown-pattern')r.stdout=r.stdout.replace(/pattern: \\d+/,'pattern: 9999');
  }
  return r;
};syncBuiltinESMExports();\n`,
  );
  const matrix = [];
  for (const mode of [
    "none",
    "unknown",
    "empty",
    "partial",
    "corrupt",
    "failed",
    "signal",
    "warning",
    "boundary",
    "unknown-pattern",
  ]) {
    const reportPath = join(temp, mode + ".json");
    const r = spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(preload).href,
        join(root, "test/query-pack/measure.mjs"),
        root,
        reportPath,
      ],
      { encoding: "utf8", shell: false, env: { ...process.env, PACK_INJECT: mode } },
    );
    assert.ifError(r.error);
    const report = JSON.parse(readFileSync(reportPath));
    matrix.push({
      mode,
      status: r.status,
      report_status: report.exit_status,
      error: report.error ?? null,
    });
  }
  console.log("QUERY_PACK_PROCESS_MATRIX " + JSON.stringify(matrix));
  for (const row of matrix) {
    assert.equal(row.status, row.mode === "none" ? 0 : 2, JSON.stringify(row));
    assert.equal(row.status, row.report_status);
  }
});
