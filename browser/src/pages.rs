//! What page.js and the browser tell each other: parts of a page the user has clicked away, and the
//! mini window for videos. Runs on the UI thread; no list is locked while CEF is called.

use crate::{history, shell, state};
use cef::*;
use serde_json::{Map, Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

/// Messages from and to page.js.
pub const HEARD_MESSAGE: &str = "potoo-page-heard";
pub const TELL_MESSAGE: &str = "potoo-page";

const FILE: &str = "hidden.json";
/// Rules for one site at most, and the most text for them. Every page process reads them all.
const MOST_RULES: usize = 300;
const MOST_TEXT: usize = 64 * 1024;

/// The rules of page.js for each site. Page processes know those from when the browser started, so
/// that nothing flashes up, and are told of changes with every page.
static HIDDEN: LazyLock<Mutex<Map<String, Value>>> = LazyLock::new(|| {
    // Page processes of the Flatpak read a copy (state::share_with_pages)
    let dir = if state::is_page_process() { state::pages_dir() } else { state::data_dir() };
    let saved = fs::read(dir.join(FILE)).unwrap_or_default();
    Mutex::new(serde_json::from_slice(&saved).unwrap_or_default())
});
static CHANGED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

struct Video {
    frame: Frame,
    name: String,
    playing: bool,
    loud: bool,
    area: i64,
    mini: bool,
}

#[derive(Default)]
struct Page {
    /// How many rules there were when the user began choosing, and how many there are now
    picking: Option<(usize, usize)>,
    /// The user started choosing with Potoo. Without that, a page may not save rules: it could
    /// otherwise fill the file that every page process reads.
    asked: bool,
    videos: Vec<Video>,
    /// When a video came back from the mini window. Only then may the page bring its tab forward.
    left_mini: Option<Instant>,
}

static PAGES: LazyLock<Mutex<HashMap<i32, Page>>> = LazyLock::new(Default::default);

fn with<T>(browser: i32, f: impl FnOnce(&mut Page) -> T) -> T {
    f(PAGES.lock().unwrap().entry(browser).or_default())
}

fn name(frame: &Frame) -> String {
    CefString::from(&frame.identifier()).to_string()
}

fn url(frame: &Frame) -> String {
    CefString::from(&frame.url()).to_string()
}

fn tell(frame: &Frame, what: &str, data: &str) {
    let Some(mut message) = process_message_create(Some(&TELL_MESSAGE.into())) else { return };
    if let Some(list) = message.argument_list() {
        list.set_string(0, Some(&what.into()));
        list.set_string(1, Some(&data.into()));
    }
    frame.send_process_message(ProcessId::RENDERER, Some(&mut message));
}

pub fn forget(browser: i32) {
    PAGES.lock().unwrap().remove(&browser);
}

/// A new document has begun in `frame`.
pub fn new_page(browser: i32, frame: &Frame) {
    if frame.is_main() != 0 {
        forget(browser);
    } else {
        let this = name(frame);
        with(browser, |page| page.videos.retain(|video| video.name != this));
    }
    if let Some(site) = state::site_of(&url(frame)).filter(|site| CHANGED.lock().unwrap().contains(site)) {
        tell(frame, "rules", &rules(&site));
    }
}

/// In page processes too, for new pages.
pub fn rules(site: &str) -> String {
    HIDDEN.lock().unwrap().get(site).map_or("[]".into(), Value::to_string)
}

/// Before page processes are forked from this one and may no longer read files.
pub fn load() {
    LazyLock::force(&HIDDEN);
}

/// `private`: keep nothing.
pub fn heard(browser: &Browser, frame: &Frame, private: bool, message: &ProcessMessage) -> Option<()> {
    let list = message.argument_list()?;
    let [what, data] = [0, 1].map(|at| CefString::from(&list.string(at)).to_string());
    let id = browser.identifier();
    // Only what the user started, and only on the page itself
    let asked = || frame.is_main() != 0 && with(id, |page| page.asked);
    match &*what {
        "picking" if asked() => {
            let count = data.parse().ok()?;
            with(id, |page| page.picking = Some((count, count)));
        }
        "picked" => with(id, |page| (page.picking, page.asked) = (None, false)),
        "rules" if asked() => {
            let list: Vec<Value> = serde_json::from_str(&data).ok()?;
            if list.len() > MOST_RULES || data.len() > MOST_TEXT {
                return None;
            }
            with(id, |page| {
                if let Some((_, count)) = &mut page.picking {
                    *count = list.len();
                }
            });
            if !private {
                set_rules(&state::site_of(&url(frame))?, list);
            }
        }
        "video" => {
            let data: Value = serde_json::from_str(&data).ok()?;
            let flag = |name: &str| data[name] == true;
            let video = Video {
                frame: frame.clone(),
                name: name(frame),
                playing: flag("playing"),
                loud: flag("loud"),
                area: data["area"].as_i64().unwrap_or_default(),
                mini: flag("mini"),
            };
            with(id, |page| {
                if !video.mini && page.videos.iter().any(|other| other.name == video.name && other.mini) {
                    page.left_mini = Some(Instant::now());
                }
                page.videos.retain(|other| other.name != video.name);
                page.videos.push(video);
            });
        }
        // "Back to the tab" in the mini window, not whenever a page likes
        "back" if with(id, |page| page.left_mini.take().is_some_and(|at| at.elapsed() < Duration::from_secs(3))) => shell::show_tab_of(browser),
        _ => return None,
    }
    shell::render();
    Some(())
}

fn set_rules(site: &str, list: Vec<Value>) {
    let data = {
        let mut hidden = HIDDEN.lock().unwrap();
        if list.is_empty() {
            hidden.remove(site);
        } else {
            hidden.insert(site.into(), Value::Array(list));
        }
        serde_json::to_string(&*hidden).unwrap_or_default()
    };
    CHANGED.lock().unwrap().insert(site.into());
    if let Err(error) = history::write(FILE, &data) {
        eprintln!("potoo: cannot save {FILE}: {error}");
    }
    state::share_with_pages();
}

/// How much is hidden on the site of a page.
pub fn hidden_on(url: &str) -> usize {
    let site = state::site_of(url).unwrap_or_default();
    HIDDEN.lock().unwrap().get(&site).and_then(Value::as_array).map_or(0, Vec::len)
}

/// Brings everything back.
pub fn show_all(site: &str) {
    set_rules(site, Vec::new());
    for browser in shell::tabs_on(site) {
        if let Some(frame) = browser.main_frame() {
            tell(&frame, "rules", "[]");
        }
    }
}

/// Site and number, for the settings.
pub fn describe_hidden() -> Vec<Value> {
    HIDDEN.lock().unwrap().iter().map(|(site, list)| json!([site, list.as_array().map_or(0, Vec::len)])).collect()
}

// --- Choosing what to hide ---

pub fn pick(browser: &Browser) {
    if let Some(frame) = browser.main_frame().filter(|frame| url(frame).starts_with("http")) {
        with(browser.identifier(), |page| page.asked = true);
        tell(&frame, "pick", "");
    }
}

pub fn answer(browser: &Browser, answer: &str) {
    let Some(frame) = browser.main_frame() else { return };
    if answer == "deny" {
        tell(&frame, "undo", "");
    } else {
        tell(&frame, "done", "");
        with(browser.identifier(), |page| (page.picking, page.asked) = (None, false));
    }
}

/// For the header in `shell.js`.
pub fn describe_picking(browser: i32) -> Option<Value> {
    let (before, now) = PAGES.lock().unwrap().get(&browser)?.picking?;
    Some(json!({ "pick": true, "id": browser, "count": now.saturating_sub(before) }))
}

// --- The mini window ---

/// "": no video, "video": there is one, "mini": it has its own window.
pub fn describe_video(browser: i32) -> &'static str {
    match PAGES.lock().unwrap().get(&browser) {
        Some(page) if page.videos.iter().any(|video| video.mini) => "mini",
        Some(page) if !page.videos.is_empty() => "video",
        _ => "",
    }
}

