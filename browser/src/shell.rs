//! Potoo's own window: tabs on the left, the page as a card, one floating search box.
//!
//! One web view (`shell/`) draws the whole window. The pages are separate views on top of it.
//! Everything here runs on the UI thread. CEF may call back into this module while it handles a
//! call, so `SHELL` must never be locked during calls that change views.

use crate::{app, bookmarks, downloads, extensions, history, logins, network, pages, permissions, printing, search, settings, state, updates, vault};
use cef::*;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const SCHEME: &str = "potoo";
pub const ORIGIN: &str = "potoo://shell/";
/// The opened sidebar: the same page in a view of its own, above the tabs.
pub const MENU: &str = "potoo://shell/menu";
/// Name of the messages from the interface.
pub const MESSAGE: &str = "potoo-shell";

// Sizes shared with shell.css.
const SIDEBAR: i32 = 56;
const MENU_WIDTH: i32 = 248;
const HEADER: i32 = 40;
const GAP: i32 = 8;
const CORNER: i32 = 12;

const SNAPSHOT_ID: i32 = 7701;
/// `ShellViewDelegate` id of the view that holds the normal tabs.
const CHROME_VIEW: i32 = -3;

#[derive(Clone)]
struct Tab {
    id: i32,
    view: BrowserView,
    browser: Option<Browser>,
    url: String,
    title: String,
    icon: String,
    loading: bool,
    back: bool,
    forward: bool,
    /// The tab whose page opened this one, to return to it.
    opener: Option<i32>,
    /// What of the user it records right now, in words.
    live: &'static str,
    pinned: bool,
    muted: bool,
    /// Keeps nothing: no history, and its cookies are gone with the last private tab.
    private: bool,
    /// From the last run and not looked at yet, or put to sleep: its page is not loaded.
    asleep: bool,
    /// When it was last shown.
    seen: Instant,
    crashed: Option<Instant>,
    /// Could not load without the internet. The bird keeps the user company instead.
    offline: bool,
}

/// What a new Chrome tab is for.
enum Wanted {
    New { url: String, place: Place },
    /// A tab from the last run or put to sleep, now chosen.
    Wake(i32),
}

/// Chromium's command for a new tab. It does not see a row of tabs in our window, so it looks for the
/// normal window last used: ours, unless Chromium has opened one of its own. See `AskAgain`.
const IDC_NEW_TAB: i32 = 34014;
const IDC_PRINT: i32 = 35003;
/// Chromium offers this in every window but its normal ones, the ones with a row of tabs.
const IDC_SHOW_AS_TAB: i32 = 34029;
/// Needs Chromium's address bar, which the window of the normal tabs does not have.
const IDC_FOCUS_LOCATION: i32 = 39001;
/// Our patched CEF: puts the tab of that browser to sleep as Chrome does (tools/cef-patches).
const POTOO_DISCARD_TAB: i32 = -20559;
/// Set while Potoo itself runs a command of Chromium; see `ShellCommandHandler`.
static OWN_COMMAND: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// How a page gets its tab.
#[derive(Clone, Copy, Default)]
struct Place {
    opener: Option<i32>,
    /// Stay on the tab that is shown now.
    back: bool,
    private: bool,
}

struct Shell {
    window: Window,
    /// Fills the window and holds all views. The window itself would force its own layout on them.
    root: Panel,
    /// Holds the tabs, and leaves the edge for the interface behind it.
    stage: Panel,
    view: BrowserView,
    /// Holds the normal tabs: one Chrome-style view whose Chromium window has real tabs, so that
    /// extensions see and control them. Shows the tab Chromium has active.
    chrome: BrowserView,
    corners: Vec<OverlayController>,
    menu: BrowserView,
    menu_place: Option<OverlayController>,
    menu_open: bool,
    /// The menu view shows the menu behind "⋯" instead of the wide sidebar: its place and size.
    page_menu: Option<Rect>,
    /// When it last closed. A click on "⋯" that closes it would otherwise open it again at once.
    page_menu_closed: Option<Instant>,
    tabs: Vec<Tab>,
    active: Option<i32>,
    next_id: i32,
    /// Address and title of closed tabs, the last one at the end.
    closed: Vec<(String, String)>,
    /// Holds the cookies of the private tabs, in memory only.
    private: Option<RequestContext>,
    /// Closed tabs whose downloads are still running, with the number of their browser.
    leaving: Vec<(i32, Tab)>,
    /// Normal tabs waiting for their Chrome tab, oldest first; see `want_chrome_tab`.
    wanted: std::collections::VecDeque<Wanted>,
    /// How many of them Chromium has been asked for.
    asked: usize,
    /// Until then, a normal tab that gets the keyboard is not taken as Chromium's choice: Potoo
    /// itself has just changed the tabs.
    quiet_until: Option<Instant>,
    /// The user wants to quit although downloads are running.
    leave_anyway: bool,
    /// The search box is open, so the page is hidden.
    covered: bool,
    /// The bird flies off with the search, and the page appears behind it.
    flying: bool,
    fullscreen: bool,
    dark: bool,
    snapshots: Option<Registration>,
}

static SHELL: Mutex<Option<Shell>> = Mutex::new(None);
/// The first tab of the view of the normal tabs. Never shown: it keeps their Chromium window alive
/// when there are none. Made before `SHELL`.
static ANCHOR: Mutex<Option<Browser>> = Mutex::new(None);

fn anchor() -> Option<Browser> {
    ANCHOR.lock().unwrap().clone()
}

impl Shell {
    fn page_hidden(&self) -> bool {
        let offline = self.tabs.iter().any(|tab| Some(tab.id) == self.active && tab.offline);
        self.covered || self.flying || offline
    }
}

/// Reads or changes the state. Do not call anything that changes views inside.
fn with<T>(f: impl FnOnce(&mut Shell) -> T) -> Option<T> {
    SHELL.lock().unwrap().as_mut().map(f)
}

fn text(value: &CefStringUserfree) -> String {
    CefString::from(value).to_string()
}

/// Text for a field that CEF reads after the callback. cef-rs drops text of its own there.
fn handed_over(text: &str) -> CefString {
    // SAFETY: plain data for which zero means empty; `text` is valid for its whole length.
    unsafe {
        let mut raw = std::mem::zeroed();
        sys::cef_string_utf8_to_utf16(text.as_ptr().cast(), text.len(), &mut raw);
        CefString::from(raw)
    }
}

// --- Start ---

pub fn open(url: Option<String>) {
    let mut factory = ShellSchemeFactory::new();
    register_scheme_handler_factory(Some(&SCHEME.into()), Some(&"shell".into()), Some(&mut factory));
    let mut delegate = ShellWindowDelegate::new(Arc::new(url));
    window_create_top_level(Some(&mut delegate));
}

/// Potoo was started again while it is running.
pub fn open_again(urls: Vec<String>) {
    for url in &urls {
        new_tab(url);
    }
    if let Some(window) = with(|shell| shell.window.clone()) {
        if window.is_minimized() != 0 {
            window.restore();
        }
        window.activate();
        if urls.is_empty() {
            open_search("", true, false);
        }
    }
}

/// The storage for private tabs, made anew when there are none yet.
fn private_context() -> Option<RequestContext> {
    if let Some(Some(context)) = with(|shell| shell.private.clone()) {
        return Some(context);
    }
    // Without a folder, everything stays in memory.
    let context = request_context_create_context(
        Some(&RequestContextSettings::default()),
        Some(&mut app::PotooRequestContextHandler::new()),
    );
    with(|shell| shell.private = context.clone());
    context
}

fn create_view(id: i32, url: &str, private: bool) -> Option<BrowserView> {
    let mut context = if private { Some(private_context()?) } else { None };
    let mut client = ShellClient::new();
    let mut delegate = ShellViewDelegate::new(id);
    browser_view_create(
        Some(&mut client),
        Some(&url.into()),
        Some(&BrowserSettings::default()),
        None,
        context.as_mut(),
        Some(&mut delegate),
    )
}

wrap_window_delegate! {
    struct ShellWindowDelegate {
        url: Arc<Option<String>>,
    }

    impl ViewDelegate {
        fn preferred_size(&self, _view: Option<&mut View>) -> Size {
            Size { width: 1280, height: 820 }
        }

        fn minimum_size(&self, _view: Option<&mut View>) -> Size {
            Size { width: 480, height: 320 }
        }
    }

    impl PanelDelegate {}

    impl WindowDelegate {
        fn on_window_created(&self, window: Option<&mut Window>) {
            let (Some(window), Some(view), Some(menu), Some(chrome)) =
                (window.cloned(), create_view(0, ORIGIN, false), create_view(0, MENU, false), create_view(CHROME_VIEW, "about:blank", false))
            else {
                return;
            };
            window.set_title(Some(&"Potoo".into()));
            let Some(root) = panel_create(Some(&mut RootDelegate::new(()))) else { return };
            let Some(stage) = panel_create(Some(&mut RootDelegate::new(()))) else { return };
            // The Chrome-style view must reach the window first: Alloy views there would refuse it.
            let mut chrome_child = View::from(&chrome);
            chrome_child.set_visible(0);
            stage.add_child_view(Some(&mut chrome_child));
            root.add_child_view(Some(&mut View::from(&stage)));
            arrange(&stage, false);
            window.add_child_view(Some(&mut View::from(&root)));
            // The interface lies behind the tabs.
            root.add_child_view(Some(&mut View::from(&view)));
            root.reorder_child_view(Some(&mut View::from(&view)), 0);
            *SHELL.lock().unwrap() = Some(Shell {
                window: window.clone(),
                root,
                stage,
                view,
                chrome,
                corners: Vec::new(),
                menu: menu.clone(),
                menu_place: None,
                menu_open: false,
                page_menu: None,
                page_menu_closed: None,
                tabs: Vec::new(),
                active: None,
                next_id: 1,
                closed: Vec::new(),
                private: None,
                leaving: Vec::new(),
                wanted: Default::default(),
                asked: 0,
                quiet_until: None,
                leave_anyway: false,
                covered: false,
                flying: false,
                fullscreen: false,
                dark: true,
                snapshots: None,
            });
            let place = window.add_overlay_view(Some(&mut View::from(&menu)), DockingMode::CUSTOM, 1);
            with(|shell| shell.menu_place = place);
            if settings::on("restore") {
                restore_tabs(self.url.is_none());
            }
            post_delayed_task(ThreadId::UI, Some(&mut Doze::new()), DOZE_CHECK);
            if let Some(url) = &*self.url {
                new_tab(url);
            }
            layout();
            window.center_window(Some(&Size { width: 1280, height: 820 }));
            window.show();
            // Only counts once the window is there.
            if let Some(mut icon) = image_create() {
                icon.add_png(1.0, Some(include_bytes!("../icons/icon128.png")));
                window.set_window_icon(Some(&mut icon));
                window.set_window_app_icon(Some(&mut icon));
            }
        }

        fn on_window_activation_changed(&self, _window: Option<&mut Window>, active: i32) {
            // Another window has come up. It must not be one of Chromium's own.
            look_for_strays_soon();
            if active != 0 && active_tab().is_none() {
                focus_shell();
            }
        }

        fn on_window_destroyed(&self, _window: Option<&mut Window>) {
            let shell = SHELL.lock().unwrap().take();
            if let Some(shell) = shell {
                history::save(&open_tabs(&shell));
            }
        }

        fn is_frameless(&self, _window: Option<&mut Window>) -> i32 {
            1
        }

        fn can_resize(&self, _window: Option<&mut Window>) -> i32 {
            1
        }

        fn can_maximize(&self, _window: Option<&mut Window>) -> i32 {
            1
        }

        fn can_minimize(&self, _window: Option<&mut Window>) -> i32 {
            1
        }

        fn can_close(&self, _window: Option<&mut Window>) -> i32 {
            let running = downloads::active(None);
            if running == 0 || with(|shell| shell.leave_anyway) != Some(false) {
                return 1;
            }
            if with(|shell| shell.fullscreen) == Some(true) {
                set_fullscreen(Some(false));
            }
            open_menu(true);
            run_in_menu(&format!("shell.confirmLeave({running})"));
            0
        }

        // Lets the taskbar find the name and icon in potoo-browser.desktop.
        fn linux_window_properties(
            &self,
            _window: Option<&mut Window>,
            properties: Option<&mut LinuxWindowProperties>,
        ) -> i32 {
            let Some(properties) = properties else { return 0 };
            properties.wayland_app_id = handed_over(state::APP_ID);
            properties.wm_class_class = handed_over(state::APP_ID);
            properties.wm_class_name = handed_over(state::APP_ID);
            properties.wm_role_name = handed_over("browser");
            1
        }

        // Needed for the Chrome-style view of the normal tabs.
        fn window_runtime_style(&self) -> RuntimeStyle {
            RuntimeStyle::CHROME
        }
    }
}

