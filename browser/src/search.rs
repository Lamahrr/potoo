//! The search filter: the user keeps their search engine, and Potoo hides hits from blocked sites on the
//! page that has already arrived. Nothing is sent anywhere and no search is kept, only the list of
//! sites. `search/filter.js` does the work in the page, `search/engines.json` knows how each is built.

use crate::{app, history, state};
use cef::*;
use potoo_shields::cname::split_host;
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs,
    sync::{
        LazyLock, RwLock,
        atomic::{AtomicBool, Ordering},
    },
};

/// Messages from filter.js, and to every page process: the changed file, or "quiet" for a private tab.
pub const HEARD_MESSAGE: &str = "potoo-search-heard";
pub const TELL_MESSAGE: &str = "potoo-search";

pub const FILE: &str = "search-filter.json";
/// Every page process keeps them all.
const MOST_SITES: usize = 10_000;

static ENGINES: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("search/engines.json")).expect("engines.json is valid"));

#[derive(Debug, PartialEq)]
struct Filter {
    on: bool,
    /// Search engines whose pages stay as they are.
    off: BTreeSet<String>,
    block: BTreeSet<String>,
}

impl Filter {
    fn parse(text: &str) -> Self {
        let saved: Value = serde_json::from_str(text).unwrap_or_default();
        let block = saved["block"].as_array().into_iter().flatten().filter_map(|site| clean(site.as_str()?)).take(MOST_SITES).collect();
        let off = saved["engines"].as_object().into_iter().flatten().filter(|(_, on)| *on == false).map(|(engine, _)| engine.clone()).collect();
        Self { on: saved["on"] != false, off, block }
    }

    fn text(&self) -> String {
        let engines: Value = self.engines().map(|(engine, on)| (engine.to_owned(), json!(on))).collect::<serde_json::Map<_, _>>().into();
        json!({ "version": 1, "on": self.on, "engines": engines, "block": self.block }).to_string()
    }

    fn engines(&self) -> impl Iterator<Item = (&'static str, bool)> {
        ENGINES.as_object().into_iter().flatten().map(|(engine, _)| (&**engine, !self.off.contains(engine)))
    }

    /// The entry of engines.json for the address of a page, if it is to be filtered.
    fn engine(&self, url: &str) -> Option<&'static Value> {
        engine(url).filter(|(name, _)| self.on && !self.off.contains(*name)).map(|(_, engine)| engine)
    }

    /// The host itself or one it belongs to: "example.com" also stands for "shop.example.com".
    fn blocks(&self, host: &str) -> bool {
        let mut rest = Some(host);
        while let Some(site) = rest {
            if self.block.contains(site) {
                return true;
            }
            rest = site.split_once('.').map(|(_, parent)| parent);
        }
        false
    }
}

static FILTER: LazyLock<RwLock<Filter>> = LazyLock::new(|| {
    // Page processes of the Flatpak read a copy (state::share_with_pages)
    let dir = if state::is_page_process() { state::pages_dir() } else { state::data_dir() };
    RwLock::new(Filter::parse(&fs::read_to_string(dir.join(FILE)).unwrap_or_default()))
});
/// Whether page processes that start from now on may still know the old list.
static CHANGED: AtomicBool = AtomicBool::new(false);

/// Before page processes are forked from this one and may no longer read files.
pub fn load() {
    LazyLock::force(&FILTER);
}

/// "example.com" for "WWW.Example.com.". `None` if that is not the address of a site, such as "com",
/// "co.uk" or the "630.670" of a number of views.
fn clean(host: &str) -> Option<String> {
    let host = host.trim().trim_end_matches('.').to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let name = addr::parse_domain_name(host).ok()?;
    (name.has_known_suffix() && name.root().is_some()).then(|| host.to_owned())
}

