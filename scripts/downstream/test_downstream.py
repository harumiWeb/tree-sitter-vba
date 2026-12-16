"""Offline checks. Fixture byte offsets are independent of generator output."""

import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import run
from run import check_cli, check_raw, control, LOOP
from metrics import diff, evaluate, union
from inputs import describe, fingerprint, check_identity
from pathlib import Path
import tempfile


# Two same-named calls owned by different declarations, then an opaque call.
def node(depth, kind, start, end, children=0, field="", missing=0):
    return f"N\t{depth}\t{kind}\t{start}\t{end}\t0\t{start}\t0\t{end}\t{field}\t1\t{missing}\t{children}\n"


TREE = (
    node(0, "source_file", 0, 13, 3)
    + node(1, "sub_declaration", 0, 5, 1)
    + node(2, "call_statement", 1, 4, 1)
    + node(3, "identifier", 1, 2, field="callee")
    + node(1, "sub_declaration", 5, 10, 1)
    + node(2, "call_statement", 6, 9, 1)
    + node(3, "identifier", 6, 7, field="callee")
    + node(1, "call_statement", 11, 13)
)


def match(site, callee, role="callee"):
    return f"M\t2\t0\t2\nC\tcall.{role}\t{callee}\nC\tcall.site\t{site}\n"


A, B, O = match(2, 3), match(5, 6), match(7, 7, "opaque")


def calls(groups, tree=TREE):
    return evaluate((tree + groups + "END\t8\t15\n").encode(), b" F()  F()  ??")