wrap_panel_delegate! {
    struct RootDelegate {
        // The macro only accepts view callbacks for types that have a field.
        _unused: (),
    }

    impl ViewDelegate {
        fn on_layout_changed(&self, _view: Option<&mut View>, _new_bounds: Option<&Rect>) {
            layout();
        }
    }

    impl PanelDelegate {}
}

// CEF creates no button without a delegate; the corners never react to anything.
wrap_button_delegate! {
    struct CornerDelegate {
        _unused: (),
    }

    impl ViewDelegate {}

    impl ButtonDelegate {}
}

wrap_browser_view_delegate! {
    struct ShellViewDelegate {
        // 0 is the interface itself, -1 a page opened by another page, -2 the developer tools,
        // CHROME_VIEW the view of the normal tabs.
        id: i32,
    }

    impl ViewDelegate {}

    impl BrowserViewDelegate {
        fn on_browser_created(&self, _view: Option<&mut BrowserView>, browser: Option<&mut Browser>) {
            let browser = browser.cloned();
            if self.id == CHROME_VIEW {
                return;
            }
            with(|shell| {
                if let Some(tab) = shell.tabs.iter_mut().find(|tab| tab.id == self.id) {
                    tab.browser = browser;
                }
            });
        }

        fn browser_runtime_style(&self) -> RuntimeStyle {
            // Nothing else works for the developer tools.
            if self.id == -2 || self.id == CHROME_VIEW { RuntimeStyle::CHROME } else { RuntimeStyle::ALLOY }
        }

        fn chrome_toolbar_type(&self, _view: Option<&mut BrowserView>) -> ChromeToolbarType {
            ChromeToolbarType::NONE
        }

        fn delegate_for_popup_browser_view(
            &self,
            _browser_view: Option<&mut BrowserView>,
            _settings: Option<&BrowserSettings>,
            _client: Option<&mut Client>,
            is_devtools: ::std::os::raw::c_int,
        ) -> Option<BrowserViewDelegate> {
            Some(ShellViewDelegate::new(if is_devtools != 0 { -2 } else { -1 }))
        }

        // A page that another page opens becomes a tab. The two stay connected, which logins such as
        // "Sign in with Google" need to hand over their result.
        fn on_popup_browser_view_created(
            &self,
            browser_view: Option<&mut BrowserView>,
            popup_browser_view: Option<&mut BrowserView>,
            is_devtools: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            // Popups of normal tabs are tabs of their own Chromium window (see the CEF patch).
            let Some(view) = popup_browser_view.cloned().filter(|_| is_devtools == 0 && self.id != CHROME_VIEW) else { return 0 };
            let opener = tab_of(browser_view.and_then(|view| view.browser()).as_ref());
            let url = view.browser().and_then(|browser| browser.main_frame()).map(|frame| text(&frame.url()));
            let private = with(|shell| shell.tabs.iter().any(|tab| Some(tab.id) == opener && tab.private));
            let browser = view.browser();
            add_tab(view, browser, &url.unwrap_or_default(), Place { opener, back: false, private: private == Some(true) }) as _
        }
    }
}

// --- Layout ---

/// Gives the visible tab its place. Must be a rule and not a position: Chromium applies the rules anew
/// with every little change in the window, and the page would jump there and back.
fn arrange(stage: &Panel, fullscreen: bool) {
    let edge = if fullscreen {
        Insets::default()
    } else {
        Insets { top: HEADER, left: SIDEBAR, bottom: GAP, right: GAP }
    };
    stage.set_to_box_layout(Some(&BoxLayoutSettings {
        inside_border_insets: edge,
        cross_axis_alignment: AxisAlignment::STRETCH,
        default_flex: 1,
        ..Default::default()
    }));
}

fn layout() {
    let Some((root, tabs, chrome, corners, active, menu, page_menu, covered, fullscreen)) = with(|shell| {
        (
            shell.root.clone(),
            shell.tabs.iter().filter(|tab| tab.private).map(|tab| (tab.id, tab.view.clone())).collect::<Vec<_>>(),
            // Shows the normal tab that is active.
            (shell.chrome.clone(), shell.tabs.iter().any(|tab| Some(tab.id) == shell.active && !tab.private)),
            shell.corners.clone(),
            shell.active,
            shell.menu_place.clone().map(|place| (place, shell.menu_open)),
            shell.page_menu.clone(),
            shell.page_hidden(),
            shell.fullscreen,
        )
    }) else {
        return;
    };
    let size = root.size();

    let card = if fullscreen {
        Rect { x: 0, y: 0, width: size.width, height: size.height }
    } else {
        Rect {
            x: SIDEBAR,
            y: HEADER,
            width: (size.width - SIDEBAR - GAP).max(1),
            height: (size.height - HEADER - GAP).max(1),
        }
    };
    for (id, view) in tabs {
        view.set_visible((active == Some(id) && !covered) as i32);
    }
    chrome.0.set_visible((chrome.1 && !covered) as i32);
    let shown = active.is_some() && !covered && !fullscreen;
    let (right, bottom) = (card.x + card.width - CORNER, card.y + card.height - CORNER);
    let places = [(card.x, card.y), (right, card.y), (card.x, bottom), (right, bottom)];
    let menu_open = menu.as_ref().is_some_and(|(_, open)| *open) && !fullscreen;
    for (corner, (x, y)) in corners.iter().zip(places) {
        corner.set_bounds(Some(&Rect { x, y, width: CORNER, height: CORNER }));
        corner.set_visible((shown && !(menu_open && page_menu.is_none() && x < MENU_WIDTH)) as i32);
    }
    // Above the page, which must not move or change its size: videos would stutter.
    if let Some((place, _)) = menu {
        let bounds = match page_menu {
            Some(Rect { x, width, height, .. }) => Rect {
                x: x.min(size.width - width - GAP).max(0),
                y: HEADER,
                width,
                height: height.min(size.height - HEADER).max(1),
            },
            None => Rect { x: 0, y: HEADER, width: MENU_WIDTH, height: (size.height - HEADER).max(1) },
        };
        place.set_bounds(Some(&bounds));
        place.set_visible(menu_open as i32);
    }
}

/// Covers the square corners of the page with the window colour, leaving a rounded card.
fn apply_theme(dark: bool) {
    let Some((window, old)) = with(|shell| {
        shell.dark = dark;
        (shell.window.clone(), std::mem::take(&mut shell.corners))
    }) else {
        return;
    };
    for corner in old {
        corner.destroy();
    }
    let color = if dark { [0x0E, 0x0E, 0x10] } else { [0xF3, 0xF3, 0xF5] }; // --bg in shell.css
    window.set_background_color(u32::from_be_bytes([0xFF, color[0], color[1], color[2]]));
    // Chrome's own parts (side panels, bars) too, also after a private tab, see "set" below
    window.theme_changed();
    let corners = (0..4)
        .filter_map(|corner| {
            let button = label_button_create(Some(&mut CornerDelegate::new(())), None)?;
            button.set_image(ButtonState::NORMAL, corner_image(corner, color).as_mut());
            button.set_focusable(0);
            // The default padding would leave no room for the picture.
            button.set_insets(Some(&Insets::default()));
            window.add_overlay_view(Some(&mut View::from(&button)), DockingMode::CUSTOM, 0)
        })
        .collect();
    with(|shell| shell.corners = corners);
    layout();
}

/// `corner`: 0 top left, 1 top right, 2 bottom left, 3 bottom right.
fn corner_image(corner: i32, color: [u8; 3]) -> Option<Image> {
    let image = image_create()?;
    for scale in [1, 2] {
        let size = CORNER * scale;
        let mut pixels = Vec::with_capacity((size * size * 4) as usize);
        for y in 0..size {
            for x in 0..size {
                // Distance from the centre of the circle, which lies towards the page.
                let dx = if corner % 2 == 0 { size - x } else { x + 1 } as f32 - 0.5;
                let dy = if corner < 2 { size - y } else { y + 1 } as f32 - 0.5;
                let cover = (dx.hypot(dy) - size as f32 + 0.5).clamp(0.0, 1.0);
                pixels.extend([color[0], color[1], color[2], (cover * 255.0) as u8]);
            }
        }
        image.add_bitmap(
            scale as f32,
            size,
            size,
            ColorType::RGBA_8888,
            AlphaType::POSTMULTIPLIED,
            Some(&pixels),
        );
    }
    Some(image)
}

// --- Tabs ---

/// What to remember for the next start.
fn open_tabs(shell: &Shell) -> Value {
    let kept = shell.tabs.iter().filter(|tab| !tab.private && tab.url.starts_with("http"));
    kept.map(|tab| {
        let active = shell.active == Some(tab.id);
        json!({ "url": tab.url, "title": tab.title, "icon": tab.icon, "pinned": tab.pinned, "active": active })
    })
    .collect()
}

/// Brings back the tabs of the last run. Only the one that was shown loads; the others wait until
/// they are looked at.
fn restore_tabs(show: bool) {
    let mut shown = None;
    for saved in history::last_tabs() {
        // Until December 2026 only addresses were saved.
        let Some(url) = saved["url"].as_str().or(saved.as_str()) else { continue };
        let id = with(|shell| {
            shell.next_id += 1;
            shell.next_id
        })
        .unwrap_or_default();
        let Some(view) = with(|shell| shell.chrome.clone()) else { continue };
        let word = |name: &str| saved[name].as_str().unwrap_or_default().to_owned();
        let tab = Tab {
            title: word("title"),
            icon: word("icon"),
            loading: false,
            pinned: saved["pinned"] == true,
            asleep: true,
            ..fresh_tab(id, view, None, url)
        };
        with(|shell| shell.tabs.push(tab));
        if shown.is_none() || saved["active"] == true {
            shown = Some(id);
        }
    }
    if let Some(id) = shown.filter(|_| show) {
        select(id);
    }
}

fn fresh_tab(id: i32, view: BrowserView, browser: Option<Browser>, url: &str) -> Tab {
    Tab {
        id,
        browser,
        view,
        url: url.to_owned(),
        title: String::new(),
        icon: String::new(),
        loading: true,
        back: false,
        forward: false,
        opener: None,
        live: "",
        pinned: false,
        muted: false,
        private: false,
        asleep: false,
        seen: Instant::now(),
        crashed: None,
        offline: false,
    }
}

pub fn new_tab(url: &str) {
    place_tab(url, Place::default());
}

fn place_tab(url: &str, place: Place) {
    if !place.private {
        want_chrome_tab(Wanted::New { url: url.to_owned(), place });
        return;
    }
    let id = with(|shell| shell.next_id + 1).unwrap_or_default();
    if let Some(view) = create_view(id, url, place.private) {
        // Not there yet; see on_browser_created.
        add_tab(view, None, url, place);
    }
}

/// Asks Chromium for a new tab in our window. It arrives in `chrome_tab_created`.
fn want_chrome_tab(wanted: Wanted) {
    with(|shell| shell.wanted.push_back(wanted));
    ask_for_chrome_tabs();
}

/// Runs a command of Chromium in the window of the normal tabs.
fn chrome_command(command: i32) {
    let anchor = anchor();
    if std::env::var_os("POTOO_DEBUG").is_some() {
        eprintln!("potoo: Chromium-Befehl {command}, erster Tab {:?}", anchor.as_ref().map(|anchor| anchor.identifier()));
    }
    let Some(host) = anchor.and_then(|anchor| anchor.host()) else { return };
    OWN_COMMAND.store(true, std::sync::atomic::Ordering::Relaxed);
    host.execute_chrome_command(command, WindowOpenDisposition::CURRENT_TAB);
    OWN_COMMAND.store(false, std::sync::atomic::Ordering::Relaxed);
}

/// Asks for the tabs that are wanted and not asked for yet. Waits for the window's first tab.
fn ask_for_chrome_tabs() {
    loop {
        let ask = with(|shell| {
            let ask = ANCHOR.lock().unwrap().is_some() && shell.asked < shell.wanted.len();
            shell.asked += ask as usize;
            if ask {
                shell.quiet_until = Some(Instant::now() + Duration::from_millis(800));
            }
            ask
        });
        if ask != Some(true) {
            return;
        }
        chrome_command(IDC_NEW_TAB);
    }
}

