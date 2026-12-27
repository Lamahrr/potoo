//! Lists the installed extensions. Chromium's own page for them stays empty in our tabs.

use crate::state;
use serde_json::{Value, json};
use std::{fs, path::Path, sync::Mutex};

const STORE: &str = "https://chromewebstore.google.com/detail/";

fn read(path: &Path) -> Option<Value> {
    let data = fs::read(path).ok()?;
    serde_json::from_slice(data.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&data)).ok()
}

/// The extensions pinned to the bar, as `find` describes them. Kept, because the interface asks often.
static PINNED: Mutex<Option<Vec<Value>>> = Mutex::new(None);

fn pinned_file() -> std::path::PathBuf {
    state::data_dir().join("pinned-extensions.json")
}

fn pinned_ids() -> Vec<String> {
    read(&pinned_file()).and_then(|list| serde_json::from_value(list).ok()).unwrap_or_default()
}

/// For the bar: id, title, icon of each pinned extension that is still there, in pinning order.
pub fn pinned() -> Vec<Value> {
    let mut cache = PINNED.lock().unwrap();
    cache
        .get_or_insert_with(|| {
            let all = find("");
            pinned_ids().iter().filter_map(|id| all.iter().find(|item| item["id"] == **id).cloned()).collect()
        })
        .clone()
}

/// Installing and removing happen in Chromium: the library asks again when it shows the list.
pub fn forget_pinned() {
    *PINNED.lock().unwrap() = None;
}

pub fn pin(id: &str, on: bool) {
    let mut ids = pinned_ids();
    ids.retain(|other| other != id);
    if on {
        ids.push(id.to_owned());
    }
    if let Err(error) = fs::write(pinned_file(), json!(ids).to_string()) {
        eprintln!("potoo: cannot save the pinned extensions: {error}");
    }
    *PINNED.lock().unwrap() = None;
}

/// For `shell.js`, by name.
pub fn find(query: &str) -> Vec<Value> {
    let query = query.trim().to_lowercase();
    let folders = fs::read_dir(state::data_dir().join("profile/Default/Extensions"));
    let mut list: Vec<(String, Value)> = folders
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| describe(&entry.path()))
        .filter(|(name, _)| name.to_lowercase().contains(&query))
        .collect();
    list.sort_by_key(|(name, _)| name.to_lowercase());
    let pinned = pinned_ids();
    list.into_iter()
        .map(|(_, mut item)| {
            item["pinned"] = json!(item["id"].as_str().is_some_and(|id| pinned.iter().any(|other| other == id)));
            item
        })
        .collect()
}

/// `folder` is named after the extension and holds one folder per version.
fn describe(folder: &Path) -> Option<(String, Value)> {
    let id = folder.file_name()?.to_str().filter(|id| id.len() == 32)?;
    let versions = fs::read_dir(folder).ok()?.flatten().map(|entry| entry.path());
    // An update leaves the old version in place for a while.
    let newest = versions
        .filter(|path| path.join("manifest.json").is_file())
        .max_by_key(|path| fs::metadata(path).and_then(|data| data.modified()).ok())?;
    let manifest = read(&newest.join("manifest.json"))?;
    let name = translate(manifest["name"].as_str()?, &newest, &manifest);
    let page = [
        &manifest["action"]["default_popup"],
        &manifest["browser_action"]["default_popup"],
        &manifest["options_ui"]["page"],
        &manifest["options_page"],
    ]
    .into_iter()
    .find_map(|page| page.as_str().filter(|page| !page.is_empty()))
    .map(|page| format!("chrome-extension://{id}/{}", page.trim_start_matches('/')));
    // Its button shows its popup or does something itself, like opening its side panel.
    let button = manifest["action"].is_object() || manifest["browser_action"].is_object();
    let item = json!({
        "id": id,
        "title": name,
        "page": page,
        "button": button,
        "panel": manifest["side_panel"]["default_path"].is_string(),
        "url": format!("{STORE}{id}"),
        "version": manifest["version"],
        "icon": icon(&newest, &manifest),
    });
    Some((name, item))
}

/// The picture of the extension that suits a list row best, as a data URL.
fn icon(folder: &Path, manifest: &Value) -> Option<String> {
    let icons = manifest["icons"].as_object()?;
    let mut sizes: Vec<(u32, &str)> =
        icons.iter().filter_map(|(size, path)| Some((size.parse().ok()?, path.as_str()?))).collect();
    sizes.sort();
    // The smallest one that is still sharp at 20 pixels on a dense screen, else the largest.
    let (_, path) = sizes.iter().find(|(size, _)| *size >= 32).or(sizes.last())?;
    let file = folder.join(path.trim_start_matches('/'));
    // Stays inside the extension's folder.
    if path.contains("..") {
        return None;
    }
    let data = fs::read(&file).ok().filter(|data| data.len() < 256 * 1024)?;
    let mime = match file.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => return None,
    };
    Some(format!("data:{mime};base64,{}", base64(&data)))
}

fn base64(data: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let bits = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        for place in 0..4 {
            if place <= chunk.len() {
                text.push(LETTERS[(bits >> (18 - 6 * place) & 63) as usize] as char);
            } else {
                text.push('=');
            }
        }
    }
    text
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64() {
        assert_eq!(super::base64(b""), "");
        assert_eq!(super::base64(b"f"), "Zg==");
        assert_eq!(super::base64(b"fo"), "Zm8=");
        assert_eq!(super::base64(b"foo"), "Zm9v");
        assert_eq!(super::base64(b"foobar"), "Zm9vYmFy");
    }
}

/// Names like "__MSG_appName__" are kept in a file per language.
fn translate(name: &str, folder: &Path, manifest: &Value) -> String {
    let Some(key) = name.strip_prefix("__MSG_").and_then(|name| name.strip_suffix("__")) else { return name.into() };
    let languages = [state::locale().get(..2).unwrap_or("en"), manifest["default_locale"].as_str().unwrap_or("en")];
    languages
        .into_iter()
        .find_map(|language| {
            let texts = read(&folder.join("_locales").join(language).join("messages.json"))?;
            let (_, text) = texts.as_object()?.iter().find(|(name, _)| name.eq_ignore_ascii_case(key))?;
            Some(text["message"].as_str()?.to_owned())
        })
        .unwrap_or_else(|| name.into())
}
