//! VBA and VB6 syntax for the standard Tree-sitter parser.
//!
//! ```
//! let mut parser = tree_sitter::Parser::new();
//! parser.set_language(&tree_sitter_vba::LANGUAGE_VBA.into()).unwrap();
//! let tree = parser.parse("Sub Hello()\nEnd Sub\n", None).unwrap();
//! assert!(!tree.root_node().has_error());
//! parser.set_language(&tree_sitter_vba::LANGUAGE_VB6.into()).unwrap();
//! ```

use tree_sitter_language::LanguageFn;

extern "C" {
    fn tree_sitter_vba() -> *const ();
    fn tree_sitter_vb6() -> *const ();
}

/// VBA, generated with ABI 15 and the reviewed compact table layout.
pub const LANGUAGE_VBA: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_vba) };
/// VB6, including its external scanner.
pub const LANGUAGE_VB6: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_vb6) };
/// VBA public node schema.
pub const VBA_NODE_TYPES: &str = include_str!("../../vba/src/node-types.json");
/// VB6 public node schema.
pub const VB6_NODE_TYPES: &str = include_str!("../../vb6/src/node-types.json");
/// VBA highlights.
pub const VBA_HIGHLIGHTS_QUERY: &str = include_str!("../../queries/highlights.scm");
/// VB6 highlights.
pub const VB6_HIGHLIGHTS_QUERY: &str = include_str!("../../queries/highlights-vb6.scm");
/// Shared folding query.
pub const FOLDS_QUERY: &str = include_str!("../../queries/folds.scm");
/// Shared tags query.
pub const TAGS_QUERY: &str = include_str!("../../queries/tags.scm");
/// Shared syntactic symbols query.
pub const SYMBOLS_QUERY: &str = include_str!("../../queries/symbols.scm");
/// Shared syntactic calls query; does not resolve names or call-versus-index.
pub const CALLS_QUERY: &str = include_str!("../../queries/calls.scm");
/// Resource path registry, with paths relative to the crate root.
pub const CODE_INTELLIGENCE_JSON: &str = include_str!("../../queries/code-intelligence.json");