/// Whether `browser` is a tab of the Chromium window of the normal tabs, other than the first.
fn is_chrome_tab(browser: &Browser) -> bool {
    let Some(host) = browser.host() else { return false };
    let anchor = anchor().map(|anchor| anchor.identifier());
    let url = browser.main_frame().map(|frame| text(&frame.url())).unwrap_or_default();
    host.runtime_style() == RuntimeStyle::CHROME
        && anchor.is_some_and(|anchor| anchor != browser.identifier())
        && !url.starts_with("devtools://")
        && !is_sign_in(Some(browser))
}

/// A new Chrome tab: one Potoo asked for, or one that a page, an extension or Chromium opened.
fn chrome_tab_created(browser: Browser) {
    let wanted = with(|shell| {
        if shell.asked == 0 {
            return None;
        }
        shell.asked -= 1;
        shell.wanted.pop_front()
    })
    .flatten();
    let load = |url: &str| {
        if let Some(frame) = browser.main_frame() {
            frame.load_url(Some(&url.into()));
        }
    };
    // Chromium gives a new tab the keyboard. While the bird flies or the search box is open, the
    // interface keeps it.
    if with(|shell| shell.page_hidden() || shell.menu_open) == Some(true) {
        focus_shell();
    }
    match wanted {
        Some(Wanted::Wake(id)) => {
            let url = with(|shell| {
                let tab = shell.tabs.iter_mut().find(|tab| tab.id == id)?;
                tab.browser = Some(browser.clone());
                Some(tab.url.clone())
            })
            .flatten();
            let Some(url) = url else {
                // Closed in the meantime.
                close_chrome_tab(&browser);
                return;
            };
            load(&url);
            show_active_chrome_tab_soon();
            render();
        }
        Some(Wanted::New { url, place }) => {
            load(&url);
            let view = with(|shell| shell.chrome.clone());
            if let Some(view) = view {
                add_tab(view, Some(browser), &url, place);
            }
        }
        None => {
            let opener_id = browser.host().map(|host| host.opener_identifier()).unwrap_or_default();
            let opener = with(|shell| {
                shell.tabs.iter().find(|tab| tab.browser.as_ref().is_some_and(|b| b.identifier() == opener_id)).map(|tab| tab.id)
            })
            .flatten();
            let url = browser.main_frame().map(|frame| text(&frame.url())).unwrap_or_default();
            let view = with(|shell| shell.chrome.clone());
            if let Some(view) = view {
                add_tab(view, Some(browser), &url, Place { opener, back: false, private: false });
            }
        }
    }
}

/// Chromium shows the tab it has active: makes that the one Potoo shows. Waits until Chromium has
/// finished what it is doing, which may activate another tab.
fn show_active_chrome_tab_soon() {
    post_task(ThreadId::UI, Some(&mut ShowActive::new()));
}

wrap_task! {
    struct ShowActive;

    impl Task {
        fn execute(&self) {
            show_active_chrome_tab();
        }
    }
}

fn show_active_chrome_tab() {
    let browser = active_tab().filter(|tab| !tab.private).and_then(|tab| tab.browser);
    if let Some(host) = browser.and_then(|browser| browser.host()) {
        // Our patched CEF makes the focused tab the active one.
        host.set_focus(1);
        if with(|shell| shell.page_hidden() || shell.menu_open) == Some(true) {
            focus_shell();
        }
    }
}

fn close_chrome_tab(browser: &Browser) {
    if let Some(host) = browser.host() {
        host.close_browser(1);
    }
}

/// Opens a link of the page in `browser` in a tab next to it.
pub fn open_link(browser: &Browser, url: &str, back: bool, private: bool) {
    let opener = tab_of(Some(browser));
    let from_private = with(|shell| shell.tabs.iter().any(|tab| Some(tab.id) == opener && tab.private));
    place_tab(url, Place { opener, back, private: private || from_private == Some(true) });
}

/// Shows `view` as a new tab: next to its opener, or else at the end. Normal tabs all share one view.
fn add_tab(view: BrowserView, browser: Option<Browser>, url: &str, place: Place) -> bool {
    let Some((stage, id)) = with(|shell| {
        shell.next_id += 1;
        (shell.stage.clone(), shell.next_id)
    }) else {
        return false;
    };
    let tab = Tab { opener: place.opener, private: place.private, ..fresh_tab(id, view.clone(), browser, url) };
    let back = with(|shell| {
        // After the opener and what it has opened before.
        let own = |other: &Tab| place.opener.is_some() && (Some(other.id) == place.opener || other.opener == place.opener);
        let next = shell.tabs.iter().rposition(own).map_or(shell.tabs.len(), |index| index + 1);
        let pinned = shell.tabs.iter().filter(|tab| tab.pinned).count();
        shell.tabs.insert(next.max(pinned), tab);
        place.back && shell.active.is_some()
    });
    if place.private {
        let mut child = View::from(&view);
        if back == Some(true) {
            child.set_visible(0);
        }
        stage.add_child_view(Some(&mut child));
    }
    if back == Some(true) {
        // Chromium has made the new tab its active one.
        show_active_chrome_tab_soon();
        layout();
        render();
    } else {
        select(id);
    }
    true
}

/// Moves a tab to `index`. Pinned tabs stay above the others.
fn move_tab(id: i32, index: usize) {
    with(|shell| {
        let Some(from) = shell.tabs.iter().position(|tab| tab.id == id) else { return };
        let tab = shell.tabs.remove(from);
        let pinned = shell.tabs.iter().filter(|tab| tab.pinned).count();
        let index = if tab.pinned { index.min(pinned) } else { index.clamp(pinned, shell.tabs.len()) };
        shell.tabs.insert(index, tab);
    });
    render();
    save_session();
}

/// The entries of the menu of a tab.
fn tab_command(id: i32, command: &str) -> Option<()> {
    let tab = with(|shell| shell.tabs.iter().find(|tab| tab.id == id).cloned())??;
    let change = |f: &dyn Fn(&mut Tab)| {
        with(|shell| shell.tabs.iter_mut().filter(|tab| tab.id == id).for_each(f));
    };
    match command {
        "pin" => {
            change(&|tab| tab.pinned = !tab.pinned);
            let pinned = with(|shell| shell.tabs.iter().filter(|tab| tab.pinned && tab.id != id).count())?;
            move_tab(id, pinned);
        }
        "mute" => {
            change(&|tab| tab.muted = !tab.muted);
            tab.browser?.host()?.set_audio_muted(!tab.muted as i32);
            render();
        }
        "duplicate" => place_tab(&tab.url, Place { opener: Some(id), back: false, private: tab.private }),
        "reload" if tab.asleep => select(id),
        "reload" => tab.browser?.reload(),
        "copy" => copy(&tab.url),
        _ => {}
    }
    Some(())
}

pub fn print(browser: &Browser) {
    let id = tab_of(Some(browser));
    // Normal tabs have Chromium's own dialog, with a preview and the printers.
    let normal = with(|shell| shell.tabs.iter().any(|tab| Some(tab.id) == id && !tab.private));
    if normal == Some(true) {
        if let Some(id) = id.filter(|id| with(|shell| shell.active) != Some(Some(*id))) {
            select(id);
        }
        chrome_command(IDC_PRINT);
        return;
    }
    let title = with(|shell| shell.tabs.iter().find(|tab| Some(tab.id) == id).map(|tab| tab.title.clone()));
    printing::print(browser, &title.flatten().unwrap_or_default());
}

/// Puts text on the clipboard. Only a page can do that, and only with the focus.
pub fn copy(text: &str) {
    focus_shell();
    run(&format!("shell.copy({})", json!(text)));
}

/// The process of a page died. Once, the page simply loads again.
pub fn crashed(browser: &Browser) {
    let Some(id) = tab_of(Some(browser)) else {
        if is_shell(Some(browser)) {
            post_delayed_task(ThreadId::UI, Some(&mut Reload::new(browser.clone())), 300);
        }
        return;
    };
    let again = with(|shell| {
        let tab = shell.tabs.iter_mut().find(|tab| tab.id == id)?;
        let last = tab.crashed.replace(Instant::now());
        Some(last.is_none_or(|last| last.elapsed() > Duration::from_secs(60)))
    });
    if again == Some(Some(true)) {
        // Chromium is still clearing up.
        post_delayed_task(ThreadId::UI, Some(&mut Reload::new(browser.clone())), 300);
    }
}

/// Closes a tab whose only link led out of the browser.
pub fn close_if_empty(browser: &Browser) {
    let empty = browser.main_frame().is_none_or(|frame| ["", "about:blank"].contains(&&*text(&frame.url())));
    if empty && browser.can_go_back() == 0 && let Some(tab) = tab_of(Some(browser)) {
        let opened = with(|shell| shell.tabs.iter().any(|other| other.id == tab && other.opener.is_some()));
        if opened == Some(true) && permissions::describe(browser.identifier()).is_none() {
            post_task(ThreadId::UI, Some(&mut CloseTab::new(tab)));
        }
    }
}

pub fn is_tab(browser: &Browser) -> bool {
    tab_of(Some(browser)).is_some()
}

/// A page asks for something; see permissions.rs. In full screen the question would be invisible.
pub fn question_arrived(browser: i32) {
    let shown = active_browser().is_some_and(|active| active.identifier() == browser);
    if shown && with(|shell| shell.fullscreen) == Some(true) {
        leave_fullscreen();
    }
    render();
}

fn leave_fullscreen() {
    if let Some(host) = active_browser().and_then(|browser| browser.host()) {
        host.exit_fullscreen(1);
    }
    set_fullscreen(Some(false));
}

fn tab_of(browser: Option<&Browser>) -> Option<i32> {
    let id = browser?.identifier();
    with(|shell| {
        let mut tabs = shell.tabs.iter();
        tabs.find(|tab| tab.browser.as_ref().is_some_and(|browser| browser.identifier() == id)).map(|tab| tab.id)
    })?
}

pub fn show_tab_of(browser: &Browser) {
    if let Some(id) = tab_of(Some(browser)) {
        if with(|shell| shell.active) != Some(Some(id)) {
            select(id);
        }
        if let Some(window) = with(|shell| shell.window.clone()) {
            window.restore();
            window.activate();
        }
    }
}

pub fn tabs_on(site: &str) -> Vec<Browser> {
    let on = |tab: &&Tab| state::site_of(&tab.url).as_deref() == Some(site);
    with(|shell| shell.tabs.iter().filter(on).filter_map(|tab| tab.browser.clone()).collect()).unwrap_or_default()
}

fn select(id: i32) {
    if let Some(before) = active_tab().filter(|tab| tab.id != id).and_then(|tab| tab.browser)
        && settings::on("autoMini")
        && pages::is_watched(before.identifier())
    {
        pages::open_mini(&before);
    }
    let browser = with(|shell| shell.tabs.iter().find(|tab| tab.id == id)?.browser.clone()).flatten();
    if let Some(browser) = browser.filter(|_| with(|shell| shell.active) != Some(Some(id))) {
        pages::close_mini(&browser);
    }
    let view = with(|shell| {
        let now = Instant::now();
        // The one shown until now was seen until now.
        for tab in shell.tabs.iter_mut().filter(|tab| tab.id == id || Some(tab.id) == shell.active) {
            tab.seen = now;
        }
        let tab = shell.tabs.iter_mut().find(|tab| tab.id == id)?;
        let wakes = std::mem::take(&mut tab.asleep);
        tab.loading |= wakes;
        // Restored after a start, it has no tab in Chromium yet. Put to sleep by Chromium, it has.
        let has_page = tab.browser.is_some();
        let (view, private) = (tab.view.clone(), tab.private);
        shell.active = Some(id);
        shell.covered = false;
        Some((view, private, wakes && !has_page, shell.stage.clone()))
    });
    let Some(Some((view, private, needs_page, stage))) = view else { return };
    match (private, needs_page) {
        // Its page starts to load with this.
        (true, true) => stage.add_child_view(Some(&mut View::from(&view))),
        (false, true) => want_chrome_tab(Wanted::Wake(id)),
        // Chromium loads a tab it put to sleep when it shows it.
        (false, false) => show_active_chrome_tab(),
        (true, false) => {}
    }
    layout();
    // The interface keeps the keyboard if the page stays hidden, as without the internet.
    take_keyboard();
    let _ = view;
    render();
}

