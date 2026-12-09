import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Run the VBA corpus (vba/test/corpus) against the VB6 parser.
//
// The statement grammar is shared, so every VBA corpus case is a VB6 case too,
// except where the dialects diverge by design. Those cases are skipped by an
// input-content match and listed on stdout with the reason, so the skip list is
// itself the record of the CST delta between the two parsers.
//
// tree-sitter test only reads ./test/corpus, so the corpus files are copied to a
// temp grammar directory built around the generated vb6 parser.

const require = createRequire(import.meta.url);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cli = require.resolve("tree-sitter-cli/cli.js");
const env = { ...process.env, CC: "gcc", CXX: "g++" };

const divergences = [
  {
    // Designer-only COM references remain invalid inside procedures. VBA keeps
    // the second string in an expression_statement; VB6 includes it in ERROR.
    // Both dialects pin their own recovery in form_component_references.txt.
    reason:
      "component reference inside a procedure: recovery differs; both contain ERROR and no frm_object_reference",
    pattern: /\bSub[ \t]+\w+\(\)[ \t]*\r?\n[ \t]*Object[ \t]*=[ \t]*"[^"\r\n]*"[ \t]*;[ \t]*"/i,
  },
  {
    // Error-recovery shape on deliberately invalid input. The vb6 parse tables
    // differ (no LongPtr/LongLong/PtrSafe states) and recover from the same
    // invalid `Dim x() As Long, ReDim y(5)` through a different path; both
    // dialects still report an ERROR node, which is all the input can promise.
    reason: "error-recovery tree on invalid input differs between the two parse tables; both contain ERROR",
    pattern: /^\s*Dim\s+\w+\(\)\s+As\s+\w+,\s*ReDim\b/im,
  },
  {
    reason: "PtrSafe is VBA7-only; VB6 reports it as an error",
    pattern: /\bptrsafe\b/i,
  },
  {
    // As a type only: `longLong^ = 2^` names a variable and parses alike.
    reason: "LongPtr / LongLong are VBA7-only type keywords; VB6 lexes them as identifiers",
    pattern: /\bas\s+long(ptr|long)\b/i,
  },
  {
    reason: "DefLngPtr / DefLngLng are VBA7-only",
    pattern: /\bdeflng(ptr|lng)\b/i,
  },
  {
    reason: "VB6 renders the .frx offset as frm_blob_offset (bare hex), VBA keeps number_literal",
    pattern: /"\s*:\s*[0-9A-Fa-f]+\s*$/m,
  },
  {
    // The base cannot see the space before the dot and folds `Foo .Bar, x` (and the
    // `Foo a, , b, name:=v, name:=v` shape) into one opaque token; VB6's scanner
    // distinguishes a spaced dot, so these parse as a callee with real arguments.
    reason: "base emits an opaque _ambiguous_call_statement token; VB6 parses callee + arguments",
    pattern: /^\s*[A-Za-z_]\w*[ \t]+(\.[A-Za-z_]\w*[ \t]*,|[A-Za-z_]\w*[ \t]*,[ \t]*,[ \t]*\w+[ \t]*,[ \t]*\w+[ \t]*:=)/m,
  },
  {
    // Deliberately invalid input (`Foo; Bar`); VB6's split penalty on expression
    // statements changes the recovery tree. Both dialects still report ERROR.
    reason: "error-recovery tree on invalid `;` separators differs; both contain ERROR",
    pattern: /^\s*\w+;\s*\w+\s*$/m,
  },
  {
    // `x = "abc` with no closing quote. VB6 gives an assignment whose target is a
    // call-shaped expression a dynamic precedence bonus (see assignment_statement), and
    // that reshapes recovery here: the base folds the next line into the broken
    // assignment's right-hand side, VB6 closes the damage at the line end and
    // parses the next line on its own. Both contain ERROR.
    reason: "error-recovery tree on an unterminated string differs; both contain ERROR",
    pattern: /^(?:[^"\r\n]*"[^"\r\n]*")*[^"\r\n]*"[^"\r\n]*$/m,
  },
  {
    // `For i = 1 To 2: For j = 1 To 2: v = j: Next j: v = i: Next i`. The base pins a
    // CST in which the outer loop shares the inner `Next j` and `Next i` is a call
    // statement; VB6 reserves `Next` outside member access, so the outer loop gets
    // its own `Next i`.
    reason: "inline nested loops: VB6 reserves Next, so the outer loop closes at its own Next instead of calling Next",
    pattern: /:\s*Next\s+\w+\s*:\s*[^\r\n]*:\s*Next\s+\w+/i,
  },
  {
    // VB6 blocks require a separator after every statement and own it, so the
    // newline after the last statement of the last Case body sits in that body's
    // block, as it does in every other block. The base leaves it to select_statement
    // when there are several Case clauses (with one clause it already agrees), so
    // the test is: a Select with two or more Case lines whose last Case body is
    // not empty (an empty body has no newline to place).
    reason: "VB6 blocks own each statement's separator: the newline before End Select belongs to the last Case body",
    pattern: { test: selectWithSeveralCasesAndALastBody },
  },
  {
    // The base folds a ReDim line containing `).name(` into an opaque token that
    // runs to the last `)`; VB6 parses the declarators (redim_declarator).
    reason: "base emits an opaque _ambiguous_redim_statement token; VB6 parses the declarators",
    pattern: /\bReDim\b[^\r\n]*\)[.!][A-Za-z_]\w*\(/i,
  },
  {
    // `GoTo L:` at the end of a line, inline or not — the base folds the colon and
    // the newline into the goto_statement; in VB6 the colon ends the statement like
    // any other.
    reason: "VBA folds the colon and newline after a GoTo at the line end into goto_statement; VB6 treats the colon as a separator",
    pattern: /\bGoTo[ \t]+\w+[ \t]*:[ \t]*$/im,
  },
  {
    // `If a Then x = 1 ElseIf b Then y = 2` is not VB6 (a single-line If has no
    // ElseIf). The base keeps the suffix as a flat elseif_fragment after the If,
    // which needs a statement to follow another without a separator. VB6 requires
    // the separator and reports it MISSING before the ElseIf.
    reason: "invalid single-line If with an ElseIf suffix: the base keeps a flat fragment, VB6 reports the missing separator",
    pattern: /^[ \t]*If\b[^\r\n]*\bThen[ \t]+\S[^\r\n]*\bElseIf\b/im,
  },
  {
    // `Do: If c Then x = 1: Loop` — a single-line If runs to the end of the line,
    // so the Loop (or Next, End With) is part of its statement list and VB6 reports
    // "Loop without Do". The base ends the If at the colon and closes the loop;
    // VB6 lets the If take its trailing colons and reports the ERROR.
    reason: "single-line If inside an inline loop swallows the loop terminator; VB6 rejects it, the base closes the loop",
    pattern: /\bThen\b[^\r\n']*:[ \t]*(?:Loop|Next|Wend|End[ \t]+With)\b/i,
  },
  {
    // `Foo (x)`, with or without the blank, also reads as `Foo` with the argument
    // list `(x)` and as the callee `Foo(x)`. The base's tie-break gives the
    // call_expression for this input but the unparenthesized list for
    // `Foo (a = b)`; VB6 always takes the unparenthesized list with a parenthesized
    // argument, the shape `Foo (x), y` must have (see call_statement).
    reason: "bare `Foo (x)`: VB6 always takes the unparenthesized list with a parenthesized argument",
    pattern: /^[ \t]*[A-Za-z_]\w*[ \t]*\([A-Za-z_]\w*\)[ \t]*$/m,
  },
];

// A Select with two or more Case clauses whose last Case body is not empty, where
// the base and VB6 disagree on who owns the newline after that body (with one
// clause they agree). Blank and comment-only lines before End Select are walked
// over to find the last code line, and nested Selects keep their own Case count.
function selectWithSeveralCasesAndALastBody(input) {
  const lines = input.split(/\r?\n/);
  const caseLine = /^\s*(?:\d+\s+)?Case\b/i;
  const filler = /^\s*(?:(?:'|Rem\b).*)?$/i;
  const counts = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:\d+\s+)?Select\s+Case\b/i.test(lines[i])) counts.push(0);
    else if (caseLine.test(lines[i]) && counts.length > 0) counts[counts.length - 1]++;
    else if (/^\s*(?:\d+\s+)?End\s+Select\b/i.test(lines[i]) && counts.length > 0) {
      const cases = counts.pop();
      let j = i - 1;
      while (j >= 0 && filler.test(lines[j])) j--;
      const last = lines[j] ?? "";
      const bareCase = caseLine.test(last) && !/:\s*\S/.test(last);
      if (!bareCase && j >= 0 && cases >= 2) return true;
    }
  }
  return false;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".txt")) out.push(path);
  }
  return out;
}

