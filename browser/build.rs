fn main() {
    // libcef.so sits next to the program.
    println!("cargo::rustc-link-arg=-Wl,-rpath,$ORIGIN");
}