fn close_tab(id: i32) {
    let closed = with(|shell| {
        let index = shell.tabs.iter().position(|tab| tab.id == id)?;
        let tab = shell.tabs.remove(index);
        let mut gone = None;
        if !tab.private {
            if tab.url.starts_with("http") {
                gone = Some(if tab.title.is_empty() { state::site_of(&tab.url).unwrap_or_default() } else { tab.title.clone() });
                shell.closed.push((tab.url.clone(), tab.title.clone()));
                // Enough to find one again, not a second history.
                if shell.closed.len() > 25 {
                    shell.closed.remove(0);
                }
            }
        } else if !shell.tabs.iter().any(|tab| tab.private) {
            // Its cookies end with the last tab that uses them.
            shell.private = None;
        }
        let opener = shell.tabs.iter().find(|other| Some(other.id) == tab.opener);
        let neighbour = opener.or(shell.tabs.get(index)).or(shell.tabs.last()).map(|tab| tab.id);
        let was_active = shell.active == Some(id);
        if was_active {
            shell.active = neighbour;
        }
        Some((shell.stage.clone(), tab, was_active.then_some(neighbour), gone))
    });
    let Some(Some((root, tab, next, gone))) = closed else { return };
    if let Some(title) = gone {
        // For a moment, it can come back with one click.
        run(&format!("shell.tabClosed({})", json!(title)));
    }
    let browser = tab.browser.as_ref().filter(|browser| downloads::active(Some(browser.identifier())) > 0);
    if let Some(browser) = browser {
        // Its downloads need the page; keep it, hidden and empty, until they end.
        with(|shell| shell.leaving.push((browser.identifier(), tab.clone())));
        if tab.private {
            tab.view.set_visible(0);
        }
        if let Some(frame) = browser.main_frame() {
            frame.load_url(Some(&"about:blank".into()));
        }
    } else if !tab.private {
        if let Some(browser) = &tab.browser {
            close_chrome_tab(browser);
        }
    } else if !tab.asleep {
        // Dropping the last reference to the view closes the page.
        root.remove_child_view(Some(&mut View::from(&tab.view)));
    }
    drop(tab);
    match next {
        Some(Some(next)) => select(next),
        Some(None) => {
            layout();
            render();
            focus_shell();
        }
        None => render(),
    }
}

/// Closes tabs that were only opened for the download and never showed a page.
pub fn download_started(browser: &Browser) {
    let empty = browser.main_frame().is_none_or(|frame| text(&frame.url()).is_empty());
    if empty && let Some(tab) = tab_of(Some(browser)) {
        post_task(ThreadId::UI, Some(&mut CloseTab::new(tab)));
    }
    render();
}

/// Lets go of a closed tab that was only kept for its downloads.
pub fn download_ended(browser: i32) {
    if downloads::active(Some(browser)) > 0 {
        return;
    }
    let left = with(|shell| {
        let index = shell.leaving.iter().position(|(id, _)| *id == browser)?;
        Some((shell.stage.clone(), shell.leaving.remove(index).1))
    });
    match left {
        Some(Some((root, tab))) if tab.private => {
            post_task(ThreadId::UI, Some(&mut RemoveView::new(root, tab.view)));
        }
        Some(Some((_, tab))) => {
            if let Some(browser) = tab.browser {
                post_task(ThreadId::UI, Some(&mut CloseBrowser::new(browser)));
            }
        }
        _ => {}
    }
}

fn step_tab(step: i32) {
    let next = with(|shell| {
        let index = shell.tabs.iter().position(|tab| Some(tab.id) == shell.active)? as i32;
        let count = shell.tabs.len() as i32;
        Some(shell.tabs[(index + step).rem_euclid(count) as usize].id)
    });
    if let Some(Some(next)) = next {
        select(next);
    }
}

fn active_tab() -> Option<Tab> {
    with(|shell| shell.tabs.iter().find(|tab| Some(tab.id) == shell.active).cloned())?
}

fn active_browser() -> Option<Browser> {
    active_tab()?.browser
}

/// Updates the tab that shows `browser` and redraws the interface.
fn change(browser: Option<&mut Browser>, f: impl FnOnce(&mut Tab)) {
    let Some(id) = browser.map(|browser| browser.identifier()) else { return };
    let changed = with(|shell| {
        let tab = shell.tabs.iter_mut().find(|tab| {
            tab.browser.as_ref().is_some_and(|browser| browser.identifier() == id)
        })?;
        f(tab);
        Some(())
    });
    if let Some(Some(())) = changed {
        render();
    }
}

// --- Talking to the interface ---

fn run(code: &str) {
    run_in(with(|shell| shell.view.clone()), code);
}

fn run_in_menu(code: &str) {
    run_in(with(|shell| shell.menu.clone()), code);
}

fn open_menu(open: bool) {
    if !open {
        end_page_menu();
    }
    let changed = with(|shell| std::mem::replace(&mut shell.menu_open, open) != open);
    if changed == Some(true) {
        layout();
        run(&format!("shell.menuOpen({open})"));
    }
}

/// The next time, the menu view opens as the wide sidebar again.
fn end_page_menu() {
    let was_page_menu = with(|shell| {
        let was = shell.page_menu.take().is_some();
        if was {
            shell.page_menu_closed = Some(Instant::now());
        }
        was
    });
    if was_page_menu == Some(true) {
        run_in_menu("shell.endPageMenu()");
        layout();
    }
}

/// A click into the opened sidebar leaves the keyboard there, even when it is hidden again. The window
/// does not notice, so asking for the focus has no effect unless the sidebar has asked for it before.
fn take_keyboard() {
    let covered = with(|shell| shell.page_hidden()) == Some(true);
    let view = active_tab().filter(|_| !covered).map(|tab| tab.view).or_else(|| with(|shell| shell.view.clone()));
    if let Some(view) = view {
        view.request_focus();
    }
}

fn run_in(view: Option<BrowserView>, code: &str) {
    let frame = view
        .and_then(|view| view.browser())
        .and_then(|browser| browser.main_frame());
    if let Some(frame) = frame {
        frame.execute_java_script(Some(&code.into()), None, 0);
    }
}

fn focus_shell() {
    if let Some(view) = with(|shell| shell.view.clone()) {
        view.request_focus();
    }
    // The view of the normal tabs may still be taking the keyboard it was given just before.
    post_delayed_task(ThreadId::UI, Some(&mut FocusShell::new()), 30);
}

wrap_task! {
    struct FocusShell;

    impl Task {
        fn execute(&self) {
            let Some((view, chrome)) = with(|shell| (shell.view.clone(), shell.chrome.clone())) else { return };
            if chrome.has_focus() != 0 && with(|shell| shell.page_hidden() || shell.menu_open) == Some(true) {
                view.request_focus();
            }
        }
    }
}

pub fn render() {
    let Some(data) = with(|shell| {
        let tabs: Vec<Value> = shell
            .tabs
            .iter()
            .map(|tab| {
                let site = state::site_of(&tab.url);
                json!({
                    "id": tab.id,
                    "title": tab.title,
                    "icon": tab.icon,
                    "loading": tab.loading,
                    "back": tab.back,
                    "forward": tab.forward,
                    "off": state::is_off(&tab.url),
                    "blocked": site.as_deref().map_or(0, state::blocked_on),
                    "site": site,
                    "live": tab.live,
                    "marked": bookmarks::contains(&tab.url),
                    "pinned": tab.pinned,
                    "muted": tab.muted,
                    "private": tab.private,
                    "asleep": tab.asleep,
                    "offline": tab.offline,
                    "video": tab.browser.as_ref().map_or("", |tab| pages::describe_video(tab.identifier())),
                    "insecure": insecure(&tab.url),
                    "question": tab.browser.as_ref().and_then(|tab| pages::describe_picking(tab.identifier()).or_else(|| permissions::describe(tab.identifier())).or_else(|| logins::describe(tab.identifier()))),
                })
            })
            .collect();
        json!({ "tabs": tabs, "active": shell.active, "downloads": downloads::describe(), "update": updates::available() || updates::ready(), "antics": settings::on("antics"), "home": settings::home(), "pinned": extensions::pinned(), "closed": shell.closed.iter().rev().take(6).map(|(url, title)| json!({ "title": title, "site": state::site_of(url) })).collect::<Vec<_>>() })
    }) else {
        return;
    };
    let code = format!("globalThis.shell?.render({data})");
    run(&code);
    run_in_menu(&code);
}

fn open_search(text: &str, new_tab: bool, private: bool) {
    open_menu(false);
    focus_shell();
    run(&format!("shell.open({}, {new_tab}, {private})", json!(text)));
}

/// Whether others in the network could read along. Devices at home rarely offer anything better.
fn insecure(url: &str) -> bool {
    let Some(host) = url.strip_prefix("http://").and_then(|rest| rest.split(['/', ':', '?', '#']).next()) else {
        return false;
    };
    let local = match host.parse::<std::net::Ipv4Addr>() {
        Ok(address) => address.is_private() || address.is_loopback() || address.is_link_local(),
        Err(_) => host == "localhost" || !host.contains('.') || [".local", ".lan", ".box", ".home.arpa"].iter().any(|end| host.ends_with(end)),
    };
    !local
}

pub fn search_url(words: &str) -> String {
    let encoded = CefString::from(&uriencode(Some(&words.into()), 1)).to_string();
    format!("{}{encoded}", settings::search_engine().1)
}

fn edit_address() {
    match active_tab() {
        Some(tab) => open_search(&tab.url, false, tab.private),
        None => focus_shell(),
    }
}

fn suggest(query: &str) -> Value {
    let query = query.trim();
    let mut list = Vec::new();
    let mut open = Vec::new();
    let address = history::as_address(query);
    if let Some(url) = &address {
        list.push(json!({ "title": query, "note": state::tr("Öffnen", "Open"), "url": url }));
    }
    if !query.is_empty() {
        let needle = query.to_lowercase();
        let others = with(|shell| {
            let others = shell.tabs.iter().filter(|tab| Some(tab.id) != shell.active);
            others.cloned().collect::<Vec<_>>()
        });
        for tab in others.unwrap_or_default() {
            let hit = format!("{} {}", tab.title, tab.url).to_lowercase().contains(&needle);
            if hit && list.len() < 4 {
                list.push(json!({ "title": tab.title, "note": state::tr("Offener Tab", "Open tab"), "tab": tab.id }));
                open.push(tab.url);
            }
        }
    }
    if !query.is_empty() {
        for item in bookmarks::find(query).into_iter().take(3) {
            let url = item["url"].as_str().unwrap_or_default().to_owned();
            let known = open.iter().chain(&address).any(|known| known.trim_end_matches('/') == url.trim_end_matches('/'));
            if !known {
                list.push(json!({ "title": item["title"], "note": state::tr("Lesezeichen", "Bookmark"), "url": url }));
                open.push(url);
            }
        }
    }
    for (title, url) in history::search(query, 6) {
        let known = open.iter().chain(&address).any(|known| known.trim_end_matches('/') == url.trim_end_matches('/'));
        if !known && list.len() < 7 {
            let note = state::site_of(&url);
            list.push(json!({ "title": title, "note": note, "url": url }));
        }
    }
    if !query.is_empty() && !query.contains("://") {
        let note = format!("{} {}", state::tr("Suche mit", "Search with"), settings::search_engine().0);
        let search = json!({ "title": query, "note": note, "url": search_url(query) });
        // Plain words search first; history is one key press away.
        let place = if address.is_some() { list.len() } else { 0 };
        list.insert(place, search);
    }
    json!(list)
}