/// Name and entry in engines.json for the address of a page.
fn engine(url: &str) -> Option<(&'static String, &'static Value)> {
    let (scheme, host, rest) = split_host(url)?;
    if scheme != "https://" {
        return None;
    }
    let rest = rest.split('#').next()?;
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    let value = |name: &str| query.split('&').find_map(|part| part.strip_prefix(name)?.strip_prefix('=')).unwrap_or_default();
    ENGINES.as_object()?.iter().find(|(_, engine)| {
        engine["hosts"].as_array().is_some_and(|hosts| hosts.iter().filter_map(Value::as_str).any(|pattern| fits(pattern, host)))
            && engine["path"] == path
            && engine["only"].as_object().is_none_or(|only| {
                only.iter().all(|(name, allowed)| allowed.as_array().is_some_and(|allowed| allowed.iter().any(|one| one == value(name))))
            })
    })
}

/// "www.google.*" fits www.google.de and www.google.co.uk, but not www.google.example.com.
fn fits(pattern: &str, host: &str) -> bool {
    let Some(start) = pattern.strip_suffix('*') else { return pattern == host };
    let Ok(name) = addr::parse_domain_name(host) else { return false };
    name.has_known_suffix() && host.strip_prefix(start).is_some_and(|ending| ending == name.suffix())
}

/// In page processes: the script for a page of search results, `None` for all other pages.
pub fn script(url: &str, german: bool) -> Option<String> {
    let engine = FILTER.read().unwrap().engine(url)?;
    let words = if german {
        json!({
            "one": "Potoo hat 1 Treffer verputzt.", "many": "Potoo hat # Treffer verputzt.", "show": "Zeigen",
            "back": "Na gut, hier sind sie wieder.", "hide": "Ausblenden", "hungry": "Potoo hat noch Hunger.",
            "block": "Seite blockieren", "allow": "Wieder erlauben",
            "why": "Potoo räumt diese Seite auf deinem Computer auf. Die Suchmaschine erfährt davon nichts von uns.",
        })
    } else {
        json!({
            "one": "Potoo ate 1 result.", "many": "Potoo ate # results.", "show": "Show",
            "back": "Fine, have them back.", "hide": "Hide", "hungry": "Potoo is still hungry.",
            "block": "Block site", "allow": "Allow again",
            "why": "Potoo tidies up this page on your computer. We tell the search engine nothing about it.",
        })
    };
    Some(format!("((tell, ask) => ({})({engine}, {words}, ask, tell))", include_str!("search/filter.js").trim_end()))
}

/// For a list of hosts as JSON, what `ask` in filter.js wants to know.
pub fn ask(hosts: &str) -> String {
    let hosts: Vec<String> = serde_json::from_str(hosts).unwrap_or_default();
    let filter = FILTER.read().unwrap();
    let states: Vec<u8> = hosts.iter().map(|host| clean(host).map_or(0, |host| if filter.blocks(&host) { 2 } else { 1 })).collect();
    json!(states).to_string()
}

/// In page processes: the user has changed something. Returns what to tell the page at `url`.
pub fn changed(text: &str, url: &str) -> &'static str {
    let new = Filter::parse(text);
    let what = if new.engine(url).is_some() { "again" } else { "off" };
    *FILTER.write().unwrap() = new;
    what
}

/// A click in filter.js. `private`: nothing is kept.
pub fn heard(frame: &Frame, private: bool, message: &ProcessMessage) -> Option<()> {
    let list = message.argument_list()?;
    let [what, host] = [0, 1].map(|at| CefString::from(&list.string(at)).to_string());
    // Only the page of a search engine has these buttons.
    if private || frame.is_main() == 0 {
        return None;
    }
    engine(&CefString::from(&frame.url()).to_string())?;
    match &*what {
        "block" => change(|filter| {
            if filter.block.len() < MOST_SITES {
                filter.block.extend(clean(&host));
            }
        }),
        "allow" => allow(&host),
        _ => return None,
    }
    Some(())
}

/// Takes back whatever blocks this host, so "example.com" too for "shop.example.com".
pub fn allow(host: &str) {
    let Some(host) = clean(host) else { return };
    change(|filter| filter.block.retain(|site| host != *site && !host.ends_with(&format!(".{site}"))));
}

/// All of it, or for one search engine.
pub fn switch(engine: Option<&str>, on: bool) {
    change(|filter| match engine {
        None => filter.on = on,
        Some(engine) if on => _ = filter.off.remove(engine),
        Some(engine) => _ = filter.off.insert(engine.to_owned()),
    });
}

