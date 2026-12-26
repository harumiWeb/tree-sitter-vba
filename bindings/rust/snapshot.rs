// Test/example observation format shared only by Rust consumers. The C observer
// implements the traversal independently through the public C API.
pub fn snapshot(node: tree_sitter::Node<'_>, field: &str, depth: usize, out: &mut String) {
    use std::fmt::Write;
    let a = node.start_position();
    let b = node.end_position();
    writeln!(
        out,
        "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
        depth,
        field,
        node.kind(),
        u8::from(node.is_named()),
        u8::from(node.is_extra()),
        u8::from(node.is_error()),
        u8::from(node.is_missing()),
        u8::from(node.has_error()),
        node.start_byte(),
        node.end_byte(),
        a.row,
        a.column,
        b.row,
        b.column
    )
    .unwrap();
    for i in 0..node.child_count() {
        snapshot(
            node.child(i.try_into().unwrap()).unwrap(),
            node.field_name_for_child(i as u32).unwrap_or("-"),
            depth + 1,
            out,
        );
    }
}
