//! What the user can choose in the new interface. Saved in settings.json.

use crate::{app, history, pages, search, state};
use cef::*;
use serde_json::{Value, json};
use std::{
    fs,
    sync::{LazyLock, Mutex},
};

/// Name, title and address of the search engines. The first one is the default.
const ENGINES: &[(&str, &str, &str)] = &[
    ("startpage", "Startpage", "https://www.startpage.com/sp/search?query="),
    ("duckduckgo", "DuckDuckGo", "https://duckduckgo.com/?q="),
    ("brave", "Brave Search", "https://search.brave.com/search?q="),
    ("ecosia", "Ecosia", "https://www.ecosia.org/search?q="),
    ("google", "Google", "https://www.google.com/search?q="),
    ("bing", "Bing", "https://www.bing.com/search?q="),
];

fn defaults() -> Value {
    json!({
        "search": ENGINES[0].0,
        "theme": "system",
        // The colour of the interface: "none", or a hue (0 to 359) and how much of it (0 to 100), like "300 60"
        "tint": "none",
        "tintWhere": "all",
        "restore": true,
        // What the bird does besides sitting there
        "antics": true,
        "askFolder": false,
        // A video goes on in the mini window when the user looks at another tab
        "autoMini": false,
        // Tabs not looked at for 30 minutes give their memory back
        "sleepTabs": true,
        "thirdParty": false,
    })
}

static VALUES: LazyLock<Mutex<Value>> = LazyLock::new(|| {
    let saved = fs::read(state::data_dir().join("settings.json")).unwrap_or_default();
    let saved: Value = serde_json::from_slice(&saved).unwrap_or_default();
    let mut values = defaults();
    for (name, value) in values.as_object_mut().expect("an object") {
        if allowed(name, &saved[name]) {
            *value = saved[name].clone();
        }
    }
    Mutex::new(values)
});

fn allowed(name: &str, value: &Value) -> bool {
    match name {
        "search" => ENGINES.iter().any(|engine| value == engine.0),
        "theme" => ["system", "light", "dark"].iter().any(|theme| value == theme),
        "tint" => value.as_str().is_some_and(|tint| {
            tint == "none" || tint.split_once(' ').is_some_and(|(hue, amount)| hue.parse().is_ok_and(|hue: u16| hue < 360) && amount.parse().is_ok_and(|amount: u16| amount <= 100))
        }),
        // Everywhere, only on the bars, or everywhere but there
        "tintWhere" => ["all", "bars", "rest"].iter().any(|place| value == place),
        _ => value.is_boolean() && !defaults()[name].is_null(),
    }
}

pub fn on(name: &str) -> bool {
    VALUES.lock().unwrap()[name] == true
}

pub fn set(name: &str, value: &Value) {
    if !allowed(name, value) {
        return;
    }
    let data = {
        let mut values = VALUES.lock().unwrap();
        values[name] = value.clone();
        values.to_string()
    };
    if let Err(error) = history::write("settings.json", &data) {
        eprintln!("potoo: cannot save settings.json: {error}");
    }
    if let Some(context) = request_context_get_global_context() {
        apply(&context);
    }
}

/// The colour of the interface and where it goes, for `paint` in shell.js.
pub fn tint() -> Value {
    let values = VALUES.lock().unwrap();
    json!([values["tint"], values["tintWhere"]])
}

/// Title and address of the chosen search engine.
pub fn search_engine() -> (&'static str, &'static str) {
    let values = VALUES.lock().unwrap();
    let engine = ENGINES.iter().find(|engine| values["search"] == engine.0).unwrap_or(&ENGINES[0]);
    (engine.1, engine.2)
}

/// For the settings page of `shell.js`.
pub fn describe() -> Value {
    let engines: Vec<Value> = ENGINES.iter().map(|(id, title, _)| json!([id, title])).collect();
    json!({ "values": *VALUES.lock().unwrap(), "engines": engines, "sites": state::off_sites_list(), "hidden": pages::describe_hidden(), "search": search::describe(&ENGINES) })
}

/// Hands the settings, and what we think every user wants, to Chromium.
pub fn apply(context: &RequestContext) {
    let theme = match VALUES.lock().unwrap()["theme"].as_str() {
        Some("light") => ColorVariant::LIGHT,
        Some("dark") => ColorVariant::DARK,
        _ => ColorVariant::SYSTEM,
    };
    context.set_chrome_color_scheme(theme, app::THEME_COLOR);
    // 1 blocks cookies of other sites than the visited one.
    app::prefer(context, "profile.cookie_controls_mode", &|value| value.set_int(!on("thirdParty") as i32));
    // Video calls must not tell a page the address of this computer in the home network.
    app::prefer(context, "webrtc.ip_handling_policy", &|value| {
        value.set_string(Some(&"default_public_interface_only".into()))
    });
    // Potoo keeps its own history. Chromium's own would stay after "clear history".
    app::prefer(context, "history.saving_disabled", &|value| value.set_bool(1));
    // Chrome's own address bar is out of sight, but would send Google the address of every page of results.
    app::prefer(context, "search.suggest_enabled", &|value| value.set_bool(0));
    app::prefer(context, "spellcheck.dictionaries", &|value| {
        let Some(mut list) = list_value_create() else { return 0 };
        list.set_string(0, Some(&"de".into()));
        list.set_string(1, Some(&"en-US".into()));
        value.set_list(Some(&mut list))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours() {
        for (tint, good) in [("none", true), ("0 0", true), ("359 100", true), ("360 1", false), ("1 101", false), ("1", false), ("1 2 3", false), ("-1 5", false), ("", false), ("1 2;x", false)] {
            assert_eq!(allowed("tint", &json!(tint)), good, "{tint}");
        }
        assert!(!allowed("tint", &json!(5)) && allowed("tintWhere", &json!("bars")) && !allowed("tintWhere", &json!("top")));
    }
}
