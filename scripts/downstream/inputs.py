"""Verify offline snapshots before invoking either grammar."""

import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def digest(b):
    return hashlib.sha256(b).hexdigest()


def fingerprint(values):
    return digest(json.dumps(values, sort_keys=True, separators=(",", ":")).encode())


def describe(path):
    b = path.read_bytes()
    try:
        b.decode("utf8")
        valid = True
    except UnicodeDecodeError:
        valid = False
    bom = next(
        (
            prefix.hex()
            for prefix in (b"\xef\xbb\xbf", b"\xff\xfe", b"\xfe\xff")
            if b.startswith(prefix)
        ),
        None,
    )
    return dict(
        sha256=digest(b),
        bytes=len(b),
        valid_utf8=valid,
        bom=bom,
        lf=b.count(b"\n"),
        crlf=b.count(b"\r\n"),
        bare_cr=b.count(b"\r") - b.count(b"\r\n"),
    )


def manifest(roots):
    files = []
    for key in ["vbcorlib", "vbccr", "examples"]:
        examples = key == "examples"
        root = roots[key] / "examples" if examples else roots[key]
        for p in sorted(root.rglob("*")):
            rel = p.relative_to(root)
            if not p.is_file() or p.suffix.lower() not in (
                (".bas", ".cls", ".frm")
                if examples
                else (".bas", ".cls", ".frm", ".ctl")
            ):
                continue
            if examples and {".xlflow", "build", "broken"}.intersection(rel.parts):
                continue
            files.append(dict(corpus=key, path=rel.as_posix(), **describe(p)))
    return files


def runtime(root):
    return root / "internal/cbm/vendored/ts_runtime"


def identities(roots, files):
    rt = runtime(roots["main"])
    licenses = {
        "vbcorlib": ["LICENSE"],
        "vbccr": ["LICENSE.md"],
        "examples": ["LICENSE", "THIRD_PARTY_LICENSE.md"],
        "main": ["THIRD_PARTY.md", "internal/cbm/vendored/ts_runtime/LICENSE"],
    }
    return dict(
        inputs=fingerprint(files),
        licenses={
            k: {f: digest((roots[k] / f).read_bytes()) for f in names}
            for k, names in licenses.items()
        },
        runtime=fingerprint(
            {
                p.relative_to(rt).as_posix(): digest(p.read_bytes())
                for p in rt.rglob("*")
                if p.is_file()
            }
        ),
    )


def check_identity(observed, expected):
    if observed != expected:
        raise ValueError("snapshot mismatch: input, license or runtime")


def verify(roots, out):
    lock = json.loads((HERE / "snapshots.json").read_text())
    files = manifest(roots)
    observed = identities(roots, files)
    (out / "inputs.json").write_text(json.dumps(files, indent=2))
    (out / "sources.json").write_text(
        json.dumps(
            dict(
                roots={k: str(v) for k, v in roots.items()},
                observed=observed,
                lock=lock,
            ),
            indent=2,
        )
    )
    check_identity(observed, lock["expected"])
    return files
