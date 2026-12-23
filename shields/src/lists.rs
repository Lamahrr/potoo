//! Filter list catalog, download and on-disk cache.

use std::{fs, io, path::Path, sync::Mutex, time::Duration};

pub struct List {
    pub id: &'static str,
    pub url: &'static str,
    /// Trusted lists may use uBlock's `trusted-*` scriptlets.
    pub trusted: bool,
}

macro_rules! ubo {
    ($($name:literal),* $(,)?) => { [$(List {
        id: concat!("ubo-", $name),
        url: concat!("https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/", $name, ".txt"),
        trusted: true,
    }),*] };
}
macro_rules! brave {
    ($($name:literal),* $(,)?) => { [$(List {
        id: $name,
        url: concat!("https://raw.githubusercontent.com/brave/adblock-lists/master/", $name, ".txt"),
        trusted: true,
    }),*] };
}
macro_rules! other {
    ($($id:literal => $url:literal),* $(,)?) => { [$(List { id: $id, url: $url, trusted: false }),*] };
}

static UBO: &[List] = &ubo![
    "filters",
    "filters-2020",
    "filters-2021",
    "filters-2022",
    "filters-2023",
    "filters-2024",
    "filters-2025",
    "filters-2026",
    "filters-general",
    "badware",
    "resource-abuse",
    "unbreak",
    "quick-fixes",
    "ubo-link-shorteners",
    "privacy",
    "annoyances-cookies",
];
static BRAVE: &[List] = &brave![
    "brave-unbreak",
    "brave-lists/brave-specific",
    "brave-lists/brave-social",
    "brave-lists/brave-unbreak",
    "brave-lists/brave-sugarcoat",
    "brave-lists/brave-firstparty",
    "brave-lists/brave-firstparty-regional",
    "brave-lists/brave-cookie-specific",
    "brave-lists/brave-elc-resources",
    "brave-lists/brave-cookie-notice-blocker-exceptions",
];
/// Potoo's own corrections, for breakage the lists cause. Raise `FIXES_VERSION` with every change,
/// so that engines compiled before are compiled again.
pub const FIXES: &str = "\
! Google's cookie question waits for this request before it saves the choice (brave-firstparty blocks it)
@@||play.google.com/log?$domain=consent.google.com|consent.youtube.com
";
pub const FIXES_VERSION: &str = "1";

static OTHER: &[List] = &other![
    "easylist" => "https://easylist.to/easylist/easylist.txt",
    "easyprivacy" => "https://easylist.to/easylist/easyprivacy.txt",
    "easylist-germany" => "https://easylist-downloads.adblockplus.org/easylistgermany.txt",
    "urlhaus" => "https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-agh-online.txt",
    "fanboy-cookies" => "https://secure.fanboy.co.nz/fanboy-cookiemonster_ubo.txt",
    "fanboy-mobile-promos" => "https://secure.fanboy.co.nz/fanboy-mobile-notifications.txt",
    // Not enabled in Brave by default: strips tracking parameters from links.
    "adguard-url-tracking" => "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/filters/filter_17_TrackParam/filter.txt",
];

pub fn all() -> impl Iterator<Item = &'static List> {
    UBO.iter().chain(BRAVE).chain(OTHER)
}

pub fn file_name(list: &List) -> String {
    format!("{}.txt", list.id.replace('/', "_"))
}

/// Downloads every list into `dir`. A list that fails keeps its previous copy.
/// Returns the ids that failed.
pub fn download(dir: &Path) -> io::Result<Vec<&'static str>> {
    fs::create_dir_all(dir)?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(60)))
        .user_agent("Mozilla/5.0")
        .build()
        .into();
    let queue = Mutex::new(all().collect::<Vec<_>>());
    let failed = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..8 {
            scope.spawn(|| {
                loop {
                    let next = queue.lock().unwrap().pop();
                    let Some(list) = next else { break };
                    if let Err(error) = fetch(&agent, list, dir) {
                        eprintln!("potoo: list {} failed: {error}", list.id);
                        failed.lock().unwrap().push(list.id);
                    }
                }
            });
        }
    });
    Ok(failed.into_inner().unwrap())
}

fn fetch(agent: &ureq::Agent, list: &List, dir: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let text = agent
        .get(list.url)
        .call()?
        .body_mut()
        .with_config()
        .limit(64 * 1024 * 1024)
        .read_to_string()?;
    // A captive portal or error page must not replace a good list.
    if text.trim_start().starts_with('<') {
        return Err("got HTML instead of a filter list".into());
    }
    crate::write_atomic(&dir.join(file_name(list)), text.as_bytes())?;
    Ok(())
}
