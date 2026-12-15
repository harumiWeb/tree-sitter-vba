"""Positioned CST and grouped native-query observations. Never resolve calls."""

import collections
from bisect import bisect_right
from inputs import digest

PROC = {
    "sub_declaration",
    "function_declaration",
    "property_get_declaration",
    "property_let_declaration",
    "property_set_declaration",
}
COND = {
    "conditional_sub_declaration",
    "conditional_function_declaration",
    "conditional_property_declaration",
}
CALL = {"call_statement", "call_expression"}
# Independent projections of the published tags, symbols and calls selectors.
TAG = {
    "sub_declaration": "function",
    "function_declaration": "function",
    "property_get_declaration": "method",
    "property_let_declaration": "method",
    "property_set_declaration": "method",
    "type_declaration": "type",
    "enum_declaration": "enum",
    "declare_sub_statement": "function",
    "declare_function_statement": "function",
    "label_statement": "label",
    "line_number_statement": "label",
    "variable_declarator": "var",
    "const_declarator": "constant",
    "conditional_sub_declaration": "function",
    "conditional_function_declaration": "function",
    "conditional_property_declaration": "method",
    "event_declaration": "method",
}
SYM = {
    "sub_declaration": "sub",
    "conditional_sub_declaration": "sub",
    "function_declaration": "function",
    "conditional_function_declaration": "function",
    "property_get_declaration": "property_get",
    "property_let_declaration": "property_let",
    "property_set_declaration": "property_set",
    "conditional_property_declaration": "property",
    "event_declaration": "event",
    "declare_sub_statement": "declare_sub",
    "declare_function_statement": "declare_function",
    "type_declaration": "type",
    "enum_declaration": "enum",
    "variable_declarator": "variable",
    "const_declarator": "constant",
    "parameter": "parameter",
}


def direct(nodes):
    groups = [[], [], []]

    def cap(name, n):
        return (name, n["index"])

    for n in nodes:
        children = [nodes[i] for i in n["children"]]
        if n["type"] in TAG:
            for c in children:
                field = "number" if n["type"] == "line_number_statement" else "name"
                allowed = (
                    {"identifier", "line_number_literal"}
                    if n["type"] == "label_statement"
                    else (
                        {"line_number_literal"}
                        if field == "number"
                        else (
                            {"identifier", "bang_identifier"}
                            if n["type"] == "conditional_function_declaration"
                            else {"identifier"}
                        )
                    )
                )
                if c["field"] == field and c["type"] in allowed:
                    groups[0].append(
                        tuple(
                            sorted(
                                [cap("name", c), cap("definition." + TAG[n["type"]], n)]
                            )
                        )
                    )
        if n["type"] in SYM:
            for ix, c in enumerate(children):
                allowed = (
                    {"identifier", "bang_identifier"}
                    if n["type"]
                    in {
                        "function_declaration",
                        "conditional_function_declaration",
                        "variable_declarator",
                        "const_declarator",
                        "parameter",
                    }
                    else {"identifier"}
                )
                if c["field"] != "name" or c["type"] not in allowed:
                    continue
                cc = [cap("symbol.name", c), cap("symbol." + SYM[n["type"]], n)]
                if n["type"] == "conditional_property_declaration":
                    prev = next(
                        (p for p in reversed(children[:ix]) if p["named"]), None
                    )
                    if not prev or prev["field"] != "accessor":
                        continue
                    cc.append(cap("symbol.accessor", prev))
                groups[1].append(tuple(sorted(cc)))
        if n["type"] in CALL:
            callee = next(
                (
                    c
                    for c in children
                    if c["field"]
                    == ("callee" if n["type"] == "call_statement" else "function")
                ),
                None,
            )
            if callee:
                groups[2].append(
                    tuple(sorted([cap("call.site", n), cap("call.callee", callee)]))
                )
            elif n["type"] == "call_statement":
                groups[2].append(
                    tuple(sorted([cap("call.site", n), cap("call.opaque", n)]))
                )
    return [collections.Counter(g) for g in groups]


def require(ok):
    if not ok:
        raise ValueError("incomplete or invalid native probe stream")


