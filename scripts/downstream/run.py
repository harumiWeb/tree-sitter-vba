"""Compare trusted shared-layout revisions using the native ABI 15 runtime."""

import argparse, collections, csv, gzip, json, platform, re, shutil, subprocess, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from inputs import HERE, digest, runtime, verify
from metrics import evaluate, diff, parse

GRAMMAR = [
    "tree-sitter.json",
    "common/define-grammar.js",
    "vba/grammar.js",
    "vb6/grammar.js",
]
QUERIES = ["queries/" + q + ".scm" for q in ("tags", "symbols", "calls")]
LOOP = b"Sub Run()\nDo\nDoIt\nLoop While Found = Not Negate\nCall AfterTarget(7)\nEnd Sub\n"


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=True, indent=2) + "\n")


def check_cli(version):
    if not re.fullmatch(r"tree-sitter 0\.25\.10(?: \([0-9a-f]+\))?", version):
        raise ValueError("need Tree-sitter CLI 0.25.10")


def check_raw(b):
    if (
        not re.search(rb"^#define LANGUAGE_VERSION 15$", b, re.M)
        or b"VBA table layout" in b
    ):
        raise ValueError("expected raw ABI 15")


def command(out, work, *args, timeout=300, blob=None):
    args = list(map(str, args))
    record = dict(argv=args, cwd=str(work), start=time.time(), timeout=timeout)
    try:
        p = subprocess.run(args, cwd=work, capture_output=True, timeout=timeout)
        record.update(
            exit=p.returncode,
            stderr=p.stderr.decode(errors="replace"),
            stdout=p.stdout.decode(errors="replace") if blob is None else str(blob),
        )
        if blob is not None and p.returncode == 0:
            blob.write_bytes(p.stdout)
    except subprocess.TimeoutExpired:
        record.update(failure="timeout")
        raise
    except OSError as e:
        record.update(failure=str(e))
        raise
    finally:
        record["elapsed"] = time.time() - record["start"]
        with (out / "commands.jsonl").open("a") as f:
            print(json.dumps(record), file=f)
    p.check_returncode()
    return p.stdout.decode().strip() if blob is None else None


def build(a, roots):
    out = a.out

    def git(*args):
        return command(out, out, "git", "-C", a.repo, *args)

    refs = [
        git("rev-parse", "--verify", "--end-of-options", x + "^{commit}")
        for x in a.refs
    ]
    if len(set(refs)) != len(refs) or len(refs) < 2:
        raise ValueError("need distinct commits")

    def export(ref, d, files):
        d.mkdir()
        for name in files:
            path = d / name
            path.parent.mkdir(exist_ok=True, parents=True)
            command(
                out,
                out,
                "git",
                "-C",
                a.repo,
                "cat-file",
                "blob",
                ref + ":" + name,
                blob=path,
            )
        return {name: digest((d / name).read_bytes()) for name in files}

    tools = {}
    for exe in [a.cli, "node", "git", "unshare", "gcc"]:
        path = Path(shutil.which(str(exe)) or str(exe)).resolve(strict=True)
        tools[str(exe)] = dict(
            path=str(path),
            sha256=digest(path.read_bytes()),
            version=command(out, out, path, "--version"),
        )
    save(
        out / "environment.json",
        dict(
            platform=platform.platform(),
            python=platform.python_version(),
            tools=tools,
            refs=refs,
            probe=digest((HERE / "probe.c").read_bytes()),
        ),
    )
    check_cli(tools[str(a.cli)]["version"])
    rt = runtime(roots["main"])
    cc = ["gcc", "-std=c11", "-O2", "-I", rt / "include"]
    obj = out / "runtime.o"
    command(
        out,
        out,
        *cc,
        "-D_DEFAULT_SOURCE",
        "-D_GNU_SOURCE",
        "-fPIC",
        "-I",
        rt / "src",
        "-c",
        rt / "src/lib.c",
        "-o",
        obj,
    )
    query_ref = (
        git("rev-parse", "--verify", "--end-of-options", a.query_ref + "^{commit}")
        if a.query_ref
        else refs[-1]
    )
    queries = export(query_ref, out / "fixed", QUERIES)
    builds = []
    for idx, ref in enumerate(refs):
        runs = []
        for i in range(a.runs):
            d = out / f"build-{idx}-{i}"
            closure = export(ref, d, GRAMMAR)
            command(
                out,
                d,
                "unshare",
                "-Urn",
                "--",
                a.cli,
                "generate",
                "--abi",
                "15",
                "--output",
                "vba/src",
                "vba/grammar.js",
            )
            src = d / "vba/src"
            b = (src / "parser.c").read_bytes()
            check_raw(b)
            runs.append(
                dict(
                    bytes=len(b),
                    sha256=digest(b),
                    closure=closure,
                    schema=digest((src / "node-types.json").read_bytes()),
                    header=digest((src / "tree_sitter/parser.h").read_bytes()),
                )
            )
        exe = out / f"probe-{idx}"
        info = dict(
            ref=ref,
            runs=runs,
            abi=15,
            query_ref=query_ref,
            queries=queries,
            runtime=digest(obj.read_bytes()),
        )
        builds.append(info)
        save(out / "builds.json", builds)
        if any(r != runs[0] for r in runs):
            raise ValueError("non-reproducible generation")
        command(
            out, out, *cc, "-I", src, HERE / "probe.c", src / "parser.c", obj, "-o", exe
        )
        info.update(binary=digest(exe.read_bytes()))
        save(out / "builds.json", builds)
    return refs


