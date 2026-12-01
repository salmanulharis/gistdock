fn main() {
    // Rebuild when the baked-in client ID changes.
    println!("cargo:rerun-if-env-changed=GISTDOCK_GITHUB_CLIENT_ID");
    tauri_build::build()
}
