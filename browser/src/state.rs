//! State shared inside one process: the rules and the sites they are off for.

use cef::*;
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{
        LazyLock, Mutex, OnceLock, RwLock,
        atomic::{AtomicU64, Ordering},
    },
};
use potoo_shields::{Shields, Store};

/// Name of the .desktop file, without its ending.
pub const APP_ID: &str = "potoo-browser";

pub static ENGINE: RwLock<Option<Shields>> = RwLock::new(None);
pub static BLOCKED: AtomicU64 = AtomicU64::new(0);
/// Blocked requests per visited site since it was last loaded.
static BLOCKED_ON: LazyLock<Mutex<HashMap<String, u64>>> = LazyLock::new(Default::default);
static OFF_SITES: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

fn data_home() -> PathBuf {
    std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| {
        PathBuf::from(std::env::var_os("HOME").expect("HOME is set")).join(".local/share")
    })
}

/// The data folder and the one from when the browser was still called Violet.
fn data_dirs() -> (PathBuf, PathBuf) {
    // Named after the time when the old interface was still there, with a profile of its own.
    let suffix = "-neu";
    let named = |name| data_home().join(format!("{name}-browser{suffix}"));
    (named("potoo"), named("violet"))
}

pub fn data_dir() -> PathBuf {
    let (current, old) = data_dirs();
    // Only while a running Violet keeps `adopt_old_data` from moving it.
    if !current.exists() && old.exists() { old } else { current }
}

/// Takes over the data folder from before the renaming. While a browser still uses it, it stays in
/// place: this launch then ends up as a tab in that browser.
pub fn adopt_old_data() {
    let (current, old) = data_dirs();
    if current.exists() || !old.exists() || in_use(&old.join("profile")) {
        return;
    }
    if let Err(error) = fs::rename(&old, &current) {
        eprintln!("potoo: cannot take over {}: {error}", old.display());
    }
}

/// Chromium marks a profile in use with a link named "SingletonLock" to "<computer>-<process>".
fn in_use(profile: &Path) -> bool {
    fs::read_link(profile.join("SingletonLock")).is_ok_and(|lock| {
        let lock = lock.to_string_lossy();
        lock.rsplit('-').next().is_some_and(|pid| Path::new("/proc").join(pid).exists())
    })
}

pub fn store() -> Store {
    Store::new(data_dir().join("shields"))
}

/// In a Flatpak, updates come from there, and page processes are started anew in a sandbox of their own.
pub fn in_flatpak() -> bool {
    Path::new("/.flatpak-info").exists()
}

/// Where page processes in the Flatpak find what they need: their sandbox shows them only this folder
/// (`ZYPAK_EXPOSE_WIDEVINE_PATH` in flatpak/potoo.sh), not the profile.
pub const PAGES_DIR_SWITCH: &str = "potoo-pages-dir";
static PAGES_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn pages_dir() -> PathBuf {
    // zypak exposes only a folder with this name (see flatpak/potoo.sh)
    PAGES_DIR.get().cloned().unwrap_or_else(|| data_dir().join("for-pages/WidevineCdm"))
}

/// Whether this is a page process of the Flatpak, see `use_pages_dir`.
pub fn is_page_process() -> bool {
    PAGES_DIR.get().is_some()
}

/// For a page process of the Flatpak: reads from `dir` instead of the data folder.
pub fn use_pages_dir(dir: &str) {
    let _ = PAGES_DIR.set(PathBuf::from(dir));
    if let Some(shields) = Store::new(dir).load() {
        *ENGINE.write().unwrap() = Some(shields);
    }
}

/// Puts the current rules where page processes of the Flatpak can read them. They pick them up when they start.
pub fn share_with_pages() {
    if !in_flatpak() {
        return;
    }
    let dir = pages_dir();
    let _ = fs::create_dir_all(&dir);
    for from in [store().engine_path(), data_dir().join("hidden.json"), data_dir().join(crate::search::FILE)] {
        let Some(name) = from.file_name() else { continue };
        let to = dir.join(name);
        // A new file, not the old one changed: pages that already read it keep theirs
        let _ = fs::remove_file(&to);
        if from.exists() && fs::hard_link(&from, &to).is_err() {
            let _ = fs::copy(&from, &to);
        }
    }
}

pub fn locale() -> &'static str {
    match std::env::var("LANG") {
        Ok(lang) if lang.starts_with("de") => "de",
        _ => "en-US",
    }
}

/// Words for the user: German where the system speaks it, English everywhere else.
pub fn tr(german: &'static str, english: &'static str) -> &'static str {
    if locale() == "de" { german } else { english }
}

pub fn switch(command_line: &CommandLine, name: &str) -> String {
    CefString::from(&command_line.switch_value(Some(&CefString::from(name)))).to_string()
}

/// Loads the compiled rules from disk. Returns whether that worked.
pub fn load_engine() -> bool {
    let loaded = store().load();
    let ok = loaded.is_some();
    if ok {
        *ENGINE.write().unwrap() = loaded;
    }
    ok
}