def observe(job):
    out, index, item, path, refs, timeout = job
    source = path.read_bytes()
    if digest(source) != item["sha256"]:
        raise ValueError("source changed")
    results = []
    for i, ref in enumerate(refs):
        cmd = list(
            map(str, [out / f"probe-{i}", path, *[out / "fixed" / q for q in QUERIES]])
        )
        meta = dict(
            ref=ref,
            corpus=item["corpus"],
            path=item["path"],
            sha256=item["sha256"],
            argv=cmd,
            start=time.time(),
            timeout=timeout,
        )
        prefix = out / "evidence" / f"{index}-{i}"
        try:
            p = subprocess.run(cmd, cwd=out, capture_output=True, timeout=timeout)
            meta.update(
                exit=p.returncode,
                stderr=p.stderr.decode(errors="replace"),
                elapsed=time.time() - meta["start"],
            )
            if p.returncode or p.stderr:
                meta.update(failure="crash" if p.returncode < 0 else "probe")
            else:
                with gzip.open(str(prefix) + ".tsv.gz", "wb", compresslevel=1) as f:
                    f.write(p.stdout)
                meta.update(evaluate(p.stdout, source))
                if item["corpus"] == "control":
                    nodes, _ = parse(p.stdout, source)
                    meta["whole_condition"] = any(
                        n["type"] == "comparison_expression"
                        and n["field"] == "condition"
                        and source[n["s"] : n["e"]] == b"Found = Not Negate"
                        and any(
                            nodes[j]["field"] == "right"
                            and nodes[j]["type"] == "unary_expression"
                            and source[nodes[j]["s"] : nodes[j]["e"]] == b"Not Negate"
                            for j in n["children"]
                        )
                        for n in nodes
                    )
        except subprocess.TimeoutExpired:
            meta.update(failure="timeout")
        except (ValueError, OSError) as err:
            meta.update(failure=str(err))
        if digest(path.read_bytes()) != item["sha256"]:
            meta.update(failure="source changed")
        if "failure" in meta:
            save(Path(str(prefix) + ".failure.json"), meta)
        results.append(meta)
    return results


def control(row):
    def span(word):
        start = LOOP.index(word)
        return start, start + len(word)

    expected = collections.Counter(
        [
            (span(b"DoIt"), span(b"DoIt")),
            (span(b"Call AfterTarget(7)"), span(b"AfterTarget")),
        ]
    )
    actual = collections.Counter((s[1:3], c[1:3]) for s, c, owner, bad in row["calls"])
    return dict(
        false_negate=any(c == span(b"Negate") for s, c in actual),
        whole_condition=row["whole_condition"],
        exact=actual == expected
        and row["whole_condition"]
        and bool(row["both_free"])
        and not row["query_mismatch"]
        and all(
            owner[:3] == ("sub_declaration", 0, len(LOOP.rstrip())) and not bad
            for s, c, owner, bad in row["calls"]
        ),
    )


