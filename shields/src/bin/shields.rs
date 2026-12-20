//! Command line access to the blocker, for testing without the browser.
use potoo_shields::{Shields, Store, cname};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args[..] {
        ["update", dir] => {
            let shields = Store::new(dir).update().expect("update failed");
            println!("engine: {} bytes", shields.compile().len());
        }
        ["check", dir, url, source, kind] => {
            println!("{:?}", load(dir).check(url, source, kind, "get"));
            if let Some((_, host, _)) = cname::split_host(url) {
                println!("cname: {:?}", cname::resolve(host));
            }
        }
        ["page", dir, url] => {
            if let Some(script) = load(dir).document_script(url) {
                println!("{}\n{}", script.scriptlets, script.cosmetic);
            }
        }
        _ => eprintln!(
            "usage: shields update <dir> | check <dir> <url> <source> <kind> | page <dir> <url>"
        ),
    }
}

fn load(dir: &str) -> Shields {
    Store::new(dir).load().expect("no engine, run `shields update` first")
}
