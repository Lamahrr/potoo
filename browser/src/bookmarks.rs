//! Bookmarks of the new interface, including those taken over from Brave.

use crate::{history, state};
use serde_json::{Value, json};
use std::{
    fs,
    path::PathBuf,
    sync::{LazyLock, Mutex},
};

#[derive(Clone, Debug, PartialEq)]
struct Bookmark {
    url: String,
    title: String,
    /// Empty, or the folder names from the outside in, joined by " / ".
    folder: String,
}

static LIST: LazyLock<Mutex<Vec<Bookmark>>> = LazyLock::new(|| Mutex::new(load()));

const FILE: &str = "bookmarks.json";

fn load() -> Vec<Bookmark> {
    let path = state::data_dir().join(FILE);
    let Ok(data) = fs::read(&path) else { return Vec::new() };
    let saved = serde_json::from_slice::<Vec<Value>>(&data).unwrap_or_else(|error| {
        // The next change would overwrite it.
        eprintln!("potoo: cannot read the bookmarks, keeping them as bookmarks.broken: {error}");
        let _ = fs::copy(&path, path.with_extension("broken"));
        Vec::new()
    });
    saved
        .iter()
        .filter_map(|item| {
            let text = |name: &str| Some(item[name].as_str()?.to_owned());
            Some(Bookmark { url: text("url")?, title: text("title")?, folder: text("folder")? })
        })
        .collect()
}

fn save(list: &[Bookmark]) {
    let data: Vec<Value> = list.iter().map(describe).collect();
    if let Err(error) = history::write(FILE, &json!(data).to_string()) {
        eprintln!("potoo: cannot save the bookmarks: {error}");
    }
}

fn describe(item: &Bookmark) -> Value {
    json!({ "url": item.url, "title": item.title, "folder": item.folder })
}

fn matches(item: &Bookmark, query: &str) -> bool {
    let text = format!("{} {} {}", item.title, item.url, item.folder).to_lowercase();
    query.to_lowercase().split_whitespace().all(|word| text.contains(word))
}

pub fn contains(url: &str) -> bool {
    LIST.lock().unwrap().iter().any(|item| item.url == url)
}

/// Adds the page, or removes it if it is there.
pub fn toggle(url: &str, title: &str) {
    if contains(url) {
        remove(url);
    } else if url.starts_with("http") {
        let title = if title.is_empty() { url } else { title };
        let mut list = LIST.lock().unwrap();
        list.push(Bookmark { url: url.into(), title: title.into(), folder: String::new() });
        save(&list);
    }
}

pub fn remove(url: &str) {
    let mut list = LIST.lock().unwrap();
    list.retain(|item| item.url != url);
    save(&list);
}

/// For `shell.js`.
pub fn find(query: &str) -> Vec<Value> {
    LIST.lock().unwrap().iter().filter(|item| matches(item, query)).map(describe).collect()
}

// --- Brave ---

/// Brave from Flathub or as a package.
pub fn brave_profiles() -> impl Iterator<Item = PathBuf> {
    let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
    [".var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser", ".config/BraveSoftware/Brave-Browser"]
        .into_iter()
        .filter_map(move |folder| fs::read_dir(home.join(folder)).ok())
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n == "Default" || n.starts_with("Profile ")))
}

fn brave_files() -> Vec<PathBuf> {
    brave_profiles().flat_map(|path| [path.join("Bookmarks"), path.join("AccountBookmarks")]).filter(|path| path.is_file()).collect()
}

/// Adds the bookmarks that Brave has and we do not. Returns how many, or `None` if Brave has none.
pub fn import_brave() -> Option<usize> {
    let mut found = Vec::new();
    for path in brave_files() {
        let data: Value = serde_json::from_slice(&fs::read(path).ok()?).unwrap_or_default();
        for (name, root) in data["roots"].as_object().into_iter().flatten() {
            // The bar is where people keep what matters most, so it needs no folder of its own.
            let folder = match name.as_str() {
                "other" => state::tr("Weitere Lesezeichen", "Other bookmarks"),
                "synced" => state::tr("Vom Handy", "From your phone"),
                _ => "",
            };
            collect(root, folder, &mut found);
        }
    }
    if found.is_empty() {
        return None;
    }
    let mut list = LIST.lock().unwrap();
    let before = list.len();
    for item in found {
        if !list.iter().any(|known| known.url == item.url) {
            list.push(item);
        }
    }
    if list.len() > before {
        save(&list);
    }
    Some(list.len() - before)
}

fn collect(node: &Value, folder: &str, found: &mut Vec<Bookmark>) {
    for child in node["children"].as_array().into_iter().flatten() {
        let name = child["name"].as_str().unwrap_or_default();
        if child["type"] == "folder" {
            let folder = if folder.is_empty() { name.to_owned() } else { format!("{folder} / {name}") };
            collect(child, &folder, found);
        } else if let Some(url) = child["url"].as_str().filter(|url| url.starts_with("http")) {
            let title = if name.is_empty() { url } else { name };
            found.push(Bookmark { url: url.into(), title: title.into(), folder: folder.into() });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_nested_folders() {
        let bar = json!({ "type": "folder", "children": [
            { "type": "url", "name": "Heise", "url": "https://heise.de/" },
            { "type": "folder", "name": "Arbeit", "children": [
                { "type": "folder", "name": "Alt", "children": [{ "type": "url", "name": "", "url": "http://x.test/" }] },
                { "type": "url", "name": "Skript", "url": "javascript:alert(1)" },
            ]},
        ]});
        let mut found = Vec::new();
        collect(&bar, "", &mut found);
        let item = |url: &str, title: &str, folder: &str| Bookmark { url: url.into(), title: title.into(), folder: folder.into() };
        assert_eq!(found, [item("https://heise.de/", "Heise", ""), item("http://x.test/", "http://x.test/", "Arbeit / Alt")]);
        assert!(matches(&found[1], "arbeit X.test"));
        assert!(!matches(&found[1], "arbeit heise"));
    }
}
