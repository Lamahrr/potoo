//! Visited pages of the new interface, used for suggestions, plus the open tabs of the last run.

use crate::state;
use serde_json::{Value, json};
use std::{
    fs,
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_PAGES: usize = 5000;

struct Page {
    url: String,
    title: String,
    visits: u64,
    last: u64,
    icon: String,
}

static PAGES: LazyLock<Mutex<Vec<Page>>> = LazyLock::new(|| Mutex::new(load()));

fn load() -> Vec<Page> {
    let saved = fs::read(state::data_dir().join("history.json")).unwrap_or_default();
    let saved: Vec<Value> = serde_json::from_slice(&saved).unwrap_or_default();
    saved
        .iter()
        .filter_map(|page| {
            Some(Page {
                url: page["url"].as_str()?.to_owned(),
                title: page["title"].as_str()?.to_owned(),
                visits: page["visits"].as_u64()?,
                last: page["last"].as_u64()?,
                icon: page["icon"].as_str().unwrap_or_default().to_owned(),
            })
        })
        .collect()
}

/// `open_tabs` as made by shell.rs.
pub fn save(open_tabs: &Value) {
    let mut pages = PAGES.lock().unwrap();
    if pages.len() > MAX_PAGES {
        pages.sort_by_key(|page| std::cmp::Reverse(page.last));
        pages.truncate(MAX_PAGES);
    }
    let history: Vec<Value> = pages
        .iter()
        .map(|p| json!({ "url": p.url, "title": p.title, "visits": p.visits, "last": p.last, "icon": p.icon }))
        .collect();
    for (name, data) in [("history.json", json!(history)), ("tabs.json", open_tabs.clone())] {
        if let Err(error) = write(name, &data.to_string()) {
            eprintln!("potoo: cannot save {name}: {error}");
        }
    }
}

/// Replaces a file in one step, so that a crash leaves the old one.
pub fn write(name: &str, data: &str) -> std::io::Result<()> {
    let path = state::data_dir().join(name);
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data)?;
    fs::rename(tmp, path)
}

pub fn last_tabs() -> Vec<Value> {
    let saved = fs::read(state::data_dir().join("tabs.json")).unwrap_or_default();
    serde_json::from_slice(&saved).unwrap_or_default()
}

pub fn visit(url: &str) {
    if !url.starts_with("http") {
        return;
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_secs());
    let mut pages = PAGES.lock().unwrap();
    match pages.iter_mut().find(|page| page.url == url) {
        Some(page) => {
            page.visits += 1;
            page.last = now;
        }
        None => pages.push(Page { url: url.to_owned(), title: String::new(), visits: 1, last: now, icon: String::new() }),
    }
}

pub fn set_title(url: &str, title: &str) {
    if let Some(page) = PAGES.lock().unwrap().iter_mut().find(|page| page.url == url) {
        page.title = title.to_owned();
    }
}

pub fn set_icon(url: &str, icon: &str) {
    if let Some(page) = PAGES.lock().unwrap().iter_mut().find(|page| page.url == url) {
        page.icon = icon.to_owned();
    }
}

/// The most visited sites, for the start page. Each with the page that was opened there most.
pub fn favourites(count: usize) -> Vec<Value> {
    let pages = PAGES.lock().unwrap();
    let mut sites: Vec<(String, u64, &Page)> = Vec::new();
    for page in pages.iter() {
        let Some(site) = state::site_of(&page.url) else { continue };
        match sites.iter_mut().find(|(known, ..)| *known == site) {
            Some((_, visits, best)) => {
                *visits += page.visits;
                if page.visits > best.visits {
                    *best = page;
                }
            }
            None => sites.push((site, page.visits, page)),
        }
    }
    sites.sort_by_key(|(_, visits, best)| std::cmp::Reverse((*visits, best.last)));
    let first = sites.into_iter().take(count);
    first.map(|(site, _, page)| json!({ "site": site, "url": page.url, "icon": page.icon })).collect()
}

/// What was visited, latest first, and whether there is more.
pub fn latest(query: &str, limit: usize) -> (Vec<Value>, bool) {
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(str::to_owned).collect();
    let pages = PAGES.lock().unwrap();
    let mut found: Vec<&Page> = pages
        .iter()
        .filter(|page| {
            let text = format!("{} {}", page.url, page.title).to_lowercase();
            words.iter().all(|word| text.contains(word))
        })
        .collect();
    found.sort_by_key(|page| std::cmp::Reverse(page.last));
    let more = found.len() > limit;
    let list = found.into_iter().take(limit);
    (list.map(|page| json!({ "url": page.url, "title": page.title, "last": page.last })).collect(), more)
}

pub fn remove(url: &str) {
    PAGES.lock().unwrap().retain(|page| page.url != url);
}

/// Forgets all visited pages. Chromium keeps a list too, which it only lets go of when it ends.
pub fn clear() {
    PAGES.lock().unwrap().clear();
    if let Err(error) = fs::write(state::data_dir().join(CLEAR_MARKER), "") {
        eprintln!("potoo: cannot clear Chromium's own history: {error}");
    }
}

const CLEAR_MARKER: &str = "clear-history";
const CLEAR_SITES_MARKER: &str = "clear-sites";

/// Deletes what sites have stored, beside cookies, when Potoo ends. Not while Chromium uses it.
pub fn clear_sites() {
    if let Err(error) = fs::write(state::data_dir().join(CLEAR_SITES_MARKER), "") {
        eprintln!("potoo: cannot clear the data of sites: {error}");
    }
}

