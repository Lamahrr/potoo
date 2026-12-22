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

/// A new name or folder. An empty name keeps the address as its name.
pub fn edit(url: &str, title: &str, folder: &str) {
    let mut list = LIST.lock().unwrap();
    if let Some(item) = list.iter_mut().find(|item| item.url == url) {
        item.title = if title.trim().is_empty() { url.to_owned() } else { title.trim().to_owned() };
        item.folder = tidy_folder(folder);
        save(&list);
    }
}

/// Renames a folder, and the folders inside it with it. An empty name takes the bookmarks out.
pub fn rename_folder(from: &str, to: &str) {
    let to = tidy_folder(to);
    let inner = format!("{from} / ");
    let mut list = LIST.lock().unwrap();
    for item in list.iter_mut() {
        if item.folder == from {
            item.folder = to.clone();
        } else if let Some(rest) = item.folder.strip_prefix(&inner) {
            item.folder = if to.is_empty() { rest.to_owned() } else { format!("{to} / {rest}") };
        }
    }
    save(&list);
}

/// "a/b" and "a / b " both become "a / b", like the folders taken over from Brave.
fn tidy_folder(folder: &str) -> String {
    folder.split('/').map(str::trim).filter(|part| !part.is_empty()).collect::<Vec<_>>().join(" / ")
}

/// For `shell.js`.
pub fn find(query: &str) -> Vec<Value> {
    LIST.lock().unwrap().iter().filter(|item| matches(item, query)).map(describe).collect()
}

// --- Brave ---

/// Browsers whose bookmarks we can take over, each from Flathub or as a package. Their files look alike.
const SOURCES: [(&str, [&str; 2]); 3] = [
    ("Brave", [".var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser", ".config/BraveSoftware/Brave-Browser"]),
    ("Chrome", [".var/app/com.google.Chrome/config/google-chrome", ".config/google-chrome"]),
    ("Chromium", [".var/app/org.chromium.Chromium/config/chromium", ".config/chromium"]),
];

fn profiles(folders: [&'static str; 2]) -> impl Iterator<Item = PathBuf> {
    let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
    folders
        .into_iter()
        .filter_map(move |folder| fs::read_dir(home.join(folder)).ok())
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n == "Default" || n.starts_with("Profile ")))
}

pub fn brave_profiles() -> impl Iterator<Item = PathBuf> {
    profiles(SOURCES[0].1)
}

fn files(folders: [&'static str; 2]) -> Vec<PathBuf> {
    profiles(folders).flat_map(|path| [path.join("Bookmarks"), path.join("AccountBookmarks")]).filter(|path| path.is_file()).collect()
}

/// The browsers on this computer that have bookmarks.
pub fn sources() -> Vec<&'static str> {
    SOURCES.iter().filter(|(_, folders)| !files(*folders).is_empty()).map(|(name, _)| *name).collect()
}

/// Adds the bookmarks that Brave has and we do not. Returns how many, or `None` if Brave has none.
pub fn import_brave() -> Option<usize> {
    import(&files(SOURCES[0].1))
}

/// The same from every browser there is, for the welcome on the first start.
pub fn import_all() -> Option<usize> {
    import(&SOURCES.iter().flat_map(|(_, folders)| files(*folders)).collect::<Vec<_>>())
}

fn import(files: &[PathBuf]) -> Option<usize> {
    let mut found = Vec::new();
    for path in files {
        let Ok(data) = fs::read(path) else { continue };
        let data: Value = serde_json::from_slice(&data).unwrap_or_default();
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
    fn tidies_folder_names() {
        assert_eq!(tidy_folder(" Arbeit/ Projekte  /"), "Arbeit / Projekte");
        assert_eq!(tidy_folder("  "), "");
    }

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
