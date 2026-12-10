import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  candidates,
  captureMultiset,
  expectedCandidates,
  parseCLI,
  positionedNodes,
  compareObservations,
} from "../scripts/check-cst-contract.mjs";
import { json } from "../scripts/cst-contract-diff.mjs";

const root = resolve(import.meta.dirname, "..");
const cli = createRequire(import.meta.url).resolve("tree-sitter-cli/cli.js");
const cases = JSON.parse(readFileSync(join(root, "test/contracts/cases.json")));
const scratch = mkdtempSync(join(tmpdir(), "cst-runtime-"));
const observations = {};
test.after(() => rmSync(scratch, { recursive: true, force: true }));
function invoke(d, args) {
  const p = spawnSync(process.execPath, [cli, ...args], {
    cwd: join(root, d),
    encoding: "utf8",
    env: {
      ...process.env,
      NO_COLOR: "1",
      CC: "gcc",
      CXX: "g++",
      TREE_SITTER_LIBDIR: join(scratch, d),
    },
    shell: false,
  });
  assert.ifError(p.error);
  return p;
}
for (const d of ["vba", "vb6"])
  for (const fixture of cases)
    test(`${d}/${fixture.id}: real positioned CLI and all query captures`, () => {
      const path = join(root, fixture.path),
        source = readFileSync(path, "utf8");
      const cst = parseCLI(invoke(d, ["parse", "--cst", path]), fixture.recovery, source, path);
      const nodes = positionedNodes(cst, source);
      assert.equal(
        json(candidates(nodes, source)),
        json(expectedCandidates(source, fixture.expected[d])),
      );
      const captures = {};
      for (const kind of ["highlights", "folds", "tags"]) {
        const query = join(
          root,
          "queries",
          `${kind}${d === "vb6" && kind === "highlights" ? "-vb6" : ""}.scm`,
        );
        const p = invoke(d, ["query", query, path]);
        assert.equal(p.status, 0, p.stderr);
        captures[kind] = captureMultiset(p.stdout, source, nodes, path);
        assert.ok(
          captures[kind].length > 0,
          `${d}/${fixture.id}/${kind} must observe real captures`,
        );
      }
      observations[`${d}/${fixture.id}`] = { cst, captures };
      if (d === "vba" && fixture.id === "normal") {
        const original = readFileSync(join(root, "queries/highlights.scm"), "utf8");
        const query = join(scratch, "renamed.scm");
        writeFileSync(query, original.replaceAll("@function.call", "@function.invocation"));
        const renamed = invoke(d, ["query", query, path]);
        assert.equal(renamed.status, 0, renamed.stderr);
        const next = {
          ["vba/normal"]: {
            cst,
            captures: {
              ...captures,
              highlights: captureMultiset(renamed.stdout, source, nodes, path),
            },
          },
        };
        const diff = compareObservations({ "vba/normal": { cst, captures } }, next);
        assert.equal(diff.length, 1);
        assert.deepEqual(diff[0].path, ["vba/normal", "captures", "highlights"]);
        writeFileSync(query, "(definitely_unknown_node) @invalid");
        const invalid = invoke(d, ["query", query, path]);
        assert.notEqual(invalid.status, 0);
        assert.match(invalid.stderr, /Invalid node type/);
        assert.ok(
          compareObservations(
            { "vba/normal": { cst, captures } },
            { "vba/normal": { cst: cst.replace("callee:", "wrong_owner:"), captures } },
          ).length,
        );
        assert.ok(
          compareObservations(
            { "vba/normal": { cst, captures } },
            { "vba/normal": { cst: cst.replace("0:0", "0:1"), captures } },
          ).length,
        );
      }
    });

for (const d of ["vba", "vb6"])
  test(`${d}: real zero capture is a validated filename-only result`, () => {
    const path = join(scratch, `empty-${d}.bas`),
      query = join(scratch, `empty-${d}.scm`);
    const source = "Sub Empty()\r\nEnd Sub\r\n";
    writeFileSync(path, source);
    writeFileSync(query, "(number_literal) @n\n");
    const cst = parseCLI(invoke(d, ["parse", "--cst", path]), false, source, path);
    const p = invoke(d, ["query", query, path]);
    assert.equal(p.status, 0, p.stderr);
    assert.deepEqual(captureMultiset(p.stdout, source, positionedNodes(cst, source), path), []);
  });