fn change(run: impl FnOnce(&mut Filter)) {
    let text = {
        let mut filter = FILTER.write().unwrap();
        run(&mut filter);
        filter.text()
    };
    if let Err(error) = history::write(FILE, &text) {
        eprintln!("potoo: cannot save {FILE}: {error}");
    }
    state::share_with_pages();
    CHANGED.store(true, Ordering::Relaxed);
    app::tell_pages(TELL_MESSAGE, &text);
}

/// A new document has begun in `frame`.
pub fn new_page(frame: &Frame, private: bool) {
    if frame.is_main() == 0 || engine(&CefString::from(&frame.url()).to_string()).is_none() {
        return;
    }
    if CHANGED.load(Ordering::Relaxed) {
        app::tell(frame, TELL_MESSAGE, &FILTER.read().unwrap().text());
    }
    if private {
        app::tell(frame, TELL_MESSAGE, "quiet");
    }
}

/// For the settings. `names`: id, name and address of the search engines.
pub fn describe(names: &[(&str, &str, &str)]) -> Value {
    let filter = FILTER.read().unwrap();
    let engines: Vec<_> = filter.engines().map(|(id, on)| json!({ "id": id, "on": on, "name": names.iter().find(|name| name.0 == id).map_or(id, |name| name.1) })).collect();
    json!({ "on": filter.on, "engines": engines, "block": filter.block })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_pages() {
        for url in ["https://www.google.com/search?q=a", "https://www.google.co.uk/search?q=a&udm=14#x", "https://www.google.de/search?udm=web&q=a", "https://duckduckgo.com/?q=a&ia=web"] {
            assert!(engine(url).is_some(), "{url}");
        }
        for url in [
            "http://www.google.com/search?q=a",
            "https://www.google.com/",
            "https://www.google.com/search?q=a&udm=2",
            "https://www.google.com/search?tbm=nws&q=a",
            "https://www.google.example.com/search?q=a",
            "https://www.google.com.example.com/search?q=a",
            "https://google.com.evil.net/search?q=a",
            "https://maps.google.com/search?q=a",
        ] {
            assert!(engine(url).is_none(), "{url}");
        }
    }

    #[test]
    fn blocks_a_site_and_what_belongs_to_it() {
        let filter = Filter::parse(r#"{"block": ["example.com", "blog.example.org", "com", "co.uk", 7]}"#);
        assert_eq!(filter.block.len(), 2);
        for (host, blocked) in [("example.com", true), ("shop.example.com", true), ("notexample.com", false), ("example.org", false), ("blog.example.org", true)] {
            assert_eq!(filter.blocks(host), blocked, "{host}");
        }
    }

    #[test]
    fn cleans_addresses() {
        assert_eq!(clean(" WWW.Example.COM. ").as_deref(), Some("example.com"));
        assert_eq!(clean("xn--mnchen-3ya.de").as_deref(), Some("xn--mnchen-3ya.de"));
        for bad in ["", "com", "co.uk", "www.com", "630.670", "localhost", "1.mio", "a b.com", "127.0.0.1"] {
            assert_eq!(clean(bad), None, "{bad}");
        }
    }

    #[test]
    fn keeps_a_broken_file_from_doing_harm() {
        assert_eq!(Filter::parse("{ half"), Filter { on: true, off: BTreeSet::new(), block: BTreeSet::new() });
        let filter = Filter::parse(r#"{"version": 1, "on": false, "block": ["b.com", "a.com", "a.com"]}"#);
        assert_eq!(Filter::parse(&filter.text()), filter);
        assert!(!filter.on);
    }

    #[test]
    fn search_engines_can_be_left_alone() {
        let filter = Filter::parse(r#"{"engines": {"google": false, "gone": false}}"#);
        assert_eq!(Filter::parse(&filter.text()).off.len(), 1);
        assert!(filter.engine("https://www.google.com/search?q=a").is_none());
        assert!(filter.engine("https://duckduckgo.com/?q=a").is_some());
    }
}