/// Whether someone is watching it, and not just an ad flickering by.
pub fn is_watched(browser: i32) -> bool {
    PAGES.lock().unwrap().get(&browser).is_some_and(|page| page.videos.iter().any(|video| video.playing && video.loud))
}

pub fn toggle_mini(browser: &Browser) {
    if describe_video(browser.identifier()) == "mini" {
        close_mini(browser);
    } else {
        open_mini(browser);
    }
}

pub fn close_mini(browser: &Browser) {
    let frame = with(browser.identifier(), |page| page.videos.iter().find(|video| video.mini).map(|video| video.frame.clone()));
    if let Some(frame) = frame {
        tell(&frame, "mini", "close");
    }
}

/// Chromium only allows it after a click into the page. The user has clicked our button instead,
/// and the tools for developers can pass that on.
pub fn open_mini(browser: &Browser) -> Option<()> {
    let frame = with(browser.identifier(), |page| {
        page.videos.iter().max_by_key(|video| (video.playing, video.area)).map(|video| video.frame.clone())
    });
    let frame = frame.or_else(|| browser.main_frame()).filter(|frame| frame.is_valid() != 0)?;
    let host = browser.host()?;
    if frame.is_main() != 0 {
        click(&host, None);
    } else {
        // An embedded player of another site is a page process of its own.
        let registration = host.add_dev_tools_message_observer(Some(&mut FrameObserver::new(url(&frame))));
        *OBSERVING.lock().unwrap() = registration;
        click(&host, None);
        let on = json!({ "id": 2, "method": "Target.setAutoAttach", "params": { "autoAttach": true, "waitForDebuggerOnStart": false, "flatten": true } });
        host.send_dev_tools_message(Some(on.to_string().as_bytes()));
    }
    tell(&frame, "mini", "open");
    Some(())
}

/// Dropping it ends the observation.
static OBSERVING: Mutex<Option<Registration>> = Mutex::new(None);

fn click(host: &BrowserHost, session: Option<&str>) {
    let mut message = json!({ "id": 1, "method": "Runtime.evaluate", "params": { "expression": "0", "userGesture": true } });
    if let Some(session) = session {
        message["sessionId"] = json!(session);
    }
    host.send_dev_tools_message(Some(message.to_string().as_bytes()));
}

wrap_dev_tools_message_observer! {
    struct FrameObserver {
        url: String,
    }

    impl DevToolsMessageObserver {
        fn on_dev_tools_event(&self, browser: Option<&mut Browser>, method: Option<&CefString>, params: Option<&[u8]>) {
            if method.is_none_or(|method| method.to_string() != "Target.attachedToTarget") {
                return;
            }
            let params: Value = params.and_then(|params| serde_json::from_slice(params).ok()).unwrap_or_default();
            // Only this one: others could use the click to open windows.
            if params["targetInfo"]["url"].as_str() == Some(&self.url)
                && let (Some(host), Some(session)) = (browser.and_then(|browser| browser.host()), params["sessionId"].as_str())
            {
                click(&host, Some(session));
            }
        }
    }
}
