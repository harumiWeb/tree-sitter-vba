fn main() {
    for dialect in ["vba", "vb6"] {
        let src = std::path::Path::new(dialect).join("src");
        let parser = src.join("parser.c");
        assert!(parser.is_file(), "Missing {}. Maintainers must run pnpm generate before a checkout build; use the self-contained staged crate for distribution.", parser.display());
        let mut build = cc::Build::new();
        build
            .include(&src)
            .file(&parser)
            .warnings(false)
            .flag_if_supported("-std=c11");
        println!("cargo:rerun-if-changed={}", parser.display());
        for header in ["parser.h", "alloc.h", "array.h"] {
            println!(
                "cargo:rerun-if-changed={}",
                src.join("tree_sitter").join(header).display()
            );
        }
        if dialect == "vb6" {
            build.file(src.join("scanner.c"));
            println!("cargo:rerun-if-changed={}", src.join("scanner.c").display());
        }
        build.compile(&format!("tree-sitter-{dialect}"));
    }
}