/// Handles a message from `shell.js`.
fn act(message: &Value) -> Option<()> {
    let id = message["id"].as_i64().unwrap_or_default() as i32;
    let window = with(|shell| shell.window.clone())?;
    match message["action"].as_str()? {
        "ready" => {
            render();
            match active_tab() {
                Some(tab) => tab.view.request_focus(),
                // Without any tab, as on the very first start: the start page instead of an empty window.
                None => open_search("", true, false),
            }
        }
        "debugFocus" if std::env::var_os("POTOO_DEBUG").is_some() => {
            let views = with(|shell| (shell.view.clone(), shell.menu.clone(), shell.chrome.clone(), shell.window.clone()))?;
            eprintln!(
                "potoo: Fokus Oberfläche {} Menü {} Tabs {} Fenster aktiv {}",
                views.0.has_focus(), views.1.has_focus(), views.2.has_focus(), views.3.is_active()
            );
        }
        "refresh" => render(),
        "theme" => apply_theme(message["dark"].as_bool()?),
        "menu" => {
            let clicked = message["clicked"] == true;
            if let Some(menu) = with(|shell| shell.menu.clone()).filter(|_| clicked) {
                // Only so that the window notices that the keyboard is there, see below.
                menu.request_focus();
                // Before it is hidden, or the window picks the first button it finds.
                take_keyboard();
            }
            let open = message["open"].as_bool()?;
            if open {
                end_page_menu();
            }
            open_menu(open);
        }
        "railLeft" => run_in_menu("shell.railLeft()"),
        "newTab" => open_search("", true, false),
        "pageMenu" => {
            let recently = with(|shell| shell.page_menu_closed.is_some_and(|when| when.elapsed() < Duration::from_millis(300)))?;
            if recently {
                return Some(());
            }
            let x = message["x"].as_i64()? as i32 - 4;
            with(|shell| shell.page_menu = Some(Rect { x, y: HEADER, width: 264, height: 320 }));
            open_menu(true);
            layout();
            if let Some(menu) = with(|shell| shell.menu.clone()) {
                menu.request_focus();
            }
            run_in_menu(&format!("shell.pageMenu({})", zoom_percent().unwrap_or(100)));
        }
        "pageMenuSize" => {
            let (width, height) = (message["width"].as_i64()? as i32, message["height"].as_i64()? as i32);
            with(|shell| {
                if let Some(place) = &mut shell.page_menu {
                    place.width = width.max(200);
                    place.height = height;
                }
            });
            layout();
        }
        "page" => page_command(message["command"].as_str()?, message)?,
        "tab" => tab_command(id, message["command"].as_str()?)?,
        "moveTab" => move_tab(id, message["index"].as_u64()? as usize),
        // A right click on the narrow sidebar: the menu needs the room of the wide one.
        "menuKeyboard" => {
            if let Some(menu) = with(|shell| shell.menu.clone()) {
                menu.request_focus();
            }
        }
        "tabMenu" => {
            open_menu(true);
            run_in_menu(&format!("shell.tabMenu({id}, {})", message["y"].as_f64()?));
        }
        "start" => {
            let pages = json!(history::favourites(6));
            let today = state::blocked_today(message["day"].as_str()?);
            let week = state::week(message["week"].as_str().unwrap_or_default());
            // Only once, and only in a profile of its own: not for the old interface's.
            let welcome = (!state::data_dir().join(WELCOMED).exists()).then(|| json!({ "sources": bookmarks::sources() }));
            let born = state::born(message["day"].as_str()?);
            run(&format!("shell.start({}, {today}, {pages}, {week}, {}, {}, {})", state::total_blocked(), json!(welcome), json!(born), state::keepsakes()));
        }
        "welcomed" => {
            if let Err(error) = std::fs::write(state::data_dir().join(WELCOMED), "") {
                eprintln!("potoo: cannot note that the welcome was shown: {error}");
            }
            state::keep("version", &json!(null));   // Everything is new, no update
        }
        "importAll" => run(&format!("shell.welcomeImported({})", json!(bookmarks::import_all()))),
        "checkDefault" => in_background(|| format!("shell.isDefault({})", is_default())),
        "toldWeek" => state::told_week(),
        "keepsake" => state::keep(message["name"].as_str()?, &message["value"]),
        // For the tests: without waiting half an hour
        "sleepTab" => put_to_sleep(id)?,
        // Counting starts with the first look at a new day.
        "day" => {
            state::blocked_today(message["day"].as_str()?);
        }
        "flight" => {
            with(|shell| shell.flying = true);
        }
        "settings" => send_settings(),
        "openSettings" => open_library("settings"),
        "set" => {
            settings::set(message["name"].as_str()?, &message["value"]);
            if let Some(window) = with(|shell| shell.window.clone()).filter(|_| message["name"] == "theme") {
                // It does not notice by itself any more once a private tab has been closed.
                window.theme_changed();
            }
            send_settings();
            render();
        }
        "searchFilter" => {
            match message["allow"].as_str() {
                Some(site) => search::allow(site),
                None => search::switch(message["engine"].as_str(), message["on"].as_bool()?),
            }
            send_settings();
        }
        "toggleSite" => {
            app::toggle_site(message["site"].as_str()?);
            send_settings();
            render();
        }
        "clearSites" => {
            let context = request_context_get_global_context()?;
            if let Some(cookies) = context.cookie_manager(None) {
                cookies.delete_cookies(None, None, None);
            }
            // Crashes without a callback, although the documentation allows that.
            context.clear_http_cache(Some(&mut Done::new()));
            history::clear_sites();
        }
        "updateLists" => in_background(|| {
            let done = state::update_engine();
            format!("shell.told('lists', {done})")
        }),
        "checkUpdate" => in_background(|| {
            let done = updates::check(true);
            format!("shell.told('update', {done})")
        }),
        "restart" => {
            if updates::restart() {
                window.close();
            } else {
                run("shell.told('start', false)");
            }
        }
        "update" => {
            let started = updates::start(message["standby"].as_bool() == Some(true));
            run(&format!("shell.told('start', {started})"));
        }
        "makeDefault" => in_background(|| {
            let file = format!("{}.desktop", state::APP_ID);
            let set = std::process::Command::new("xdg-settings").args(["set", "default-web-browser", &file]).status();
            format!("shell.told('default', {})", set.is_ok_and(|status| status.success()))
        }),
        "openLibrary" => open_library("bookmarks"),
        "select" => select(id),
        "closeTab" => close_tab(id),
        "go" => {
            let url = message["url"].as_str()?;
            match active_browser() {
                Some(browser) if !message["newTab"].as_bool().unwrap_or(false) => {
                    browser.main_frame()?.load_url(Some(&url.into()));
                }
                _ => place_tab(url, Place { private: message["private"] == true, ..Default::default() }),
            }
        }
        "suggest" => {
            let query = message["query"].as_str()?;
            run(&format!("shell.suggest({}, {})", json!(query), suggest(query)));
        }
        "editAddress" => edit_address(),
        "snapshot" => snapshot()?,
        "cover" => {
            with(|shell| {
                shell.covered = shell.active.is_some();
                shell.flying = false;
            });
            layout();
        }
        "uncover" => {
            with(|shell| {
                shell.covered = false;
                shell.flying = false;
            });
            layout();
            if message["focus"].as_bool().unwrap_or(true) {
                active_tab()?.view.request_focus();
            }
        }
        "back" => active_browser()?.go_back(),
        "forward" => active_browser()?.go_forward(),
        // As if its button in Chromium's toolbar were pressed: it opens its side panel or does its
        // own thing. Only Chromium's tabs have such buttons.
        "pinExtension" => {
            extensions::pin(message["id"].as_str()?, message["pin"].as_bool()?);
            render();
        }
        "extensionButton" => {
            let tab = active_tab().filter(|tab| !tab.private)?;
            let id = message["id"].as_str().filter(|id| id.len() == 32 && id.bytes().all(|b| b.is_ascii_lowercase()))?;
            let mut params = dictionary_value_create()?;
            params.set_string(Some(&"id".into()), Some(&id.into()));
            params.set_string(Some(&"targetId".into()), Some(&"".into()));
            tab.browser?.host()?.execute_dev_tools_method(0, Some(&"Extensions.triggerAction".into()), Some(&mut params));
        }
        "reload" => active_browser()?.reload(),
        "shield" => {
            let tab = active_tab()?;
            app::toggle_site(&state::site_of(&tab.url)?);
            tab.browser?.reload_ignore_cache();
        }
        "minimize" => window.minimize(),
        "maximize" if window.is_maximized() != 0 => window.restore(),
        "maximize" => window.maximize(),
        "close" => window.close(),
        "leaveAnyway" => {
            with(|shell| shell.leave_anyway = true);
            window.close();
        }
        "download" => {
            downloads::act(message["command"].as_str()?, id as u32);
            render();
        }
        "answer" => {
            permissions::answer(id, message["answer"].as_str()?);
            render();
            if let Some(tab) = active_tab() {
                tab.view.request_focus();
            }
        }
        "login" => {
            logins::answer(id, message["answer"].as_str()?, message["chosen"].as_u64().unwrap_or_default() as usize);
            render();
            if let Some(tab) = active_tab().filter(|_| with(|shell| shell.covered) == Some(false)) {
                tab.view.request_focus();
            }
        }
        "pick" => pages::pick(&active_browser()?),
        "picked" => {
            pages::answer(&active_browser()?, message["answer"].as_str()?);
            render();
            active_tab()?.view.request_focus();
        }
        "mini" => pages::toggle_mini(&active_browser()?),
        "showHidden" => {
            pages::show_all(message["site"].as_str()?);
            send_settings();
        }
        "passwords" => send_passwords(message["query"].as_str()?),
        "password" => {
            let (origin, user) = (message["origin"].as_str()?, message["user"].as_str()?);
            match message["command"].as_str()? {
                "show" => run(&format!("shell.password({}, {}, {})", json!(origin), json!(user), json!(vault::password(origin, user)))),
                "copy" => copy_secret(&vault::password(origin, user)?),
                "copyUser" => copy(user),
                "remove" => vault::remove(origin, user),
                "save" => {
                    let origin = vault::origin_of(origin).or_else(|| vault::origin_of(&format!("https://{origin}")));
                    let saved = origin.is_some_and(|origin| vault::save_login(&origin, user, message["password"].as_str().unwrap_or_default()));
                    run(&format!("shell.saved({saved})"));
                }
                "allowAgain" => vault::allow_again(origin),
                _ => {}
            }
        }
        "inventPassword" => run(&format!("shell.invented({})", json!(vault::invent()))),
        // Deriving the key takes a moment on purpose.
        "unlock" => {
            let master = message["master"].as_str()?.to_owned();
            in_background(move || format!("shell.unlocked({})", vault::unlock(&master)));
        }
        "lock" => vault::lock(),
        "setMaster" => {
            let (old, new) = (message["old"].as_str()?.to_owned(), message["new"].as_str()?.to_owned());
            in_background(move || format!("shell.masterSet({}, {})", vault::set_master(&old, &new), !new.is_empty()));
        }
        "importPasswords" => in_background(|| format!("shell.passwordsImported({})", json!(vault::import_browsers()))),
        "importCsv" => {
            let host = with(|shell| shell.view.clone())?.browser()?.host()?;
            let mut kinds = CefStringList::new();
            kinds.append(".csv");
            host.run_file_dialog(FileDialogMode::OPEN, Some(&state::tr("Passwörter übernehmen", "Import passwords").into()), None, Some(&mut kinds), Some(&mut ReadCsv::new()));
        }
        "exportCsv" => {
            let path = downloads::folder().join(state::tr("Passwörter.csv", "Passwords.csv"));
            let done = vault::export_csv(&path);
            run(&format!("shell.exported({}, {done})", json!(path.to_string_lossy())));
        }
        "bookmark" => toggle_bookmark()?,
        "library" => {
            let query = message["query"].as_str()?;
            let view = message["view"].as_str()?;
            let (list, more) = match view {
                "history" => history::latest(query, 300),
                "extensions" => {
                    extensions::forget_pinned();
                    (extensions::find(query), false)
                }
                _ => (bookmarks::find(query), false),
            };
            run(&format!("shell.library({}, {}, {}, {more})", json!(view), json!(query), json!(list)));
        }
        "forget" => {
            let url = message["url"].as_str()?;
            match message["view"].as_str()? {
                "history" => {
                    history::remove(url);
                    save_session();
                }
                _ => bookmarks::remove(url),
            }
            render();
        }
        "clearHistory" => {
            history::clear();
            with(|shell| shell.closed.clear());
            save_session();
        }
        "editBookmark" => bookmarks::edit(message["url"].as_str()?, message["title"].as_str()?, message["folder"].as_str()?),
        "renameFolder" => bookmarks::rename_folder(message["from"].as_str()?, message["to"].as_str()?),
        "importBrave" => run(&format!("shell.imported({})", json!(bookmarks::import_all()))),
        "openFind" => find_in_page(),
        "find" => {
            let host = active_browser()?.host()?;
            let flag = |name: &str| message[name].as_bool().unwrap_or(false) as i32;
            match message["query"].as_str()? {
                "" => host.stop_finding(1),
                query => host.find(Some(&query.into()), flag("forward"), 0, flag("next")),
            }
        }
        "endFind" => {
            let tab = with(|shell| shell.tabs.iter().find(|tab| tab.id == id).cloned())??;
            tab.browser?.host()?.stop_finding(0);
            if message["focus"].as_bool()? {
                tab.view.request_focus();
            }
        }
        _ => {}
    }
    Some(())
}

/// Does something slow and then runs the code it returns in the interface.
fn in_background(work: impl FnOnce() -> String + Send + 'static) {
    std::thread::spawn(move || post_task(ThreadId::UI, Some(&mut RunCode::new(work()))));
}

/// An update has arrived, or cannot. Comes from a background thread.
pub fn update_changed() {
    post_task(ThreadId::UI, Some(&mut RunCode::new("shell.updateChanged()".to_owned())));
}