// A corpus file is a sequence of cases: a line of '=', the name, a line of '=',
// the input, a line of '-', the expected tree. Attributes (:skip, :error, ...)
// may follow the name line.
function splitCases(text) {
  const lines = text.split(/\r?\n/);
  const cases = [];
  let i = 0;
  while (i < lines.length) {
    if (!/^=+$/.test(lines[i])) {
      i++;
      continue;
    }
    const start = i;
    i++;
    const name = lines[i++];
    while (i < lines.length && !/^=+$/.test(lines[i])) i++;
    i++;
    const inputStart = i;
    while (i < lines.length && !/^-+$/.test(lines[i])) i++;
    const input = lines.slice(inputStart, i).join("\n");
    i++;
    while (i < lines.length && !/^=+$/.test(lines[i])) i++;
    cases.push({ name, input, text: lines.slice(start, i).join("\n") });
  }
  return cases;
}

const corpusDir = join(repoRoot, "vba", "test", "corpus");
const work = mkdtempSync(join(tmpdir(), "vb-shared-corpus-"));
const outCorpus = join(work, "test", "corpus");
let kept = 0;
const skipped = [];

for (const file of walk(corpusDir)) {
  const cases = splitCases(readFileSync(file, "utf8"));
  for (const c of cases) {
    const hit = divergences.find((d) => d.pattern.test(c.input));
    if (hit) skipped.push({ file: relative(repoRoot, file), name: c.name, reason: hit.reason });
    else kept++;
  }
  // Copy the file verbatim so the runner sees exactly what vba/test/corpus holds;
  // skipped cases are excluded by name below rather than by rewriting the file.
  const target = join(outCorpus, relative(corpusDir, file));
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(file, target);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exclude = skipped.length > 0 ? ["-e", `^(${skipped.map((s) => escape(s.name)).join("|")})$`] : [];

// `tree-sitter test --lib-path` panics in CLI 0.26.9 when the working directory
// is not a grammar directory, so the temp dir is made into one: a single-grammar
// tree-sitter.json plus a copy of the generated vb6/src. Generate vb6 first.
cpSync(join(repoRoot, "vb6", "src"), join(work, "src"), { recursive: true });
writeFileSync(
  join(work, "tree-sitter.json"),
  JSON.stringify(
    {
      grammars: [{ name: "vb6", camelcase: "Vb6", scope: "source.vb6", path: ".", "file-types": ["bas", "cls", "frm", "ctl"] }],
      metadata: { version: "0.0.0", license: "MIT", description: "shared corpus runner" },
    },
    null,
    2,
  ),
);

console.log(`Shared corpus under vb6: running ${kept} cases, skipping ${skipped.length} by design:`);
for (const s of skipped) console.log(`  - ${s.file} :: ${s.name}  [${s.reason}]`);

const result = spawnSync(
  process.execPath,
  [cli, "test", ...exclude, ...process.argv.slice(2)],
  { cwd: work, stdio: "inherit", env },
);
rmSync(work, { recursive: true, force: true });
process.exit(result.status ?? 1);
