# Downstream compatibility benchmark

Use this manual Linux benchmark to compare **trusted** Git commits or tags with
the shared VBA grammar layout. It loads grammar JavaScript and compiles C.
Network isolation during generation does not sandbox untrusted code. Use a
separate machine or disposable environment as appropriate. The regular test
suite already covers RHS Not, recovery, COM metadata, resource offsets,
conditional attributes and grouped calls. This larger experiment stays local.

## Prepare once

Install Python 3.12, GCC, Git, Node (tested with 22.16.0), util-linux with
unprivileged user/network namespaces enabled and the standalone Linux
tree-sitter CLI 0.25.10. Verify the executable against its trusted distribution
and record the digest (tested x86-64 SHA-256
`de21a99ed95e683526b26eee456e12352752487daed0d20afc85157212ab8e3d`).
No Python dependencies are required. Allow several GB of disk per run.
Fetch the commits to compare in a local tree-sitter-vba clone. The harness
uses Git blobs, ignoring changes in that clone's working tree.

Use fresh source archives of the four repositories listed in snapshots.json.
The following optional preparation step uses the public GitHub archive service
and trusted pinned commits. Run from the root with a new absolute DATA path.

```sh
export DATA="$HOME/vba-comparison-sources"
python3 - <<'PY'
import json, os, pathlib, tarfile, urllib.request
root = pathlib.Path(os.environ["DATA"])
root.mkdir()
for name, (repo, sha) in json.load(open("scripts/downstream/snapshots.json"))["sources"].items():
    path = root / (name + ".tgz")
    urllib.request.urlretrieve(f"https://codeload.github.com/{repo}/tar.gz/{sha}", path)
    with tarfile.open(path) as archive:
        folder = archive.getmembers()[0].name.split("/")[0]
        archive.extractall(root, filter="data")
    (root / folder).rename(root / name)
PY
```

The lock binds the selected relative paths and original bytes, license files
and complete vendored runtime contents, independent of archive compression.
It covers all .bas/.cls/.frm/.ctl in VBCorLib (655) and VBCCR (161), and
.bas/.cls/.frm under the fixed examples tree (481), excluding .xlflow, build
and broken path segments. The two external corpora use MIT licenses. Consult
LICENSE and THIRD_PARTY_LICENSE.md for examples and the pinned downstream
THIRD_PARTY.md and runtime LICENSE for runtime provenance. Keep inputs, derived
data and binaries local. Inspect the source licenses before redistributing.
Review any change to the selection, licenses and lock together.

## Measure offline

Set CLI to the executable path, and OUT to a directory that does not exist.
Leave DATA outside OUT. Only the first and last revisions are required.

```sh
python3 -B scripts/downstream/test_downstream.py
python3 -B scripts/downstream/run.py --repo . --cli "$CLI" --out "$OUT" \
  --vbcorlib "$DATA/vbcorlib" --vbccr "$DATA/vbccr" \
  --examples "$DATA/examples" --main "$DATA/main" \
  --runs 2 --jobs 2 --timeout 60 v0.14.5 v0.17.0 HEAD
```

Each revision must supply tree-sitter.json, common/define-grammar.js and
both dialect grammar.js entry points. Use `--query-ref REF` to choose a common
tags/symbols/calls pack if the last revision lacks one. The independent
projection follows the current [Query contract](../../docs/specs/code-intelligence-queries.md).
Review changes to selectors before comparing a different contract. No old
checkout needs these benchmark scripts. Each run starts in a separate
directory and invokes `unshare -Urn -- tree-sitter generate --abi 15 --output vba/src vba/grammar.js`.
At least two identical generations are required. The C probe uses one pinned
runtime object for every raw parser. Neither the 0.26.9 compactor nor Go or
Wasm outputs participate. Jobs parallelize file analysis only. Timeout is per
native invocation in seconds. Command elapsed times include startup and
are descriptive, not a controlled latency benchmark.

## Interpret the output

- Check exit status and status.json first. Missing status means incomplete.
  Failure includes an invalid input identity, CLI/ABI/build/run error,
  timeout, signal, malformed probe output, exhausted query limit, a grouped
  discrepancy on **any** revision or input (including loop controls), a newly
  unclean file from first to last, or incorrect loop syntax on the last revision.
  Historical syntax errors such as the clean-tree false Negate in v0.17.0
  remain visible. Controls stay outside corpus totals. Native node points
  must match the original bytes, including the root end at EOF. Only LF resets
  the byte column. Flags are binary and missing nodes have zero width.
  A completed measurement still requires review of
  every unexplained structural change, including recovery in already broken files.
- sources.json, inputs.json, environment.json, commands.jsonl and builds.json
  record SHA-256 identities, full commits, command lines and direct C bytes.
  LF includes CRLF. Invalid UTF-8 is retained unchanged. All source offsets
  are zero-based bytes, end-exclusive, with zero-based rows and byte columns.
- summary.json and per-file.csv count ERROR, MISSING and their absence separately.
  Union merges overlapping ERROR byte intervals. Procedures count ordinary
  Sub/Function/Property and conditional wrappers without an ERROR ancestor.
  Calls count statement callee or expression function fields, including recovery.
  A fieldless statement is opaque. per-file.jsonl records site, callee,
  containing procedure and recovery flag. Each position key contains type,
  byte bounds, start point and end point. Empty keys denote absence.
- diffs.jsonl compares adjacent revisions with multiplicity. Each gzip TSV under
  evidence is keyed by input and revision index, starting at zero. The loop
  control follows the corpus. N rows store preorder depth, type, byte bounds,
  points, field, named/missing flags and child count. M rows identify query
  (tags, symbols, calls), pattern and group size. C rows identify capture and
  exact preorder node index. Match and capture order are ignored when comparing
  multisets, preserving duplicates and coextensive nodes.
- This measures syntax candidates. Check an actual downstream extractor and
  its sanitizer suites separately before recommending a migration. It does
  not assess resolved graph edges, compiler acceptance or runtime semantics.
