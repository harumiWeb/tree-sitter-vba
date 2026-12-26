// Maintainer-only independent public C API / Rust API traversal comparison.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(process.argv[2] || "build/rust-native");
mkdirSync(out, { recursive: true });
function run(cmd, args, capture = false) {
  console.log(`+ ${cmd} ${args.join(" ")}`);
  return execFileSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"] });
}
const metadata = JSON.parse(run("cargo", ["metadata", "--format-version=1", "--locked"], true));
const runtime = metadata.packages.find(p => p.name === "tree-sitter");
assert.ok(runtime);
const runtimeRoot = dirname(runtime.manifest_path);
const cc = process.env.RUST_NATIVE_CC || process.env.CC || "gcc";
const executable = join(out, process.platform === "win32" ? "observe-c.exe" : "observe-c");
run(cc, ["-std=c11", "-D_POSIX_C_SOURCE=200112L", "-D_DEFAULT_SOURCE", "-D_DARWIN_C_SOURCE", "-O0", "-I", join(runtimeRoot, "include"),
  "-I", join(runtimeRoot, "src"), "-I", join(root, "vba/src"), "-I", join(root, "vb6/src"),
  join(root, "test/rust-native/observe.c"), join(runtimeRoot, "src/lib.c"),
  join(root, "vba/src/parser.c"), join(root, "vb6/src/parser.c"), join(root, "vb6/src/scanner.c"), "-o", executable]);
run("cargo", ["build", "--locked", "--example", "observe"]);
const rust = join(metadata.target_directory, "debug", process.platform === "win32" ? "examples/observe.exe" : "examples/observe");
const cases = [
  ["normal", "Attribute VB_Name = \"FakeCall()\"\r\n' Ghost()\r\nSub Demo()\r\n  Call Work()\r\nEnd Sub\r\n", ["vba", "vb6"]],
  ["unicode", "' 日本語 😀\r\nSub Test()\r\n  Call Work(\"日本語\")\r\nEnd Sub\r\n", ["vba", "vb6"]],
  ["conditional", "#If Win64 Then\nSub First()\n#Else\nSub Second()\n#End If\n  Call Work()\nEnd Sub\n", ["vba", "vb6"]],
  ["vba-form", "VERSION 5.00\nBegin VB.UserForm Form1\n  Caption = \"Ghost()\"\nEnd\nAttribute VB_Name = \"Form1\"\nSub Demo()\n  Call Work()\nEnd Sub\n", ["vba"]],
  ["vb6-form", "VERSION 5.00\nBegin VB.Form Form1\n  Caption = \"Ghost()\"\nEnd\nAttribute VB_Name = \"Form1\"\nSub Demo()\nRetry:\n  Call obj.Work()\nEnd Sub\n", ["vb6"]],
  ["missing", "Sub Broken(\n", ["vba", "vb6"]],
  ["invalid", "Sub Demo()\n  Call obj.\nEnd Sub\n", ["vba", "vb6"]],
];
// Include the source-first contract and query-pack controls unchanged as well.
const sourceFixtures = ["test/contracts/fixtures/normal.bas", "test/contracts/fixtures/opaque.bas", "test/contracts/fixtures/recovery.bas",
  "test/query-pack/fixtures/calls.bas", "test/query-pack/fixtures/branches.bas", "test/query-pack/fixtures/negative.bas"];
for (const path of sourceFixtures) cases.push([path.replaceAll("/", "-"), readFileSync(join(root, path), "utf8"), ["vba", "vb6"]]);
const observations = [];
for (const [name, source, dialects] of cases) {
  const path = join(out, `${name}.bas`);
  writeFileSync(path, source);
  for (const dialect of dialects) {
    const native = run(executable, [dialect, path], true).replaceAll("\r\n", "\n");
    const binding = run(rust, [dialect, path], true).replaceAll("\r\n", "\n");
    writeFileSync(join(out, `${name}.${dialect}.c.tsv`), native);
    writeFileSync(join(out, `${name}.${dialect}.rust.tsv`), binding);
    assert.equal(binding, native, `${name}/${dialect}: full CST mismatch`);
    observations.push({ name, dialect, source_sha256: createHash("sha256").update(source).digest("hex"),
      nodes: native.trimEnd().split("\n").length, cst_sha256: createHash("sha256").update(native).digest("hex") });
  }
}
writeFileSync(join(out, "inventory.json"), JSON.stringify({ runtime: runtime.version, cc,
  format: "depth,field,type,named,extra,error,missing,has_error,start_byte,end_byte,start_row,start_column,end_row,end_column",
  observations }, null, 2) + "\n");
console.log(`C/Rust exact full-node parity: ${observations.length} observations`);
