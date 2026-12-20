//! Lists the installed extensions. Chromium's own page for them stays empty in our tabs.

use crate::state;
use serde_json::{Value, json};
use std::{fs, path::Path};

const STORE: &str = "https://chromewebstore.google.com/detail/";

fn read(path: &Path) -> Option<Value> {
    let data = fs::read(path).ok()?;
    serde_json::from_slice(data.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&data)).ok()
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
    list.into_iter().map(|(_, item)| item).collect()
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
    let item = json!({ "title": name, "page": page, "url": format!("{STORE}{id}"), "version": manifest["version"] });
    Some((name, item))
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