fn send_settings() {
    let mut data = settings::describe();
    data["flatpak"] = json!(updates::in_flatpak());
    data["update"] = if updates::ready() { json!("ready") } else { json!(updates::available()) };
    data["blocked"] = json!(state::BLOCKED.load(std::sync::atomic::Ordering::Relaxed));
    data["lists"] = json!(state::store().age().map(|age| age.as_secs()));
    data["chromium"] = json!(updates::chromium());
    data["version"] = json!(env!("CARGO_PKG_VERSION").trim_end_matches(".0"));
    run(&format!("shell.settings({data})"));
    in_background(|| format!("shell.isDefault({})", is_default()));
}

/// Marks that the welcome of the first start was shown.
const WELCOMED: &str = "welcomed";

fn is_default() -> bool {
    let answer = std::process::Command::new("xdg-settings").args(["get", "default-web-browser"]).output();
    answer.is_ok_and(|answer| String::from_utf8_lossy(&answer.stdout).trim() == format!("{}.desktop", state::APP_ID))
}

fn toggle_bookmark() -> Option<()> {
    let tab = active_tab()?;
    bookmarks::toggle(&tab.url, &tab.title);
    render();
    Some(())
}

fn send_passwords(query: &str) {
    run(&format!("shell.passwords({}, {})", json!(query), vault::describe(query)));
}

pub fn open_passwords() {
    open_library("passwords");
}

/// Tells the clipboard history not to keep it, which a page cannot do.
fn copy_secret(secret: &str) {
    use std::{io::Write as _, process::{Command, Stdio}};
    let program = Command::new("wl-copy").arg("--sensitive").stdin(Stdio::piped()).stderr(Stdio::null()).spawn();
    let copied = program.and_then(|mut program| {
        // Closed again at the end of this line, or wl-copy would wait for more.
        program.stdin.take().map(|mut input| input.write_all(secret.as_bytes())).transpose()?;
        program.wait()
    });
    if !copied.is_ok_and(|status| status.success()) {
        copy(secret);
    }
}

wrap_run_file_dialog_callback! {
    struct ReadCsv;

    impl RunFileDialogCallback {
        fn on_file_dialog_dismissed(&self, file_paths: Option<&mut CefStringList>) {
            let Some(path) = file_paths.and_then(|paths| std::mem::take(paths).into_iter().next()) else { return };
            run(&format!("shell.csvImported({})", json!(vault::import_csv(path.as_ref()))));
        }
    }
}

fn open_library(view: &str) {
    open_menu(false);
    if with(|shell| shell.fullscreen) == Some(true) {
        leave_fullscreen();
    }
    focus_shell();
    run(&format!("shell.openLibrary({})", json!(view)));
}

fn save_session() {
    state::save_total();
    if let Some(tabs) = with(|shell| open_tabs(shell)) {
        history::save(&tabs);
    }
}

/// Opens the search on the page, in the header.
fn find_in_page() {
    if active_tab().is_none() {
        return;
    }
    if with(|shell| shell.fullscreen) == Some(true) {
        leave_fullscreen();
    }
    focus_shell();
    run("shell.find()");
}

/// Takes a picture of the page to show, blurred, behind the search box.
fn snapshot() -> Option<()> {
    let host = active_browser()?.host()?;
    let registration = host.add_dev_tools_message_observer(Some(&mut SnapshotObserver::new()));
    with(|shell| shell.snapshots = registration);
    let mut options = dictionary_value_create()?;
    options.set_string(Some(&"format".into()), Some(&"jpeg".into()));
    options.set_int(Some(&"quality".into()), 40);
    host.execute_dev_tools_method(
        SNAPSHOT_ID,
        Some(&"Page.captureScreenshot".into()),
        Some(&mut options),
    );
    Some(())
}

wrap_dev_tools_message_observer! {
    struct SnapshotObserver;

    impl DevToolsMessageObserver {
        fn on_dev_tools_method_result(
            &self,
            _browser: Option<&mut Browser>,
            message_id: ::std::os::raw::c_int,
            success: ::std::os::raw::c_int,
            result: Option<&[u8]>,
        ) {
            if message_id != SNAPSHOT_ID || success == 0 {
                return;
            }
            let result: Value = serde_json::from_slice(result.unwrap_or_default()).unwrap_or_default();
            if let Some(data) = result["data"].as_str() {
                run(&format!("shell.backdrop('data:image/jpeg;base64,{data}')"));
            }
        }
    }
}

// --- Shortcuts ---

fn shortcut(event: &KeyEvent) -> bool {
    use sys::cef_event_flags_t as Flag;
    let held = |flag: Flag| event.modifiers & flag.0 != 0;
    let (ctrl, shift, alt) = (
        held(Flag::EVENTFLAG_CONTROL_DOWN),
        held(Flag::EVENTFLAG_SHIFT_DOWN),
        held(Flag::EVENTFLAG_ALT_DOWN),
    );
    let key = event.windows_key_code;
    let letter = u8::try_from(key).unwrap_or_default();
    let zoom = |command: ZoomCommand| {
        if let Some(host) = active_browser().and_then(|browser| browser.host()) {
            host.zoom(command);
        }
    };
    match (ctrl, shift, alt, letter) {
        (true, false, false, b'L') => edit_address(),
        (true, true, false, b'L') => {
            if let Some(browser) = active_browser() {
                logins::ask_again(browser.identifier());
                render();
            }
        }
        (false, false, true, b'X') => pick_on_page(),
        (false, false, true, b'P') => {
            if let Some(browser) = active_browser() {
                pages::toggle_mini(&browser);
            }
        }
        (true, false, false, b'T' | b'N') => open_search("", true, false),
        (true, true, false, b'N') => open_search("", true, true),
        (true, false, false, 0xBC) => open_library("settings"),
        (true, true, false, 0x2E) => open_library("settings"),
        (true, false, false, 0x21) => step_tab(-1),
        (true, false, false, 0x22) => step_tab(1),
        (true, true, false, b'R') | (true, false, false, 0x74) => {
            if let Some(browser) = active_browser() {
                browser.reload_ignore_cache();
            }
        }
        (true, false, false, b'W' | 0x73) => {
            if let Some(tab) = active_tab() {
                close_tab(tab.id);
            }
        }
        (true, true, false, b'T') => reopen_closed(0),
        (true, _, false, 0x09) => step_tab(if shift { -1 } else { 1 }),
        (true, false, false, b'1'..=b'9') => {
            let tab = with(|shell| {
                let index = (letter - b'1') as usize;
                let tab = if letter == b'9' { shell.tabs.last() } else { shell.tabs.get(index) };
                tab.map(|tab| tab.id)
            });
            if let Some(Some(id)) = tab {
                select(id);
            }
        }
        (true, false, false, b'R') | (false, false, false, 0x74) => {
            if let Some(browser) = active_browser() {
                browser.reload();
            }
        }
        (false, false, true, 0x25) => {
            if let Some(browser) = active_browser() {
                browser.go_back();
            }
        }
        (false, false, true, 0x27) => {
            if let Some(browser) = active_browser() {
                browser.go_forward();
            }
        }
        (true, _, false, 0xBB | 0x6B) => zoom(ZoomCommand::IN),
        (true, _, false, 0xBD | 0x6D) => zoom(ZoomCommand::OUT),
        (true, false, false, b'0' | 0x60) => zoom(ZoomCommand::RESET),
        (false, false, false, 0x7A) => set_fullscreen(None),
        (false, false, false, 0x7B) => {
            if let Some(host) = active_browser().and_then(|browser| browser.host()) {
                host.show_dev_tools(None, None, None, None);
            }
        }
        _ => return false,
    }
    true
}

/// Alt+X: the next click hides what it lands on.
fn pick_on_page() {
    if let Some(tab) = active_tab() {
        tab.view.request_focus();
        if let Some(browser) = &tab.browser {
            pages::pick(browser);
        }
    }
}

/// `back`: 0 is the tab closed last, 1 the one before, and so on.
fn reopen_closed(back: usize) {
    let url = with(|shell| {
        let index = shell.closed.len().checked_sub(back + 1)?;
        Some(shell.closed.remove(index).0)
    });
    if let Some(Some(url)) = url {
        new_tab(&url);
        render();
    }
}

/// The steps of Chromium's own zoom.
const ZOOMS: [f64; 15] = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];

/// Chromium counts zoom in powers of 1.2.
fn zoom_percent() -> Option<u32> {
    let level = active_browser()?.host()?.zoom_level();
    Some((1.2f64.powf(level) * 100.0).round() as u32)
}

/// One step bigger or smaller, or back to 100 %.
fn zoom_step(step: i32) -> Option<u32> {
    let host = active_browser()?.host()?;
    let now = 1.2f64.powf(host.zoom_level());
    let next = match step {
        0 => 1.0,
        1 => ZOOMS.into_iter().find(|zoom| *zoom > now + 0.001).unwrap_or(ZOOMS[ZOOMS.len() - 1]),
        _ => ZOOMS.into_iter().rev().find(|zoom| *zoom < now - 0.001).unwrap_or(ZOOMS[0]),
    };
    host.set_zoom_level(next.ln() / 1.2f64.ln());
    Some((next * 100.0).round() as u32)
}

/// The entries of the menu behind "⋯".
fn page_command(command: &str, message: &Value) -> Option<()> {
    match command {
        "private" => open_search("", true, true),
        "reopen" => reopen_closed(message["index"].as_u64().unwrap_or(0) as usize),
        "find" => find_in_page(),
        "zoomIn" | "zoomOut" | "zoomReset" => {
            let step = match command { "zoomIn" => 1, "zoomOut" => -1, _ => 0 };
            run_in_menu(&format!("shell.zoomShown({})", zoom_step(step)?));
        }
        "pick" => pick_on_page(),
        "print" => print(&active_browser()?),
        "fullscreen" => set_fullscreen(None),
        _ => {}
    }
    Some(())
}

/// Keys that pages may use themselves, so they only count if the page ignored them.
fn late_shortcut(event: &KeyEvent) -> bool {
    use sys::cef_event_flags_t as Flag;
    let held = |flag: Flag| event.modifiers & flag.0 != 0;
    let (ctrl, shift) = (held(Flag::EVENTFLAG_CONTROL_DOWN), held(Flag::EVENTFLAG_SHIFT_DOWN));
    if held(Flag::EVENTFLAG_ALT_DOWN) {
        return false;
    }
    match (ctrl, event.windows_key_code) {
        (true, 0x46) if !shift => find_in_page(),
        (true, 0x44) if !shift => {
            toggle_bookmark();
        }
        (true, 0x50) if !shift => {
            if let Some(browser) = active_browser() {
                print(&browser);
            }
        }
        (true, 0x48) if !shift => open_library("history"),
        (true, 0x4F) if shift => open_library("bookmarks"),
        (true, 0x47) | (false, 0x72) => run(&format!("shell.findNext({})", !shift)),
        _ => return false,
    }
    true
}

/// `None` switches to the other state.
fn set_fullscreen(on: Option<bool>) {
    let Some((window, stage, on)) = with(|shell| {
        shell.fullscreen = on.unwrap_or(!shell.fullscreen);
        (shell.window.clone(), shell.stage.clone(), shell.fullscreen)
    }) else {
        return;
    };
    arrange(&stage, on);
    window.set_fullscreen(on as i32);
    layout();
}

// --- Browser callbacks ---

wrap_client! {
    struct ShellClient;

    impl Client {
        fn request_handler(&self) -> Option<RequestHandler> {
            Some(app::PotooRequestHandler::new())
        }

        fn context_menu_handler(&self) -> Option<ContextMenuHandler> {
            Some(app::PotooContextMenuHandler::new())
        }

        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(ShellLifeSpanHandler::new())
        }

        fn display_handler(&self) -> Option<DisplayHandler> {
            Some(ShellDisplayHandler::new())
        }

        fn download_handler(&self) -> Option<DownloadHandler> {
            Some(downloads::PotooDownloadHandler::new())
        }

        fn permission_handler(&self) -> Option<PermissionHandler> {
            Some(permissions::PotooPermissionHandler::new())
        }

        fn print_handler(&self) -> Option<PrintHandler> {
            Some(printing::PotooPrintHandler::new())
        }

        fn find_handler(&self) -> Option<FindHandler> {
            Some(ShellFindHandler::new())
        }

        fn load_handler(&self) -> Option<LoadHandler> {
            Some(ShellLoadHandler::new())
        }

        fn keyboard_handler(&self) -> Option<KeyboardHandler> {
            Some(ShellKeyboardHandler::new())
        }

        fn drag_handler(&self) -> Option<DragHandler> {
            Some(ShellDragHandler::new())
        }

        fn command_handler(&self) -> Option<CommandHandler> {
            Some(ShellCommandHandler::new())
        }

        fn focus_handler(&self) -> Option<FocusHandler> {
            Some(ShellFocusHandler::new())
        }

        fn on_process_message_received(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _source_process: ProcessId,
            message: Option<&mut ProcessMessage>,
        ) -> ::std::os::raw::c_int {
            let Some(message) = message else { return 0 };
            if text(&message.name()) == logins::FOUND_MESSAGE {
                let (Some(browser), Some(frame)) = (browser, frame) else { return 1 };
                if let Some(id) = tab_of(Some(browser)) {
                    let private = with(|shell| shell.tabs.iter().any(|tab| tab.id == id && tab.private));
                    logins::heard(browser, frame, private == Some(true), message);
                }
                return 1;
            }
            if text(&message.name()) == pages::HEARD_MESSAGE {
                let (Some(browser), Some(frame)) = (browser, frame) else { return 1 };
                if let Some(id) = tab_of(Some(browser)) {
                    let private = with(|shell| shell.tabs.iter().any(|tab| tab.id == id && tab.private));
                    pages::heard(browser, frame, private == Some(true), message);
                }
                return 1;
            }
            if text(&message.name()) == search::HEARD_MESSAGE {
                let (Some(browser), Some(frame)) = (browser, frame) else { return 1 };
                if let Some(id) = tab_of(Some(browser)) {
                    let private = with(|shell| shell.tabs.iter().any(|tab| tab.id == id && tab.private));
                    search::heard(frame, private != Some(false), message);
                }
                return 1;
            }
            if text(&message.name()) != MESSAGE || !is_shell(browser.as_deref()) {
                return 0;
            }
            let data = message.argument_list().map(|list| text(&list.string(0))).unwrap_or_default();
            act(&serde_json::from_str(&data).unwrap_or_default());
            1
        }
    }
}

