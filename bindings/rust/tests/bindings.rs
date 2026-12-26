use tree_sitter::{InputEdit, Language, Parser, Point, Query, QueryCursor, StreamingIterator};
use tree_sitter_vba::*;

#[path = "../snapshot.rs"]
mod snapshot;

const NORMAL: &str =
    "Attribute VB_Name = \"FakeCall()\"\r\n' Ghost()\r\nSub Demo()\r\n  Call Work()\r\nEnd Sub\r\n";
const UNICODE: &str = "' 日本語 😀\r\nSub Test()\r\n  Call Work(\"日本語\")\r\nEnd Sub\r\n";
const CONDITIONAL: &str =
    "#If Win64 Then\nSub First()\n#Else\nSub Second()\n#End If\n  Call Work()\nEnd Sub\n";
const VBA_FORM: &str = "VERSION 5.00\nBegin VB.UserForm Form1\n  Caption = \"Ghost()\"\nEnd\nAttribute VB_Name = \"Form1\"\nSub Demo()\n  Call Work()\nEnd Sub\n";
const VB6_FORM: &str = "VERSION 5.00\nBegin VB.Form Form1\n  Caption = \"Ghost()\"\nEnd\nAttribute VB_Name = \"Form1\"\nSub Demo()\nRetry:\n  Call obj.Work()\nEnd Sub\n";

fn languages() -> [Language; 2] {
    [LANGUAGE_VBA.into(), LANGUAGE_VB6.into()]
}
fn parse(language: &Language, source: &str) -> tree_sitter::Tree {
    let mut parser = Parser::new();
    parser.set_language(language).unwrap();
    parser.parse(source, None).unwrap()
}
type Capture = (String, String, usize, usize);
fn groups(language: &Language, query: &str, source: &str) -> Vec<Vec<Capture>> {
    let tree = parse(language, source);
    let query = Query::new(language, query).unwrap();
    let mut cursor = QueryCursor::new();
    let mut matches = cursor.matches(&query, tree.root_node(), source.as_bytes());
    let mut groups = Vec::new();
    while let Some(m) = matches.next() {
        let mut captures: Vec<_> = m
            .captures
            .iter()
            .map(|c| {
                (
                    query.capture_names()[c.index as usize].to_string(),
                    c.node.kind().to_string(),
                    c.node.start_byte(),
                    c.node.end_byte(),
                )
            })
            .collect();
        captures.sort();
        groups.push(captures);
    }
    assert!(!cursor.did_exceed_match_limit());
    groups.sort();
    groups
}
fn capture(source: &str, name: &str, kind: &str, text: &str) -> Capture {
    let start = source.find(text).unwrap();
    (name.into(), kind.into(), start, start + text.len())
}
fn group(mut captures: Vec<Capture>) -> Vec<Capture> {
    captures.sort();
    captures
}

#[test]
fn both_dialects_and_source_controls() {
    // Both factories and VB6 scanner must coexist in this one executable.
    for (index, language) in languages().iter().enumerate() {
        assert_eq!(language.abi_version(), 15);
        for source in [
            NORMAL,
            UNICODE,
            CONDITIONAL,
            if index == 0 { VBA_FORM } else { VB6_FORM },
        ] {
            let tree = parse(language, source);
            assert!(
                !tree.root_node().has_error(),
                "{}",
                tree.root_node().to_sexp()
            );
            assert_eq!(tree.root_node().end_byte(), source.len());
        }
        for source in ["Sub Broken(\n", "Sub Demo()\n  Call obj.\nEnd Sub\n"] {
            let tree = parse(language, source);
            assert!(tree.root_node().has_error());
            let mut out = String::new();
            snapshot::snapshot(tree.root_node(), "-", 0, &mut out);
            assert!(out.lines().any(|line| {
                let v: Vec<_> = line.split('\t').collect();
                v[5] == "1" || v[6] == "1"
            }));
        }
    }
}