/// Downloads fresh lists. Page processes pick them up after a restart.
pub fn update_engine() -> bool {
    match store().update() {
        Ok(shields) => {
            *ENGINE.write().unwrap() = Some(shields);
            share_with_pages();
            true
        }
        Err(error) => {
            eprintln!("potoo: updating the filter rules failed: {error}");
            false
        }
    }
}

pub fn count_blocked(top: &str) {
    BLOCKED.fetch_add(1, Ordering::Relaxed);
    if let Some(site) = site_of(top) {
        *WEEK.lock().unwrap().sites.entry(site.clone()).or_default() += 1;
        *BLOCKED_ON.lock().unwrap().entry(site).or_default() += 1;
    }
}

// --- Its birthday ---

/// The day Potoo first ran with this profile, "2026-12-19". Profiles from before it was noted
/// count from when their folder was made; a new one from `today`, as the interface names it.
pub fn born(today: &str) -> String {
    let path = data_dir().join("born");
    if let Ok(day) = fs::read_to_string(&path)
        && day.trim().len() == 10
    {
        return day.trim().to_owned();
    }
    let made = fs::metadata(data_dir().join("profile")).and_then(|folder| folder.created()).ok();
    let day = made.map(civil_day).filter(|day| day.as_str() < today).unwrap_or_else(|| today.to_owned());
    if let Err(error) = fs::write(&path, &day) {
        eprintln!("potoo: cannot note the birthday: {error}");
    }
    day
}

/// The date of a moment, in UTC, as "2026-12-19".
fn civil_day(time: std::time::SystemTime) -> String {
    let days = time.duration_since(std::time::UNIX_EPOCH).map_or(0, |since| since.as_secs() / 86_400) as i64;
    // Howard Hinnant's days_to_civil
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + (month <= 2) as i64;
    format!("{year:04}-{month:02}-{day:02}")
}

#[cfg(test)]
mod birthday_tests {
    use super::civil_day;
    use std::time::{Duration, UNIX_EPOCH};

    #[test]
    fn dates() {
        assert_eq!(civil_day(UNIX_EPOCH), "1970-01-01");
        assert_eq!(civil_day(UNIX_EPOCH + Duration::from_secs(1_766_361_600)), "2025-12-22");
        assert_eq!(civil_day(UNIX_EPOCH + Duration::from_secs(951_782_400)), "2000-02-29");
    }
}

// --- The week in review ---

/// What the bird ate this week, and the summary of the last one until it has told it.
#[derive(Default)]
struct Week {
    /// The Monday it began, as the interface names it: "2026-12-21".
    name: String,
    /// `total_blocked()` when it began.
    start: u64,
    sites: HashMap<String, u64>,
    last: Option<serde_json::Value>,
}

static WEEK: LazyLock<Mutex<Week>> = LazyLock::new(|| Mutex::new(load_week()));

fn week_path() -> PathBuf {
    data_dir().join("blocked-week.json")
}

fn load_week() -> Week {
    let saved: serde_json::Value =
        fs::read(week_path()).ok().and_then(|data| serde_json::from_slice(&data).ok()).unwrap_or_default();
    Week {
        name: saved["name"].as_str().unwrap_or_default().to_owned(),
        start: saved["start"].as_u64().unwrap_or_default(),
        sites: saved["sites"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(site, count)| Some((site.clone(), count.as_u64()?)))
            .collect(),
        last: Some(saved["last"].clone()).filter(|last| last.is_object()),
    }
}

fn save_week(week: &Week) {
    let data = serde_json::json!({ "name": week.name, "start": week.start, "sites": week.sites, "last": week.last });
    if let Err(error) = fs::write(week_path(), data.to_string()) {
        eprintln!("potoo: cannot save the week in review: {error}");
    }
}

fn favourite(sites: &HashMap<String, u64>) -> Option<&String> {
    sites.iter().max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0))).map(|(site, _)| site)
}

/// This week so far, and the last one if the bird has not told about it yet. Starts a new week when
/// `name`, the Monday of this one, has changed.
pub fn week(name: &str) -> serde_json::Value {
    let total = total_blocked();
    let mut week = WEEK.lock().unwrap();
    if week.name != name {
        // Only a full week before this one is worth telling about, and only if anything was eaten.
        let eaten = total.saturating_sub(week.start);
        week.last = (!week.name.is_empty() && eaten > 0)
            .then(|| serde_json::json!({ "eaten": eaten, "site": favourite(&week.sites) }));
        week.name = name.to_owned();
        week.start = total;
        week.sites.clear();
        save_week(&week);
    }
    serde_json::json!({ "eaten": total.saturating_sub(week.start), "site": favourite(&week.sites), "last": week.last })
}

