fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        winresource::WindowsResource::new()
            .set("CompanyName", "Romboter")
            .set("ProductName", "Claude Desktop Extended")
            .set("FileDescription", "Claude Desktop Extended installer and updater")
            .set("OriginalFilename", "cdx-patcher.exe")
            .set("LegalCopyright", "MIT License")
            .compile()
            .expect("version resource");
    }
}