def compare(a):
    roots = {
        k: getattr(a, k).resolve() for k in ["vbcorlib", "vbccr", "examples", "main"]
    }
    out = a.out
    items = verify(roots, out)
    refs = build(a, roots)
    (out / "evidence").mkdir()
    paths = [
        roots[v["corpus"]]
        / ("examples" if v["corpus"] == "examples" else "")
        / v["path"]
        for v in items
    ]
    loop = out / "loop.bas"
    loop.write_bytes(LOOP)
    paths.append(loop)
    items.append(dict(corpus="control", path=loop.name, sha256=digest(LOOP)))
    totals = {ref: collections.defaultdict(collections.Counter) for ref in refs}
    failures = []
    new_recovery = []
    controls = {}
    jobs = [
        (out, i, item, path, refs, a.timeout)
        for i, (item, path) in enumerate(zip(items, paths, strict=True))
    ]
    with ProcessPoolExecutor(a.jobs) as pool, (out / "per-file.jsonl").open("w") as f, (
        out / "diffs.jsonl"
    ).open("w") as g, (out / "per-file.csv").open("w", newline="") as csvfile:
        writer = None
        for index, rows in enumerate(pool.map(observe, jobs)):
            for row in rows:
                print(json.dumps(row), file=f)
                if "failure" in row:
                    failures.append(row)
                    continue
                ref = row["ref"]
                if row["query_mismatch"]:
                    failures.append(
                        dict(
                            ref=ref,
                            corpus=row["corpus"],
                            path=row["path"],
                            failure="grouped query disagreement",
                        )
                    )
                if row["corpus"] == "control":
                    controls[ref] = control(row)
                    continue
                metrics = {
                    k: v
                    for k, v in row.items()
                    if type(v) == int and k not in ("timeout", "exit")
                }
                totals[ref][row["corpus"]].update(metrics, files=1)
                if writer is None:
                    writer = csv.writer(csvfile)
                    writer.writerow(["ref", "corpus", "path", "sha256", *metrics])
                writer.writerow(
                    [ref, row["corpus"], row["path"], row["sha256"], *metrics.values()]
                )
            if not any("failure" in x for x in rows):
                if rows[0]["both_free"] and not rows[-1]["both_free"]:
                    new_recovery.append([rows[0]["corpus"], rows[0]["path"]])
                for i in range(len(rows) - 1):
                    print(
                        json.dumps(
                            dict(
                                index=index,
                                path=rows[i]["path"],
                                corpus=rows[i]["corpus"],
                                before=refs[i],
                                after=refs[i + 1],
                                **diff(rows[i], rows[i + 1]),
                            )
                        ),
                        file=g,
                    )
            if index % 100 == 0:
                print(index, flush=True)
    save(
        out / "summary.json",
        dict(
            totals=totals,
            controls=controls,
            failures=failures,
            new_recovery=new_recovery,
        ),
    )
    if failures:
        raise ValueError(f"measurement failed: {failures[0]['failure']}")
    if new_recovery:
        raise ValueError("target lost previously clean inputs")
    if not controls[refs[-1]]["exact"]:
        raise ValueError("target loop regression")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ["repo", "cli", "out", "vbcorlib", "vbccr", "examples", "main"]:
        p.add_argument("--" + name, type=Path, required=True)
    p.add_argument("--jobs", type=int, default=2)
    p.add_argument(
        "--query-ref", help="fixed common Query pack source (defaults to last ref)"
    )
    p.add_argument("--timeout", type=int, default=60)
    p.add_argument("--runs", type=int, default=2)
    p.add_argument("refs", nargs="+")
    a = p.parse_args()
    if a.runs < 2 or min(a.jobs, a.timeout) < 1:
        p.error("need >=2 runs, positive jobs and timeout")
    a.out = a.out.absolute()
    a.repo = a.repo.absolute()
    a.cli = a.cli.absolute()
    a.out.mkdir(parents=True)
    try:
        compare(a)
    except Exception as e:
        save(a.out / "status.json", dict(status="failed", error=repr(e)))
        raise
    save(a.out / "status.json", dict(status="measured"))