fn delete_site_data(profile: &std::path::Path) -> std::io::Result<()> {
    let folder = profile.join("Default");
    let mut gone: Vec<_> = ["Local Storage", "Session Storage", "Service Worker", "File System", "WebStorage", "Shared Dictionary"]
        .iter()
        .map(|name| folder.join(name))
        .collect();
    // Extensions keep their data here too.
    let databases = fs::read_dir(folder.join("IndexedDB")).into_iter().flatten().flatten();
    gone.extend(databases.filter(|entry| entry.file_name().to_string_lossy().starts_with("http")).map(|entry| entry.path()));
    for path in gone.iter().filter(|path| path.exists()) {
        fs::remove_dir_all(path)?;
    }
    Ok(())
}

/// Deletes Chromium's list after `clear`, if no Potoo is running.
pub fn finish_clearing() {
    let marker = state::data_dir().join(CLEAR_MARKER);
    let profile = state::data_dir().join("profile");
    // A link to "<computer>-<process number>"
    let owner = fs::read_link(profile.join("SingletonLock")).ok();
    let owner = owner.as_deref().and_then(|link| link.to_str()?.rsplit_once('-')).map(|(_, process)| process.to_owned());
    let running = owner.filter(|process| *process != std::process::id().to_string()).is_some_and(|process| std::path::Path::new("/proc").join(process).exists());
    if running {
        return;
    }
    let sites = state::data_dir().join(CLEAR_SITES_MARKER);
    if sites.exists() {
        match delete_site_data(&profile) {
            Ok(()) => drop(fs::remove_file(sites)),
            Err(error) => eprintln!("potoo: cannot delete the data of sites: {error}"),
        }
    }
    if !marker.exists() {
        return;
    }
    let files = ["History", "History-journal", "Top Sites", "Top Sites-journal", "Favicons", "Favicons-journal", "Visited Links"];
    let gone = files.iter().all(|name| match fs::remove_file(profile.join("Default").join(name)) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            eprintln!("potoo: cannot delete {name}: {error}");
            false
        }
        _ => true,
    });
    if gone {
        let _ = fs::remove_file(marker);
    }
}

/// `(title, url)` of the best matches: every word has to appear in the address or title.
pub fn search(query: &str, limit: usize) -> Vec<(String, String)> {
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(str::to_owned).collect();
    let pages = PAGES.lock().unwrap();
    let mut found: Vec<(u64, &Page)> = pages
        .iter()
        .filter_map(|page| {
            let site = state::site_of(&page.url).unwrap_or_default();
            let text = format!("{} {}", page.url, page.title).to_lowercase();
            if !words.iter().all(|word| text.contains(word)) {
                return None;
            }
            // A site whose name starts like the query is most likely what is meant.
            let named = words.first().is_some_and(|word| site.starts_with(word));
            Some((page.visits + if named { 1000 } else { 0 }, page))
        })
        .collect();
    found.sort_by_key(|(score, page)| std::cmp::Reverse((*score, page.last)));
    found
        .into_iter()
        .take(limit)
        .map(|(_, page)| {
            let title = if page.title.is_empty() { &page.url } else { &page.title };
            (title.clone(), page.url.clone())
        })
        .collect()
}

/// Turns typed text into an address, or `None` if it is a search.
pub fn as_address(text: &str) -> Option<String> {
    let text = text.trim();
    if text.is_empty() || text.contains(char::is_whitespace) {
        return None;
    }
    // A port of its own rarely has encryption.
    let port = text.split(['/', '?', '#']).next()?.rsplit_once(':').and_then(|(_, port)| port.parse::<u16>().ok());
    if text.contains("://") || text.starts_with("about:") {
        return Some(text.to_owned());
    }
    let host = text.split(['/', '?', '#']).next()?;
    let name = host.split(':').next()?;
    if name == "localhost" || name.parse::<std::net::Ipv4Addr>().is_ok() {
        return Some(format!("http://{text}"));
    }
    let (rest, top) = name.rsplit_once('.')?;
    let valid = !rest.is_empty()
        && top.len() >= 2
        && top.chars().all(char::is_alphabetic)
        && rest.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '.');
    let scheme = if port.is_some_and(|port| port % 1000 != 443) { "http" } else { "https" };
    valid.then(|| format!("{scheme}://{text}"))
}

#[cfg(test)]
mod tests {
    use super::as_address;

    #[test]
    fn tells_addresses_from_searches() {
        assert_eq!(as_address("heise.de").as_deref(), Some("https://heise.de"));
        assert_eq!(as_address("nas.example:8080/a").as_deref(), Some("http://nas.example:8080/a"));
        assert_eq!(as_address("nas.example:8443").as_deref(), Some("https://nas.example:8443"));
        assert_eq!(as_address("heise.de/a?b").as_deref(), Some("https://heise.de/a?b"));
        assert_eq!(as_address("localhost:8080").as_deref(), Some("http://localhost:8080"));
        assert_eq!(as_address("192.168.1.1").as_deref(), Some("http://192.168.1.1"));
        assert_eq!(as_address("http://x.test/").as_deref(), Some("http://x.test/"));
        for search in ["wetter", "wetter berlin", "was ist 3.5", "3.5", ""] {
            assert_eq!(as_address(search), None, "{search}");
        }
    }
}