/// Only the interface itself may send commands, even if a tab shows the same address.
fn is_shell(browser: Option<&Browser>) -> bool {
    let views = with(|shell| [shell.view.clone(), shell.menu.clone()]);
    let mut own = views.into_iter().flatten().filter_map(|view| view.browser());
    browser.is_some_and(|browser| own.any(|own| own.identifier() == browser.identifier()))
}

// --- Sleeping tabs ---

/// Tabs not looked at for this long give their memory back. They load again when they are chosen.
const DOZE_AFTER: Duration = Duration::from_secs(30 * 60);
/// Milliseconds between two looks.
const DOZE_CHECK: i64 = 60_000;

fn doze() {
    if !settings::on("sleepTabs") {
        return;
    }
    let tired: Vec<i32> = with(|shell| {
        let tired = shell.tabs.iter().filter(|tab| {
            Some(tab.id) != shell.active
                && !tab.asleep
                && !tab.private
                && !tab.loading
                && tab.live.is_empty()
                && tab.url.starts_with("http")
                && tab.seen.elapsed() > DOZE_AFTER
        });
        tired.map(|tab| tab.id).collect()
    })
    .unwrap_or_default();
    for id in tired {
        put_to_sleep(id);
    }
}

/// Closes the page of a tab but keeps the tab, as if it came from the last run.
fn put_to_sleep(id: i32) -> Option<()> {
    let (old, url, browser, stage, private) = with(|shell| {
        let tab = shell.tabs.iter().find(|tab| tab.id == id)?;
        Some((tab.view.clone(), tab.url.clone(), tab.browser.clone()?, shell.stage.clone(), tab.private))
    })??;
    let number = browser.identifier();
    // Something still going on in it: a download, a video, a question to the user, a sign-in.
    let busy = downloads::active(Some(number)) > 0
        || !pages::describe_video(number).is_empty()
        || permissions::describe(number).is_some()
        || logins::describe(number).is_some();
    if busy {
        return None;
    }
    if !private {
        // Chromium ends its page but keeps the tab, so extensions still see it, and loads it again
        // when it is shown.
        with(|shell| {
            if let Some(tab) = shell.tabs.iter_mut().find(|tab| tab.id == id) {
                tab.asleep = true;
            }
        });
        browser.host()?.execute_chrome_command(POTOO_DISCARD_TAB, WindowOpenDisposition::CURRENT_TAB);
        render();
        return Some(());
    }
    let view = create_view(id, &url, false)?;
    with(|shell| {
        if let Some(tab) = shell.tabs.iter_mut().find(|tab| tab.id == id) {
            tab.view = view;
            tab.browser = None;
            tab.asleep = true;
            tab.back = false;
            tab.forward = false;
        }
    });
    // Dropping the last reference to the view closes the page.
    stage.remove_child_view(Some(&mut View::from(&old)));
    render();
    Some(())
}

wrap_task! {
    struct Doze;

    impl Task {
        fn execute(&self) {
            doze();
            look_for_strays();
            post_delayed_task(ThreadId::UI, Some(&mut Doze::new()), DOZE_CHECK);
        }
    }
}

wrap_task! {
    struct CloseTab {
        id: i32,
    }

    impl Task {
        fn execute(&self) {
            close_tab(self.id);
        }
    }
}

wrap_completion_callback! {
    struct Done;

    impl CompletionCallback {}
}

wrap_task! {
    struct Reload {
        browser: Browser,
    }

    impl Task {
        fn execute(&self) {
            self.browser.reload();
        }
    }
}

wrap_task! {
    struct RunCode {
        code: String,
    }

    impl Task {
        fn execute(&self) {
            run(&self.code);
            render();
        }
    }
}

wrap_task! {
    struct CloseBrowser {
        browser: Browser,
    }

    impl Task {
        fn execute(&self) {
            close_chrome_tab(&self.browser);
        }
    }
}

wrap_task! {
    struct SelectTab {
        id: i32,
    }

    impl Task {
        fn execute(&self) {
            select(self.id);
        }
    }
}

wrap_task! {
    struct FlushWanted;

    impl Task {
        fn execute(&self) {
            ask_for_chrome_tabs();
        }
    }
}

// A tab asked for has not arrived in our window.
wrap_task! {
    struct AskAgain;

    impl Task {
        fn execute(&self) {
            with(|shell| shell.asked = shell.asked.saturating_sub(1));
            ask_for_chrome_tabs();
        }
    }
}

wrap_task! {
    struct RemoveView {
        root: Panel,
        view: BrowserView,
    }

    impl Task {
        fn execute(&self) {
            self.root.remove_child_view(Some(&mut View::from(&self.view)));
        }
    }
}

wrap_life_span_handler! {
    struct ShellLifeSpanHandler;

    impl LifeSpanHandler {
        // Only what the user clicked may open something; see on_popup_browser_view_created.
        fn on_before_popup(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: ::std::os::raw::c_int,
            _target_url: Option<&CefString>,
            _target_frame_name: Option<&CefString>,
            _target_disposition: WindowOpenDisposition,
            user_gesture: ::std::os::raw::c_int,
            _popup_features: Option<&PopupFeatures>,
            _window_info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra_info: Option<&mut Option<DictionaryValue>>,
            _no_javascript_access: Option<&mut ::std::os::raw::c_int>,
        ) -> ::std::os::raw::c_int {
            (user_gesture == 0) as _
        }

        fn on_after_created(&self, browser: Option<&mut Browser>) {
            // The first Chrome-style browser is the first tab of the view of the normal tabs. CEF does
            // not tell that view's delegate about it.
            let chrome = browser.as_deref().filter(|browser| browser.host().is_some_and(|host| host.runtime_style() == RuntimeStyle::CHROME));
            if let Some(chrome) = chrome && ANCHOR.lock().unwrap().is_none() {
                *ANCHOR.lock().unwrap() = Some(chrome.clone());
                post_task(ThreadId::UI, Some(&mut FlushWanted::new()));
            }
            let chrome_tab = browser.as_deref().filter(|browser| is_chrome_tab(browser)).cloned();
            if std::env::var_os("POTOO_DEBUG").is_some() && let Some(browser) = browser.as_deref() {
                let style = browser.host().map(|host| host.runtime_style() == RuntimeStyle::CHROME);
                eprintln!("potoo: Browser {} erstellt, Chrome {style:?}, Tab {}", browser.identifier(), chrome_tab.is_some());
            }
            app::browser_opened(browser);
            if let Some(browser) = chrome_tab {
                look_for_strays_soon();
                chrome_tab_created(browser);
            }
        }

        // A page closed itself. By default CEF would close the whole window.
        fn do_close(&self, browser: Option<&mut Browser>) -> ::std::os::raw::c_int {
            let Some(tab) = tab_of(browser.as_deref()) else { return 0 };
            post_task(ThreadId::UI, Some(&mut CloseTab::new(tab)));
            1
        }

        fn on_before_close(&self, browser: Option<&mut Browser>) {
            // Chromium or an extension closed a normal tab: the tab goes as well.
            if let Some(id) = tab_of(browser.as_deref()) {
                with(|shell| shell.tabs.iter_mut().filter(|tab| tab.id == id).for_each(|tab| tab.browser = None));
                post_task(ThreadId::UI, Some(&mut CloseTab::new(id)));
            }
            if let Some(browser) = &browser {
                permissions::forget(browser.identifier());
                logins::forget(browser.identifier());
                pages::forget(browser.identifier());
            }
            app::browser_closed(browser);
        }
    }
}

wrap_display_handler! {
    struct ShellDisplayHandler;

    impl DisplayHandler {
        fn on_address_change(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            url: Option<&CefString>,
        ) {
            if frame.is_none_or(|frame| frame.is_main() == 0) {
                return;
            }
            let url = url.map(CefString::to_string).unwrap_or_default();
            change(browser, |tab| {
                if state::site_of(&tab.url) != state::site_of(&url) {
                    tab.icon.clear();
                }
                if !tab.private {
                    history::visit(&url);
                }
                tab.url = url;
            });
        }

        fn on_title_change(&self, browser: Option<&mut Browser>, title: Option<&CefString>) {
            let title = title.map(CefString::to_string).unwrap_or_default();
            change(browser, |tab| {
                if !tab.private {
                    history::set_title(&tab.url, &title);
                }
                tab.title = title;
            });
        }

        fn on_favicon_urlchange(&self, browser: Option<&mut Browser>, icon_urls: Option<&mut CefStringList>) {
            let icon = icon_urls.and_then(|urls| std::mem::take(urls).into_iter().next()).unwrap_or_default();
            change(browser, |tab| {
                if !tab.private {
                    history::set_icon(&tab.url, &icon);
                }
                tab.icon = icon;
            });
        }

        fn on_media_access_change(
            &self,
            browser: Option<&mut Browser>,
            has_video_access: ::std::os::raw::c_int,
            has_audio_access: ::std::os::raw::c_int,
        ) {
            change(browser, |tab| {
                tab.live = match (has_video_access != 0, has_audio_access != 0) {
                    (true, true) => state::tr("Bild und Ton werden aufgenommen", "Picture and sound are being recorded"),
                    (true, false) => state::tr("Bild wird aufgenommen", "Picture is being recorded"),
                    (false, true) => state::tr("Ton wird aufgenommen", "Sound is being recorded"),
                    (false, false) => "",
                };
            });
        }

        fn on_fullscreen_mode_change(&self, _browser: Option<&mut Browser>, fullscreen: ::std::os::raw::c_int) {
            set_fullscreen(Some(fullscreen != 0));
        }
    }
}

wrap_load_handler! {
    struct ShellLoadHandler;

    impl LoadHandler {
        // Another page has replaced the old one.
        fn on_load_start(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _transition_type: TransitionType,
        ) {
            if let (Some(browser), Some(frame)) = (&browser, &frame) {
                pages::new_page(browser.identifier(), frame);
                let id = tab_of(Some(browser));
                search::new_page(frame, with(|shell| shell.tabs.iter().any(|tab| Some(tab.id) == id && tab.private)) == Some(true));
            }
            let Some(browser) = browser.filter(|_| frame.is_some_and(|frame| frame.is_main() != 0)) else { return };
            permissions::forget(browser.identifier());
            logins::new_page(browser.identifier());
            if let Some(tab) = tab_of(Some(browser)) {
                run(&format!("globalThis.shell?.pageChanged({tab})"));
                render();
            }
        }

        fn on_load_error(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            error_code: Errorcode,
            _error_text: Option<&CefString>,
            _failed_url: Option<&CefString>,
        ) {
            let offline = *error_code.as_ref() == sys::cef_errorcode_t::ERR_INTERNET_DISCONNECTED;
            if !offline || !settings::on("antics") || frame.is_none_or(|frame| frame.is_main() == 0) {
                return;
            }
            change(browser, |tab| tab.offline = true);
            layout();
            if with(|shell| shell.page_hidden()) == Some(true) {
                focus_shell();
            }
        }

        fn on_loading_state_change(
            &self,
            browser: Option<&mut Browser>,
            is_loading: ::std::os::raw::c_int,
            can_go_back: ::std::os::raw::c_int,
            can_go_forward: ::std::os::raw::c_int,
        ) {
            let mut returns = false;
            change(browser, |tab| {
                tab.loading = is_loading != 0;
                tab.back = can_go_back != 0;
                tab.forward = can_go_forward != 0;
                returns = tab.offline && tab.loading;
                tab.offline &= !tab.loading;
            });
            if returns {
                layout();
            }
            if is_loading == 0 {
                save_session();
            }
        }
    }
}