#[test]
fn source_authored_grouped_queries() {
    // Expected ranges come from authored source substrings, never from parser output.
    for (index, language) in languages().iter().enumerate() {
        let owner = "Sub Demo()\r\n  Call Work()\r\nEnd Sub";
        assert_eq!(
            groups(language, TAGS_QUERY, NORMAL),
            vec![group(vec![
                capture(NORMAL, "definition.function", "sub_declaration", owner),
                capture(NORMAL, "name", "identifier", "Demo"),
            ])]
        );
        assert_eq!(
            groups(language, SYMBOLS_QUERY, NORMAL),
            vec![group(vec![
                capture(NORMAL, "symbol.sub", "sub_declaration", owner),
                capture(NORMAL, "symbol.name", "identifier", "Demo"),
            ])]
        );
        assert_eq!(
            groups(language, CALLS_QUERY, NORMAL),
            vec![group(vec![
                capture(NORMAL, "call.site", "call_statement", "Call Work()"),
                capture(NORMAL, "call.callee", "identifier", "Work"),
            ])]
        );
        let highlight = if index == 0 {
            VBA_HIGHLIGHTS_QUERY
        } else {
            VB6_HIGHLIGHTS_QUERY
        };
        let mut expected = vec![
            vec![capture(
                NORMAL,
                "keyword",
                "attribute_statement",
                "Attribute VB_Name = \"FakeCall()\"",
            )],
            vec![capture(NORMAL, "property", "identifier", "VB_Name")],
            vec![capture(
                NORMAL,
                "string",
                "string_literal",
                "\"FakeCall()\"",
            )],
            // VBA's token includes CR; the VB6 external scanner stops before CR.
            vec![capture(
                NORMAL,
                "comment",
                "comment",
                if index == 0 {
                    "' Ghost()\r"
                } else {
                    "' Ghost()"
                },
            )],
            vec![capture(NORMAL, "function", "identifier", "Demo")],
            vec![capture(NORMAL, "function.call", "identifier", "Work")],
        ];
        expected.sort();
        assert_eq!(groups(language, highlight, NORMAL), expected);
        assert_eq!(
            groups(language, FOLDS_QUERY, NORMAL),
            vec![vec![capture(NORMAL, "fold", "block", "Call Work()\r\n"),]]
        );
        let conditional_owner = CONDITIONAL.trim_end();
        let mut expected = ["First", "Second"]
            .map(|name| {
                group(vec![
                    capture(
                        CONDITIONAL,
                        "definition.function",
                        "conditional_sub_declaration",
                        conditional_owner,
                    ),
                    capture(CONDITIONAL, "name", "identifier", name),
                ])
            })
            .to_vec();
        expected.sort();
        assert_eq!(groups(language, TAGS_QUERY, CONDITIONAL), expected);
        let form = if index == 0 { VBA_FORM } else { VB6_FORM };
        // Caption/Attribute strings are metadata, never calls.
        let calls = groups(language, CALLS_QUERY, form);
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].len(), 2);
        assert!(calls[0].contains(&capture(
            form,
            "call.callee",
            if index == 0 {
                "identifier"
            } else {
                "qualified_member_expression"
            },
            if index == 0 { "Work" } else { "obj.Work" }
        )));
        let tree = parse(language, form);
        assert!(tree.root_node().to_sexp().contains("frm_begin_block"));
    }
}

#[test]
fn missing_token_and_bare_call_ownership() {
    for language in &languages() {
        let source = "Sub Test()\n  value = Foo(\n  nextValue = 1\nEnd Sub\n";
        let tree = parse(language, source);
        let mut out = String::new();
        snapshot::snapshot(tree.root_node(), "-", 0, &mut out);
        let at = source.find("Foo(").unwrap() + "Foo(".len();
        let missing: Vec<_> = out
            .lines()
            .filter(|line| line.split('\t').nth(6) == Some("1"))
            .collect();
        assert_eq!(missing.len(), 1);
        let fields: Vec<_> = missing[0].split('\t').collect();
        assert_eq!(fields[2], ")");
        assert_eq!(fields[8], at.to_string());
        assert_eq!(fields[9], at.to_string());

        let source = "Sub Demo()\n  Foo GetName(\"x\"), True\nEnd Sub\n";
        assert!(!parse(language, source).root_node().has_error());
        let mut expected = vec![
            group(vec![
                capture(
                    source,
                    "call.site",
                    "call_statement",
                    "Foo GetName(\"x\"), True",
                ),
                capture(source, "call.callee", "identifier", "Foo"),
            ]),
            group(vec![
                capture(source, "call.site", "call_expression", "GetName(\"x\")"),
                capture(source, "call.callee", "identifier", "GetName"),
            ]),
        ];
        expected.sort();
        assert_eq!(groups(language, CALLS_QUERY, source), expected);
    }
}