class Checks(unittest.TestCase):
    def test_native_points_and_flags(self):
        # Leading BOM and space, then a four-byte character, CRLF and a legacy byte.
        source = b"\xef\xbb\xbf \xf0\x9f\x8c\x8a\r\n\xff"
        root = "N\t0\tsource_file\t4\t11\t0\t4\t1\t1\t\t1\t0\t1\n"
        eof = "N\t1\tidentifier\t11\t11\t1\t1\t1\t1\t\t1\t1\t0\n"
        stream = root + eof + "END\t2\t15\n"
        self.assertEqual(evaluate(stream.encode(), source)["missing_count"], 1)
        empty = node(0, "source_file", 0, 0) + "END\t1\t15\n"
        self.assertEqual(evaluate(empty.encode(), b"")["both_free"], 1)
        with self.assertRaises(ValueError):
            evaluate(empty.encode(), b"Call X()")
        for line, column, value in [
            (0, 5, "-1"),
            (0, 6, "3"),
            (0, 7, "0"),
            (0, 8, "2"),
            (0, 10, "2"),
            (1, 11, "-1"),
            (1, 6, "0"),
            (1, 3, "10"),
        ]:
            with self.subTest(line=line, column=column, value=value):
                rows = stream.splitlines()
                parts = rows[line].split("\t")
                parts[column] = value
                rows[line] = "\t".join(parts)
                with self.assertRaises(ValueError):
                    evaluate("\n".join(rows).encode(), source)
        # The start point is correct, but a MISSING node cannot consume a byte.
        with self.assertRaises(ValueError):
            evaluate(stream.replace("11\t11\t1\t1", "10\t11\t1\t0").encode(), source)

    def test_historical_control_query_disagreement(self):
        owner = ("sub_declaration", 0, 75)
        row = dict(
            corpus="control",
            path="loop.bas",
            both_free=1,
            query_mismatch=0,
            whole_condition=True,
            cst="fixture",
            procedures=[],
            error_ranges=[],
            missing_ranges=[],
            calls=[
                (("call_statement", 13, 17), ("identifier", 13, 17), owner, False),
                (("call_statement", 48, 67), ("identifier", 53, 64), owner, False),
            ],
        )
        old = dict(
            row,
            ref="old",
            whole_condition=False,
            calls=row["calls"]
            + [(("call_statement", 41, 47), ("identifier", 41, 47), owner, False)],
        )
        for mismatch in (0, 1):
            with tempfile.TemporaryDirectory() as tmp, patch(
                "run.verify", return_value=[]
            ), patch("run.build", return_value=["old", "new"]), patch(
                "run.ProcessPoolExecutor"
            ) as pool:
                out = Path(tmp)
                args = SimpleNamespace(
                    out=out,
                    main=out,
                    examples=out,
                    vbccr=out,
                    vbcorlib=out,
                    timeout=1,
                    jobs=1,
                )
                pool.return_value.__enter__.return_value.map.return_value = [
                    [dict(old, query_mismatch=mismatch), dict(row, ref="new")]
                ]
                if mismatch:
                    with self.assertRaisesRegex(ValueError, "grouped query"):
                        run.compare(args)
                else:
                    run.compare(args)
                report = json.loads((out / "summary.json").read_text())
                self.assertEqual(report["totals"], {"old": {}, "new": {}})
                self.assertTrue(report["controls"]["old"]["false_negate"])
                self.assertEqual(len(report["failures"]), mismatch)

    def test_union_and_missing(self):
        self.assertEqual(union([(2, 6), (1, 4), (2, 3), (8, 9), (8, 9)]), 6)
        raw = (
            node(0, "source_file", 0, 3, 1)
            + node(1, "identifier", 1, 1, missing=1)
            + "END\t2\t15\n"
        )
        row = evaluate(raw.encode(), b"abc")
        self.assertEqual(
            (
                row["error_free"],
                row["missing_free"],
                row["both_free"],
                row["error_union_bytes"],
            ),
            (1, 0, 0, 0),
        )

    def test_groups(self):
        row = calls(B + O + A)
        self.assertEqual(
            (row["structured_callee"], row["opaque"], row["query_mismatch"]), (2, 1, 0)
        )
        self.assertEqual([x[2][1:3] for x in row["calls"]], [(0, 5), (5, 10), ()])
        for mutated in [
            match(3, 3) + B + O,
            match(5, 3) + match(2, 6) + O,
            A + A + O,
            A + B,
            A + B + O + O,
            A + B + match(7, 7),
        ]:
            self.assertEqual(calls(mutated)["query_mismatch"], 1, mutated)
        moved = calls(
            A + B + O, TREE.replace("sub_declaration", "function_declaration", 1)
        )
        self.assertEqual(len(diff(row, moved)["owner_changes"]), 1)

    def test_incomplete(self):
        for bad in [
            TREE,
            TREE + "END\t8\t14\n",
            TREE + "END\t7\t15\n",
            TREE + "M\t2\t0\t1\nEND\t8\t15\n",
        ]:
            with self.assertRaises(ValueError):
                evaluate(bad.encode(), b"x" * 13)

    def test_cli_abi(self):
        check_cli("tree-sitter 0.25.10")
        for bad in ["tree-sitter 0.25.100", "tree-sitter 0.26.9", ""]:
            with self.assertRaises(ValueError):
                check_cli(bad)
        for bad in [
            b"#define LANGUAGE_VERSION 14",
            b"#define LANGUAGE_VERSION 15\n/* VBA table layout */",
        ]:
            with self.assertRaises(ValueError):
                check_raw(bad)

    def test_input_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "x"
            p.write_bytes(b"\xef\xbb\xbf\xff\r\n\r")
            info = describe(p)
            self.assertEqual(
                (info["valid_utf8"], info["bom"], info["crlf"], info["bare_cr"]),
                (False, "efbbbf", 1, 1),
            )
            p.write_bytes(b"\xef\xbb\xbf\xfe\r\n\r")
            with self.assertRaisesRegex(ValueError, "snapshot mismatch"):
                check_identity(fingerprint([info]), fingerprint([describe(p)]))

    def test_clean_false_call(self):
        owner = ("sub_declaration", 0, len(LOOP.rstrip()))
        row = dict(
            whole_condition=True,
            both_free=1,
            query_mismatch=0,
            calls=[
                (("call_statement", 13, 17), ("identifier", 13, 17), owner, False),
                (("call_statement", 48, 67), ("identifier", 53, 64), owner, False),
            ],
        )
        self.assertTrue(control(row)["exact"])
        row["calls"].append(
            (("call_statement", 41, 47), ("identifier", 41, 47), owner, False)
        )
        self.assertEqual(
            control(row), dict(whole_condition=True, false_negate=True, exact=False)
        )


if __name__ == "__main__":
    unittest.main()