wrap_command_handler! {
    struct ShellCommandHandler;

    impl CommandHandler {
        // Chromium's own commands, from its shortcuts and menus: Potoo has its own for what it offers.
        fn on_chrome_command(
            &self,
            _browser: Option<&mut Browser>,
            command_id: ::std::os::raw::c_int,
            _disposition: WindowOpenDisposition,
        ) -> ::std::os::raw::c_int {
            let own = OWN_COMMAND.load(std::sync::atomic::Ordering::Relaxed);
            if !own && std::env::var_os("POTOO_DEBUG").is_some() {
                eprintln!("potoo: Chromium-Befehl {command_id} gesperrt");
            }
            (!own) as _
        }
    }
}

wrap_focus_handler! {
    struct ShellFocusHandler;

    impl FocusHandler {
        // CEF focuses a page when it starts to load. For a normal tab that would make it Chromium's
        // active tab, also when it is meant to stay behind. And a page hidden behind the search box
        // or the sidebar would take the keys away from it.
        fn on_set_focus(&self, browser: Option<&mut Browser>, source: FocusSource) -> ::std::os::raw::c_int {
            let Some(id) = tab_of(browser.as_deref()) else { return 0 };
            let hidden = with(|shell| shell.active != Some(id) || shell.page_hidden() || shell.menu_open);
            (source == FocusSource::NAVIGATION && hidden == Some(true)) as _
        }

        // Only the tab Chromium shows can get the keyboard. If that is another normal tab than ours,
        // an extension or Chromium has chosen it: Potoo shows it too.
        fn on_got_focus(&self, browser: Option<&mut Browser>) {
            look_for_strays_soon();
            let Some(id) = tab_of(browser.as_deref()) else { return };
            let other = with(|shell| {
                shell.active != Some(id)
                    && shell.tabs.iter().any(|tab| tab.id == id && !tab.private)
                    && shell.quiet_until.is_none_or(|until| Instant::now() > until)
            });
            if other == Some(true) {
                post_task(ThreadId::UI, Some(&mut SelectTab::new(id)));
            }
        }
    }
}

wrap_find_handler! {
    struct ShellFindHandler;

    impl FindHandler {
        fn on_find_result(
            &self,
            browser: Option<&mut Browser>,
            _identifier: ::std::os::raw::c_int,
            count: ::std::os::raw::c_int,
            _selection_rect: Option<&Rect>,
            active_match_ordinal: ::std::os::raw::c_int,
            final_update: ::std::os::raw::c_int,
        ) {
            if let Some(tab) = tab_of(browser.as_deref()) {
                run(&format!("shell.found({tab}, {count}, {active_match_ordinal}, {})", final_update != 0));
            }
        }
    }
}

wrap_keyboard_handler! {
    struct ShellKeyboardHandler;

    impl KeyboardHandler {
        fn on_pre_key_event(
            &self,
            _browser: Option<&mut Browser>,
            event: Option<&KeyEvent>,
            _os_event: Option<&mut sys::XEvent>,
            _is_keyboard_shortcut: Option<&mut ::std::os::raw::c_int>,
        ) -> ::std::os::raw::c_int {
            event.is_some_and(|event| event.type_ == KeyEventType::RAWKEYDOWN && shortcut(event)) as _
        }

        fn on_key_event(
            &self,
            browser: Option<&mut Browser>,
            event: Option<&KeyEvent>,
            _os_event: Option<&mut sys::XEvent>,
        ) -> ::std::os::raw::c_int {
            let handled = event.is_some_and(|event| event.type_ == KeyEventType::RAWKEYDOWN && late_shortcut(event));
            // What the interface leaves alone must not reach Chromium's shortcuts in the window: Esc
            // would stop the page that is loading.
            (handled || is_shell(browser.as_deref())) as _
        }
    }
}

wrap_drag_handler! {
    struct ShellDragHandler;

    impl DragHandler {
        // The parts of the interface that move the window.
        fn on_draggable_regions_changed(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            regions: Option<&[DraggableRegion]>,
        ) {
            let main = with(|shell| shell.view.clone()).and_then(|view| view.browser());
            let from = browser.map(|browser| browser.identifier());
            if main.is_some_and(|main| Some(main.identifier()) == from) && let Some(window) = with(|shell| shell.window.clone()) {
                window.set_draggable_regions(regions);
            }
        }
    }
}

// --- Windows that Chromium opens by itself ---
// After installing an extension, for example, Chromium wants to show one of its own windows. It is
// not needed: what it should show becomes a tab.

wrap_client! {
    pub struct ForeignClient;

    impl Client {
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(ForeignLifeSpanHandler::new())
        }

        fn request_handler(&self) -> Option<RequestHandler> {
            Some(ForeignRequestHandler::new())
        }
    }
}

/// Sign-in windows of extensions (`chrome.identity.launchWebAuthFlow`) and the popups they open.
/// They stay windows: the extension waits for the sign-in to end in exactly this window.
static SIGN_IN: Mutex<Vec<i32>> = Mutex::new(Vec::new());
/// Popups a sign-in window has asked for and that are not there yet.
static SIGN_IN_POPUPS: Mutex<usize> = Mutex::new(0);

fn is_sign_in(browser: Option<&Browser>) -> bool {
    browser.is_some_and(|browser| SIGN_IN.lock().unwrap().contains(&browser.identifier()))
}

wrap_life_span_handler! {
    struct ForeignLifeSpanHandler;

    impl LifeSpanHandler {
        fn on_before_popup(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: ::std::os::raw::c_int,
            _target_url: Option<&CefString>,
            _target_frame_name: Option<&CefString>,
            _target_disposition: WindowOpenDisposition,
            _user_gesture: ::std::os::raw::c_int,
            _popup_features: Option<&PopupFeatures>,
            _window_info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra_info: Option<&mut Option<DictionaryValue>>,
            _no_javascript_access: Option<&mut ::std::os::raw::c_int>,
        ) -> ::std::os::raw::c_int {
            // "Sign in with Google" and the like, from inside a sign-in window.
            if is_sign_in(browser.as_deref()) {
                *SIGN_IN_POPUPS.lock().unwrap() += 1;
            }
            0
        }

        fn on_after_created(&self, browser: Option<&mut Browser>) {
            let Some(browser) = browser.cloned() else { return };
            app::browser_opened(Some(&mut browser.clone()));
            // Chromium loads the sign-in page of an extension before it puts it into a window. All
            // other windows of Chromium's own start empty.
            let loaded = browser.main_frame().map(|frame| text(&frame.url())).unwrap_or_default();
            if std::env::var_os("POTOO_DEBUG").is_some() {
                eprintln!("potoo: Browser {} in einem fremden Fenster, Adresse {loaded:?}", browser.identifier());
            }
            if OWN_COMMAND.load(std::sync::atomic::Ordering::Relaxed) {
                // The tab we have just asked for, in the wrong window.
                CloseForeign::new(browser).execute();
                post_delayed_task(ThreadId::UI, Some(&mut AskAgain::new()), 200);
                return;
            }
            let asked = {
                let mut popups = SIGN_IN_POPUPS.lock().unwrap();
                let asked = *popups > 0;
                *popups = popups.saturating_sub(1);
                asked
            };
            if asked || loaded.starts_with("https://") || loaded.starts_with("http://") {
                SIGN_IN.lock().unwrap().push(browser.identifier());
                look_for_strays_soon();
                return;
            }
            post_task(ThreadId::UI, Some(&mut CloseForeign::new(browser)));
        }

        fn on_before_close(&self, browser: Option<&mut Browser>) {
            if let Some(browser) = browser.as_deref() {
                SIGN_IN.lock().unwrap().retain(|id| *id != browser.identifier());
            }
            app::browser_closed(browser);
        }
    }
}

wrap_request_handler! {
    struct ForeignRequestHandler;

    impl RequestHandler {
        fn on_before_browse(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _user_gesture: ::std::os::raw::c_int,
            _is_redirect: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            if is_sign_in(browser.as_deref()) {
                return 0;
            }
            let url = request.map(|request| text(&request.url())).unwrap_or_default();
            if frame.is_some_and(|frame| frame.is_main() != 0)
                && ["http://", "https://", "chrome-extension://"].iter().any(|start| url.starts_with(start))
            {
                new_tab(&url);
            }
            1
        }
    }
}

wrap_task! {
    struct CloseForeign {
        browser: Browser,
    }

    impl Task {
        fn execute(&self) {
            let mut browser = self.browser.clone();
            if let Some(window) = browser_view_get_for_browser(Some(&mut browser)).and_then(|view| view.window()) {
                window.hide();
            }
            if let Some(host) = browser.host() {
                host.close_browser(1);
            }
        }
    }
}

/// Nobody should ever see Chromium's own window with its row of tabs. Whatever opens one, such as an
/// extension that moves a tab into a window of its own: the page comes back as a tab of ours.
fn look_for_strays() {
    // Not by way of the window: CEF goes on naming ours for a tab that has been moved elsewhere.
    let can = |browser: &Browser, command| browser.host().is_some_and(|host| host.can_execute_chrome_command(command) != 0);
    let strays = with(|shell| {
        let strayed = |tab: &&mut Tab| !tab.private && tab.browser.as_ref().is_some_and(|browser| can(browser, IDC_FOCUS_LOCATION));
        // Without its browser, the tab stays when that one closes.
        shell.tabs.iter_mut().filter(strayed).filter_map(|tab| Some((tab.id, tab.browser.take()?))).collect::<Vec<_>>()
    });
    for (id, browser) in strays.unwrap_or_default() {
        if std::env::var_os("POTOO_DEBUG").is_some() {
            eprintln!("potoo: Tab {id} stand in einem fremden Fenster, kommt zurück");
        }
        CloseForeign::new(browser).execute();
        want_chrome_tab(Wanted::Wake(id));
    }
    // A sign-in window is a small one without tabs.
    let signing_in = SIGN_IN.lock().unwrap().clone();
    for browser in app::browsers().into_iter().filter(|browser| signing_in.contains(&browser.identifier())) {
        if can(&browser, IDC_FOCUS_LOCATION) && !can(&browser, IDC_SHOW_AS_TAB) {
            let url = browser.main_frame().map(|frame| text(&frame.url())).unwrap_or_default();
            CloseForeign::new(browser).execute();
            new_tab(&url);
        }
    }
}

/// Once now and once when Chromium has finished with its window.
fn look_for_strays_soon() {
    for wait in [0, 250, 1000] {
        post_delayed_task(ThreadId::UI, Some(&mut LookForStrays::new()), wait);
    }
}

wrap_task! {
    struct LookForStrays;

    impl Task {
        fn execute(&self) {
            look_for_strays();
        }
    }
}

// --- The interface's own files ---

wrap_scheme_handler_factory! {
    struct ShellSchemeFactory;

    impl SchemeHandlerFactory {
        fn create(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _scheme_name: Option<&CefString>,
            request: Option<&mut Request>,
        ) -> Option<ResourceHandler> {
            let url = text(&request?.url());
            let (mime, body) = match url.strip_prefix(ORIGIN)? {
                "" | "menu" => ("text/html", include_str!("../shell/index.html")),
                "shell.css" => ("text/css", include_str!("../shell/shell.css")),
                "antics.js" => ("text/javascript", include_str!("../shell/antics.js")),
                "homes.js" => ("text/javascript", include_str!("../shell/homes.js")),
                "eggs.js" => ("text/javascript", include_str!("../shell/eggs.js")),
                "lang.js" => ("text/javascript", include_str!("../shell/lang.js")),
                "bird.js" => ("text/javascript", include_str!("../shell/bird.js")),
                "shell.js" => ("text/javascript", include_str!("../shell/shell.js")),
                _ => return None,
            };
            Some(network::respond(mime, body.into()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::insecure;

    #[test]
    fn warns_about_open_connections() {
        for url in ["http://example.com/", "http://8.8.8.8/a", "http://example.com:8080"] {
            assert!(insecure(url), "{url}");
        }
        for url in ["https://example.com/", "http://192.168.1.1/", "http://localhost:3000/", "http://fritz.box/", "about:blank"] {
            assert!(!insecure(url), "{url}");
        }
    }
}
