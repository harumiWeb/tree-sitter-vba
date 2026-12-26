#[path = "../snapshot.rs"]
mod snapshot;

fn main() {
    let args: Vec<_> = std::env::args().collect();
    assert_eq!(args.len(), 3, "observe vba|vb6 FILE");
    let language = match args[1].as_str() {
        "vba" => tree_sitter_vba::LANGUAGE_VBA,
        "vb6" => tree_sitter_vba::LANGUAGE_VB6,
        _ => panic!("unknown dialect"),
    };
    let source = std::fs::read(&args[2]).unwrap();
    let mut parser = tree_sitter::Parser::new();
    parser.set_language(&language.into()).unwrap();
    let tree = parser.parse(&source, None).unwrap();
    let mut out = String::new();
    snapshot::snapshot(tree.root_node(), "-", 0, &mut out);
    print!("{out}");
}