def parse(raw, source):
    # Tree-sitter counts byte columns, resetting only after LF.
    starts = [0] + [i + 1 for i, byte in enumerate(source) if byte == 10]

    def point(offset):
        row = bisect_right(starts, offset) - 1
        return row, offset - starts[row]

    rows = raw.decode().splitlines()
    nodes = []
    stack = []
    matches = [collections.Counter() for _ in range(3)]
    lines = iter(rows)
    for row in lines:
        p = row.split("\t")
        if p[0] == "N":
            require(not any(matches))
            _, depth, kind, s, e, r, c, er, ec, field, named, missing, children = p
            depth = int(depth)
            span = tuple(map(int, (s, e, r, c, er, ec)))
            start, end = span[:2]
            require(
                depth >= 0
                and depth <= len(stack)
                and (depth > 0 or not nodes)
                and 0 <= start <= end <= len(source)
                and (depth > 0 or end == len(source))
                and span[2:4] == point(start)
                and span[4:] == point(end)
                and named in ("0", "1")
                and missing in ("0", "1")
                and (missing == "0" or start == end)
            )
            del stack[depth:]
            parent = stack[-1] if stack else None
            idx = len(nodes)
            node = dict(
                index=idx,
                type=kind,
                field=field,
                s=start,
                e=end,
                span=span,
                named=bool(int(named)),
                missing=bool(int(missing)),
                children=[],
                count=int(children),
                error=kind == "ERROR" or bool(parent and parent["error"]),
                owner=None,
            )
            if parent:
                require(parent["s"] <= node["s"] <= node["e"] <= parent["e"])
                parent["children"].append(idx)
                node["owner"] = (
                    parent["index"]
                    if parent["type"] in PROC | COND
                    else parent["owner"]
                )
            nodes.append(node)
            stack.append(node)
        elif p[0] == "M":
            _, q, pattern, n = p
            require(0 <= int(q) < 3 and int(n) > 0)
            group = []
            for _ in range(int(n)):
                mark, name, i = next(lines, "").split("\t")
                require(mark == "C" and 0 <= int(i) < len(nodes))
                group.append((name, int(i)))
            matches[int(q)][tuple(sorted(group))] += 1
        else:
            require(
                p == ["END", str(len(nodes)), "15"]
                and nodes
                and next(lines, None) is None
            )
            require(all(len(n["children"]) == n["count"] for n in nodes))
            return nodes, matches
    raise ValueError("missing probe terminator")


def union(intervals):
    end = total = 0
    for a, b in sorted(intervals):
        total += max(0, b - max(a, end))
        end = max(end, b)
    return total


def evaluate(raw, source):
    nodes, actual = parse(raw, source)
    expected = direct(nodes)
    errors = []
    missing = []
    calls = []
    procedures = []

    def key(n):
        return (n["type"], *n["span"])

    for n in nodes:
        t = n["type"]
        if t == "ERROR":
            errors.append(key(n))
        if n["missing"]:
            missing.append(key(n))
        if t in PROC | COND and not n["error"]:
            names = tuple(
                key(nodes[i]) for i in n["children"] if nodes[i]["field"] == "name"
            )
            procedures.append((key(n), names))
        if t in CALL:
            field = "callee" if t == "call_statement" else "function"
            callee = next(
                (nodes[i] for i in n["children"] if nodes[i]["field"] == field), None
            )
            owner = nodes[n["owner"]] if n["owner"] is not None else None
            calls.append(
                (
                    key(n),
                    key(callee) if callee else (),
                    key(owner) if owner else (),
                    n["error"],
                )
            )
    mismatch = [
        dict(missing=list((e - a).items()), extra=list((a - e).items()))
        for e, a in zip(expected, actual)
    ]
    return dict(
        error_count=len(errors),
        missing_count=len(missing),
        both_free=int(not (errors or missing)),
        error_free=int(not errors),
        missing_free=int(not missing),
        error_union_bytes=union((k[1], k[2]) for k in errors),
        procedures_standard=sum(k[0] in PROC for k, names in procedures),
        procedures_conditional=sum(k[0] in COND for k, names in procedures),
        structured_callee=sum(bool(c) for s, c, o, bad in calls),
        opaque=sum(not c for s, c, o, bad in calls),
        query_groups=sum(sum(a.values()) for a in actual),
        query_mismatch=int(expected != actual),
        error_ranges=errors,
        missing_ranges=missing,
        procedures=procedures,
        calls=calls,
        query_diff=mismatch,
        cst=digest(raw.split(b"\nM\t", 1)[0].split(b"\nEND\t", 1)[0]),
    )


def diff(a, b):
    def changes(x, y):
        left, right = map(collections.Counter, (x, y))
        return dict(
            removed=list((left - right).elements()),
            added=list((right - left).elements()),
        )

    def owners(row):
        groups = collections.defaultdict(list)
        for site, callee, owner, bad in row["calls"]:
            groups[site, callee].append(owner)
        return groups

    x, y = owners(a), owners(b)
    return dict(
        cst_changed=a["cst"] != b["cst"],
        procedures=changes(a["procedures"], b["procedures"]),
        calls=changes(a["calls"], b["calls"]),
        owner_changes=[
            k for k in sorted(x.keys() & y.keys()) if sorted(x[k]) != sorted(y[k])
        ],
        new_errors=changes(a["error_ranges"], b["error_ranges"])["added"],
        new_missing=changes(a["missing_ranges"], b["missing_ranges"])["added"],
    )
