import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { blob, git } from "./cst-contract-diff.mjs";
export function runPackCI(root, base, head) {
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