fn point(source: &str, byte: usize) -> Point {
    let prefix = &source.as_bytes()[..byte];
    Point::new(
        prefix.iter().filter(|b| **b == b'\n').count(),
        prefix
            .iter()
            .rposition(|b| *b == b'\n')
            .map_or(byte, |i| byte - i - 1),
    )
}
#[test]
fn incremental_matches_fresh_full_tree() {
    for language in &languages() {
        let mut parser = Parser::new();
        parser.set_language(language).unwrap();
        let mut source = UNICODE.to_string();
        let mut tree = parser.parse(&source, None).unwrap();
        // Insert non-BMP/CRLF, replace multibyte data with multiline data,
        // introduce recovery and remove it. Each edit is UTF-8 boundary aligned.
        for (needle, replacement) in [
            ("' 日本語 😀", "' 😀 日本語\r\n' 二行"),
            ("日本語\")", "変換😀\r\n\")"),
            ("Work", "obj."),
            ("obj.", "Work"),
            ("変換😀\r\n\")", "日本語\")"),
        ] {
            let start = source.find(needle).unwrap();
            let end = start + needle.len();
            let mut next = source.clone();
            next.replace_range(start..end, replacement);
            tree.edit(&InputEdit {
                start_byte: start,
                old_end_byte: end,
                new_end_byte: start + replacement.len(),
                start_position: point(&source, start),
                old_end_position: point(&source, end),
                new_end_position: point(&next, start + replacement.len()),
            });
            let edited = parser.parse(&next, Some(&tree)).unwrap();
            let fresh = parser.parse(&next, None).unwrap();
            let mut a = String::new();
            let mut b = String::new();
            snapshot::snapshot(edited.root_node(), "-", 0, &mut a);
            snapshot::snapshot(fresh.root_node(), "-", 0, &mut b);
            assert_eq!(a, b, "incremental/fresh differ after {needle:?}");
            tree = edited;
            source = next;
        }
        assert!(
            !tree.root_node().has_error(),
            "repair returns to a healthy tree"
        );
    }
}

#[test]
fn embedded_resources_are_exact() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    for (path, embedded) in [
        ("vba/src/node-types.json", VBA_NODE_TYPES),
        ("vb6/src/node-types.json", VB6_NODE_TYPES),
        ("queries/highlights.scm", VBA_HIGHLIGHTS_QUERY),
        ("queries/highlights-vb6.scm", VB6_HIGHLIGHTS_QUERY),
        ("queries/folds.scm", FOLDS_QUERY),
        ("queries/tags.scm", TAGS_QUERY),
        ("queries/symbols.scm", SYMBOLS_QUERY),
        ("queries/calls.scm", CALLS_QUERY),
        ("queries/code-intelligence.json", CODE_INTELLIGENCE_JSON),
    ] {
        assert_eq!(std::fs::read(root.join(path)).unwrap(), embedded.as_bytes());
    }
    for schema in [VBA_NODE_TYPES, VB6_NODE_TYPES] {
        assert!(serde_json::from_str::<serde_json::Value>(schema)
            .unwrap()
            .is_array());
    }
    let registry: serde_json::Value = serde_json::from_str(CODE_INTELLIGENCE_JSON).unwrap();
    assert_eq!(registry["format_version"], 1);
    for dialect in ["vba", "vb6"] {
        for (key, path) in [
            ("tags", "queries/tags.scm"),
            ("symbols", "queries/symbols.scm"),
            ("calls", "queries/calls.scm"),
        ] {
            assert_eq!(registry["dialects"][dialect][key], path);
        }
    }
}
