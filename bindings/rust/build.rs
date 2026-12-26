use sha2::{Digest, Sha256};

fn main() {
    println!("cargo:rerun-if-changed=bindings/rust/compact-vba.sha256");
    for dialect in ["vba", "vb6"] {
        let src = std::path::Path::new(dialect).join("src");
        let parser = src.join("parser.c");
        assert!(parser.is_file(), "Missing {}. Maintainers must run pnpm generate before a checkout build; use the self-contained staged crate for distribution.", parser.display());
        if dialect == "vba" {
            let actual = format!(
                "{:x}",
                Sha256::digest(std::fs::read(&parser).expect("read VBA parser"))
            );
            assert_eq!(actual, include_str!("compact-vba.sha256").trim(),
                "VBA parser is not the reviewed compact artifact; run pnpm generate (raw or modified C is not accepted)");
        }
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