/// What the bird keeps: the beaten ad boss, the best night flight, how often it has asked for a snack, and the
/// version it has last seen.
pub fn keepsakes() -> serde_json::Value {
    let saved = fs::read(data_dir().join("keepsakes.json")).unwrap_or_default();
    let saved: serde_json::Value = serde_json::from_slice(&saved).unwrap_or_default();
    serde_json::json!({ "boss": saved["boss"] == true, "flight": saved["flight"].as_u64().unwrap_or(0), "snack": saved["snack"].as_u64().unwrap_or(0),
        "version": saved["version"].as_str(), "updated": saved["version"] != env!("CARGO_PKG_VERSION") })
}

/// Notes the beaten boss, a night flight if it is the best yet, or that the bird knows this version.
pub fn keep(name: &str, value: &serde_json::Value) {
    let mut kept = keepsakes();
    match name {
        "boss" => kept["boss"] = serde_json::json!(true),
        "flight" => match value.as_u64() {
            Some(score) if score > kept["flight"].as_u64().unwrap_or(0) && score < 1_000_000 => kept["flight"] = serde_json::json!(score),
            _ => return,
        },
        "snack" => match value.as_u64() {
            Some(times) => kept["snack"] = serde_json::json!(times.min(3)),
            None => return,
        },
        "version" => kept["version"] = serde_json::json!(env!("CARGO_PKG_VERSION")),
        _ => return,
    }
    kept.as_object_mut().unwrap().remove("updated");
    if let Err(error) = fs::write(data_dir().join("keepsakes.json"), kept.to_string()) {
        eprintln!("potoo: cannot save keepsakes.json: {error}");
    }
}

/// The bird has told about the last week.
pub fn told_week() {
    let mut week = WEEK.lock().unwrap();
    week.last = None;
    save_week(&week);
}

/// Blocked before this start.
static EARLIER: LazyLock<u64> =
    LazyLock::new(|| fs::read_to_string(total_path()).ok().and_then(|text| text.parse().ok()).unwrap_or(0));

fn total_path() -> PathBuf {
    data_dir().join("blocked-total")
}

pub fn total_blocked() -> u64 {
    *EARLIER + BLOCKED.load(Ordering::Relaxed)
}

/// Blocked since the first time Potoo was open on `day`, which the interface names in local time.
pub fn blocked_today(day: &str) -> u64 {
    let path = data_dir().join("blocked-day");
    let total = total_blocked();
    let saved = fs::read_to_string(&path).unwrap_or_default();
    if let Some((before, start)) = saved.split_once(' ')
        && before == day
        && let Ok(start) = start.trim().parse::<u64>()
    {
        return total.saturating_sub(start);
    }
    if let Err(error) = fs::write(&path, format!("{day} {total}")) {
        eprintln!("potoo: cannot save the number of today's blocked requests: {error}");
    }
    0
}

pub fn save_total() {
    if let Err(error) = fs::write(total_path(), total_blocked().to_string()) {
        eprintln!("potoo: cannot save the number of blocked requests: {error}");
    }
    let week = WEEK.lock().unwrap();
    if !week.name.is_empty() {
        save_week(&week);
    }
}

pub fn reset_blocked(top: &str) {
    if let Some(site) = site_of(top) {
        BLOCKED_ON.lock().unwrap().remove(&site);
    }
}

pub fn blocked_on(site: &str) -> u64 {
    BLOCKED_ON.lock().unwrap().get(site).copied().unwrap_or(0)
}

// --- Sites with shields off ---

/// The part of a URL that shields are switched by: its host without "www.".
pub fn site_of(url: &str) -> Option<String> {
    if !url.starts_with("http") {
        return None;
    }
    let (_, host, _) = potoo_shields::cname::split_host(url)?;
    Some(host.strip_prefix("www.").unwrap_or(host).to_ascii_lowercase())
}

pub fn is_off(url: &str) -> bool {
    site_of(url).is_some_and(|site| OFF_SITES.lock().unwrap().contains(&site))
}

/// Comma-separated, as passed to page processes.
pub fn off_sites() -> String {
    OFF_SITES.lock().unwrap().iter().map(String::as_str).collect::<Vec<_>>().join(",")
}

pub fn off_sites_list() -> Vec<String> {
    OFF_SITES.lock().unwrap().iter().cloned().collect()
}

pub fn set_off_sites(list: &str) {
    *OFF_SITES.lock().unwrap() =
        list.split([',', '\n']).filter(|site| !site.is_empty()).map(str::to_owned).collect();
}

fn off_sites_path() -> PathBuf {
    data_dir().join("shields-off.txt")
}

pub fn load_off_sites() {
    if let Ok(text) = fs::read_to_string(off_sites_path()) {
        set_off_sites(&text);
    }
}

pub fn toggle_site(site: &str) {
    let text = {
        let mut sites = OFF_SITES.lock().unwrap();
        if !sites.remove(site) {
            sites.insert(site.to_owned());
        }
        sites.iter().map(|site| format!("{site}\n")).collect::<String>()
    };
    if let Err(error) = fs::write(off_sites_path(), text) {
        eprintln!("potoo: cannot save the site settings: {error}");
    }
}
