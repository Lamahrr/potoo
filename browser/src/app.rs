//! Application setup, windows and the shields entries in the context menu.

use crate::{control, downloads, network, pages, permissions, renderer, settings, shell, state, updates};
use cef::*;
use std::sync::{
    Mutex,
    atomic::Ordering,
};

const HOME_PAGE: &str = "chrome://newtab/";
/// A quiet grey with a hint of violet, as ARGB.
pub const THEME_COLOR: u32 = 0xFF6E_6A78;

const MENU_TOGGLE: i32 = sys::cef_menu_id_t::MENU_ID_USER_FIRST as i32;
const MENU_UPDATE: i32 = MENU_TOGGLE + 1;
const MENU_OPEN_LINK: i32 = MENU_TOGGLE + 2;
const MENU_SAVE_LINK: i32 = MENU_TOGGLE + 3;
const MENU_SAVE_IMAGE: i32 = MENU_TOGGLE + 4;
const MENU_RESET: i32 = MENU_TOGGLE + 5;
const MENU_OPEN_PRIVATE: i32 = MENU_TOGGLE + 6;
const MENU_COPY_LINK: i32 = MENU_TOGGLE + 7;
const MENU_SEARCH: i32 = MENU_TOGGLE + 8;
const MENU_PICK: i32 = MENU_TOGGLE + 9;
const MENU_SHOW_ALL: i32 = MENU_TOGGLE + 10;
const MENU_MINI: i32 = MENU_TOGGLE + 11;

/// The start page and toolbar button. Follows from the "key" in ui/manifest.json.
pub const UI_EXTENSION: &str = "ojkpnfmpolfbblceocfjjgckccjhocea";

static BROWSERS: Mutex<Vec<Browser>> = Mutex::new(Vec::new());

wrap_app! {
    pub struct PotooApp;

    impl App {
        fn on_before_command_line_processing(
            &self,
            process_type: Option<&CefString>,
            command_line: Option<&mut CommandLine>,
        ) {
            let is_browser = process_type.is_none_or(|kind| kind.to_string().is_empty());
            let (true, Some(command_line)) = (is_browser, command_line) else { return };
            // Lets the taskbar find the name and icon in potoo-browser.desktop.
            command_line.append_switch_with_value(Some(&"class".into()), Some(&state::APP_ID.into()));
            if state::new_look() {
                // "Sign in with Google" shows Chromium's own list of accounts, which needs a Chrome window.
                // In ours the whole browser crashes. Without it, websites use their normal sign-in.
                let off = state::switch(command_line, "disable-features");
                let off = if off.is_empty() { "FedCm".to_owned() } else { format!("{off},FedCm") };
                command_line.append_switch_with_value(Some(&"disable-features".into()), Some(&off.as_str().into()));
                // Our patched CEF: normal tabs are real Chrome tabs in our window (tools/cef-patches).
                command_line.append_switch(Some(&"cef-views-tabbed".into()));
                return;
            }
            // The start page and the toolbar button.
            let ui = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.join("ui")));
            if let Some(ui) = ui {
                command_line.append_switch_with_value(
                    Some(&"load-extension".into()),
                    Some(&CefString::from(&*ui.to_string_lossy())),
                );
            }
        }

        // Runs in every process, so that all of them know the scheme.
        fn on_register_custom_schemes(&self, registrar: Option<&mut SchemeRegistrar>) {
            use sys::cef_scheme_options_t::*;
            let options = CEF_SCHEME_OPTION_STANDARD as i32
                | CEF_SCHEME_OPTION_SECURE as i32
                | CEF_SCHEME_OPTION_DISPLAY_ISOLATED as i32;
            if let Some(registrar) = registrar {
                registrar.add_custom_scheme(Some(&shell::SCHEME.into()), options);
            }
        }

        fn browser_process_handler(&self) -> Option<BrowserProcessHandler> {
            Some(PotooBrowserProcessHandler::new())
        }

        fn render_process_handler(&self) -> Option<RenderProcessHandler> {
            Some(renderer::PotooRenderProcessHandler::new())
        }
    }
}

wrap_browser_process_handler! {
    struct PotooBrowserProcessHandler;

    impl BrowserProcessHandler {
        fn on_context_initialized(&self) {
            state::load_off_sites();
            if let Err(error) = control::listen() {
                eprintln!("potoo: the toolbar button will not work: {error}");
            }
            apply_first_run_defaults();
            // The defaults above set a neutral colour scheme; the user's own choice comes last.
            if state::new_look()
                && let Some(context) = request_context_get_global_context()
            {
                settings::apply(&context);
            }
            if state::store().is_stale() {
                std::thread::spawn(state::update_engine);
            }

            let url = std::env::args().skip(1).find(|arg| !arg.starts_with('-'));
            if state::new_look() {
                std::thread::spawn(|| updates::check(false));
                shell::open(url);
                return;
            }

            let mut client = PotooClient::new();
            let url = CefString::from(url.as_deref().unwrap_or(HOME_PAGE));
            browser_host_create_browser(
                Some(&WindowInfo::default()),
                Some(&mut client),
                Some(&url),
                Some(&BrowserSettings::default()),
                None,
                None,
            );
        }

        // By default this would open a window in the old look.
        fn on_already_running_app_relaunch(
            &self,
            command_line: Option<&mut CommandLine>,
            _current_directory: Option<&CefString>,
        ) -> ::std::os::raw::c_int {
            if !state::new_look() {
                return 0;
            }
            let mut urls = CefStringList::new();
            if let Some(command_line) = command_line {
                command_line.arguments(Some(&mut urls));
            }
            shell::open_again(urls.into_iter().collect());
            1
        }

        fn on_before_child_process_launch(&self, command_line: Option<&mut CommandLine>) {
            let Some(command_line) = command_line else { return };
            if state::switch(command_line, "type") == "renderer" {
                command_line.append_switch_with_value(
                    Some(&renderer::OFF_SITES_SWITCH.into()),
                    Some(&state::off_sites().as_str().into()),
                );
                if state::in_flatpak() {
                    let dir = state::pages_dir().to_string_lossy().into_owned();
                    command_line.append_switch_with_value(Some(&state::PAGES_DIR_SWITCH.into()), Some(&dir.as_str().into()));
                }
            }
        }

        // For windows opened by Chromium itself, such as with Ctrl+N. Without it they are not filtered.
        // CEF asks for a new handler every time, so the client cannot be kept in here.
        fn default_client(&self) -> Option<Client> {
            if state::new_look() {
                return Some(shell::ForeignClient::new());
            }
            Some(PotooClient::new())
        }

        fn default_request_context_handler(&self) -> Option<RequestContextHandler> {
            Some(PotooRequestContextHandler::new())
        }
    }
}

/// Addresses that the browser shows itself.
const OWN_SCHEMES: &[&str] = &[
    "http", "https", "file", "about", "data", "blob", "javascript", "view-source", "filesystem", "chrome",
    "chrome-extension", "chrome-error", "chrome-untrusted", "devtools", shell::SCHEME,
];

/// Sets private, uncluttered defaults once, so later changes in the settings stick.
fn apply_first_run_defaults() {
    let marker = state::data_dir().join("defaults-applied-2");
    if marker.exists() {
        return;
    }
    let Some(context) = request_context_get_global_context() else { return };
    context.set_chrome_color_scheme(ColorVariant::NEUTRAL, THEME_COLOR);

    let mut failed = false;
    let mut set = |name: &str, fill: &dyn Fn(&Value) -> i32| failed |= !prefer(&context, name, fill);
    // Block third-party cookies.
    set("profile.cookie_controls_mode", &|value| value.set_int(1));
    for name in [
        "privacy_sandbox.m1.topics_enabled",
        "privacy_sandbox.m1.fledge_enabled",
        "privacy_sandbox.m1.ad_measurement_enabled",
        // Bar at the bottom of the start page.
        "ntp_footer.settings.extension_attribution",
    ] {
        set(name, &|value| value.set_bool(0));
    }
    // Google's AI buttons in the address bar; 1 means off.
    for name in ["omnibox.ai_mode_settings", "lens.policy.lens_overlay_settings", "browser.gemini_settings"] {
        set(name, &|value| value.set_int(1));
    }
    set("extensions.pinned_extensions", &|value| {
        let Some(mut list) = list_value_create() else { return 0 };
        list.set_string(0, Some(&UI_EXTENSION.into()));
        value.set_list(Some(&mut list))
    });

    if !failed && let Err(error) = std::fs::write(marker, "") {
        eprintln!("potoo: cannot save the first-run marker: {error}");
    }
}

/// Sets one of Chromium's own settings. Returns whether that worked.
pub fn prefer(context: &RequestContext, name: &str, fill: &dyn Fn(&Value) -> i32) -> bool {
    let Some(mut value) = value_create() else { return false };
    fill(&value);
    // Must not be empty: CEF refuses the call if it cannot report errors.
    let mut error = CefString::from("unknown error");
    let done = context.set_preference(Some(&name.into()), Some(&mut value), Some(&mut error)) != 0;
    if !done {
        eprintln!("potoo: cannot set {name}: {error}");
    }
    done
}

wrap_request_context_handler! {
    pub struct PotooRequestContextHandler;

    impl RequestContextHandler {
        fn on_request_context_initialized(&self, request_context: Option<&mut RequestContext>) {
            if let Some(context) = request_context.filter(|_| state::new_look()) {
                settings::apply(context);
            }
        }

        fn resource_request_handler(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _is_navigation: ::std::os::raw::c_int,
            _is_download: ::std::os::raw::c_int,
            request_initiator: Option<&CefString>,
            _disable_default_handling: Option<&mut ::std::os::raw::c_int>,
        ) -> Option<ResourceRequestHandler> {
            network::handler_for(browser, request, request_initiator)
        }
    }
}

wrap_client! {
    struct PotooClient;

    impl Client {
        fn request_handler(&self) -> Option<RequestHandler> {
            Some(PotooRequestHandler::new())
        }

        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(PotooLifeSpanHandler::new())
        }

        fn context_menu_handler(&self) -> Option<ContextMenuHandler> {
            Some(PotooContextMenuHandler::new())
        }
    }
}

wrap_request_handler! {
    pub struct PotooRequestHandler;

    impl RequestHandler {
        // Links to other programs, such as "mailto:" and "steam:".
        fn on_before_browse(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            user_gesture: ::std::os::raw::c_int,
            _is_redirect: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            let (Some(browser), Some(request)) = (browser, request) else { return 0 };
            let url = CefString::from(&request.url()).to_string();
            let scheme = url.split(':').next().unwrap_or_default().to_ascii_lowercase();
            if !state::new_look() || scheme.is_empty() || OWN_SCHEMES.contains(&&*scheme) || !shell::is_tab(browser) {
                return 0;
            }
            if user_gesture != 0 && ["mailto", "tel"].contains(&&*scheme) {
                downloads::open_url(&url);
            } else {
                permissions::ask_for_program(browser, &scheme, url);
            }
            shell::close_if_empty(browser);
            1
        }

        // Ctrl+click and middle click on a link.
        fn on_open_urlfrom_tab(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            target_url: Option<&CefString>,
            target_disposition: WindowOpenDisposition,
            user_gesture: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            let front = [WindowOpenDisposition::NEW_FOREGROUND_TAB, WindowOpenDisposition::NEW_WINDOW];
            let back = target_disposition == WindowOpenDisposition::NEW_BACKGROUND_TAB;
            let (Some(browser), Some(url)) = (browser, target_url) else { return 0 };
            if !state::new_look() || !(back || front.contains(&target_disposition)) {
                return 0;
            }
            if user_gesture != 0 {
                shell::open_link(browser, &url.to_string(), back, false);
            }
            1
        }

        fn on_render_process_terminated(
            &self,
            browser: Option<&mut Browser>,
            _status: TerminationStatus,
            _error_code: ::std::os::raw::c_int,
            _error_string: Option<&CefString>,
        ) {
            if let Some(browser) = browser {
                shell::crashed(browser);
            }
        }

        fn resource_request_handler(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _is_navigation: ::std::os::raw::c_int,
            _is_download: ::std::os::raw::c_int,
            request_initiator: Option<&CefString>,
            _disable_default_handling: Option<&mut ::std::os::raw::c_int>,
        ) -> Option<ResourceRequestHandler> {
            network::handler_for(browser, request, request_initiator)
        }
    }
}

wrap_life_span_handler! {
    struct PotooLifeSpanHandler;

    impl LifeSpanHandler {
        fn on_after_created(&self, browser: Option<&mut Browser>) {
            browser_opened(browser);
        }

        fn on_before_close(&self, browser: Option<&mut Browser>) {
            browser_closed(browser);
        }
    }
}

pub fn browser_opened(browser: Option<&mut Browser>) {
    BROWSERS.lock().unwrap().extend(browser.cloned());
}

/// Ends the program with the last browser.
pub fn browser_closed(browser: Option<&mut Browser>) {
    let Some(id) = browser.map(|browser| browser.identifier()) else { return };
    let mut browsers = BROWSERS.lock().unwrap();
    browsers.retain(|other| other.identifier() != id);
    if browsers.is_empty() {
        quit_message_loop();
    }
}

wrap_context_menu_handler! {
    pub struct PotooContextMenuHandler;

    impl ContextMenuHandler {
        fn on_before_context_menu(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            params: Option<&mut ContextMenuParams>,
            model: Option<&mut MenuModel>,
        ) {
            let (Some(model), Some(url)) = (model, main_url(browser.as_deref())) else { return };
            // Potoo's own interface: only Chromium's entries for text fields (cut, copy, paste).
            if url.starts_with("potoo://") {
                return;
            }
            let id = browser.as_ref().map(|browser| browser.identifier());
            let german = state::locale() == "de";
            // The old look has Chromium's own entries for these.
            if let Some(params) = params.filter(|_| state::new_look()) {
                let mut entries = Vec::new();
                if !CefString::from(&params.link_url()).to_string().is_empty() {
                    entries.push((MENU_OPEN_LINK, "Link in neuem Tab öffnen", "Open link in new tab"));
                    entries.push((MENU_OPEN_PRIVATE, "Link in privatem Tab öffnen", "Open link in private tab"));
                    entries.push((MENU_COPY_LINK, "Link kopieren", "Copy link"));
                    entries.push((MENU_SAVE_LINK, "Link herunterladen", "Download link"));
                }
                if params.has_image_contents() != 0 {
                    entries.push((MENU_SAVE_IMAGE, "Bild herunterladen", "Download image"));
                }
                for (place, (id, de, en)) in entries.into_iter().enumerate() {
                    model.insert_item_at(place, id, Some(&if german { de } else { en }.into()));
                }
                let chosen = CefString::from(&params.selection_text()).to_string();
                if !chosen.trim().is_empty() && params.is_editable() == 0 {
                    let mut short: String = chosen.trim().chars().take(24).collect();
                    if short != chosen.trim() {
                        short.push('…');
                    }
                    let label = if german { format!("Nach „{short}“ suchen") } else { format!("Search for “{short}”") };
                    // Menus underline the letter after a single "&".
                    model.add_item(MENU_SEARCH, Some(&label.replace('&', "&&").as_str().into()));
                }
            }
            model.add_separator();
            if let Some(site) = state::site_of(&url) {
                let label = if german {
                    format!("Werbeblocker auf {site}")
                } else {
                    format!("Block ads on {site}")
                };
                model.add_check_item(MENU_TOGGLE, Some(&label.as_str().into()));
                model.set_checked(MENU_TOGGLE, !state::is_off(&url) as _);
            }
            if state::new_look() && url.starts_with("http") {
                model.add_item(MENU_PICK, Some(&if german { "Etwas ausblenden …" } else { "Hide something …" }.into()));
                let hidden = pages::hidden_on(&url);
                if hidden > 0 {
                    let label = if german { format!("Ausgeblendetes zurückholen ({hidden})") } else { format!("Bring back what is hidden ({hidden})") };
                    model.add_item(MENU_SHOW_ALL, Some(&label.as_str().into()));
                }
                if let Some(id) = id.filter(|id| !pages::describe_video(*id).is_empty()) {
                    let open = pages::describe_video(id) == "mini";
                    let label = match (german, open) {
                        (true, false) => "Video im Mini-Fenster",
                        (true, true) => "Mini-Fenster schließen",
                        (false, false) => "Video in mini window",
                        (false, true) => "Close mini window",
                    };
                    model.add_item(MENU_MINI, Some(&label.into()));
                }
            }
            let context = browser.and_then(|browser| browser.host()).and_then(|host| host.request_context());
            if state::new_look()
                && url.starts_with("http")
                && context.is_some_and(|context| permissions::any_remembered(&context, &url))
            {
                let label = if german { "Berechtigungen dieser Seite zurücksetzen" } else { "Reset permissions of this site" };
                model.add_item(MENU_RESET, Some(&label.into()));
            }
            let blocked = state::BLOCKED.load(Ordering::Relaxed);
            let label = if german {
                format!("Filterlisten aktualisieren ({blocked} geblockt)")
            } else {
                format!("Update filter lists ({blocked} blocked)")
            };
            model.add_item(MENU_UPDATE, Some(&label.as_str().into()));
        }

        fn on_context_menu_command(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            params: Option<&mut ContextMenuParams>,
            command_id: ::std::os::raw::c_int,
            _event_flags: EventFlags,
        ) -> ::std::os::raw::c_int {
            match command_id {
                MENU_TOGGLE => {
                    let site = main_url(browser.as_deref()).and_then(|url| state::site_of(&url));
                    if let (Some(browser), Some(site)) = (browser, site) {
                        toggle_site(&site);
                        browser.reload_ignore_cache();
                    }
                    1
                }
                MENU_RESET => {
                    let url = main_url(browser.as_deref());
                    let context = browser.and_then(|browser| browser.host()).and_then(|host| host.request_context());
                    if let (Some(url), Some(context)) = (url, context) {
                        permissions::reset(&context, &url);
                    }
                    1
                }
                MENU_OPEN_LINK | MENU_OPEN_PRIVATE => {
                    if let (Some(params), Some(browser)) = (params, browser) {
                        let url = CefString::from(&params.link_url()).to_string();
                        shell::open_link(browser, &url, command_id == MENU_OPEN_LINK, command_id == MENU_OPEN_PRIVATE);
                    }
                    1
                }
                MENU_COPY_LINK => {
                    if let Some(params) = params {
                        shell::copy(&CefString::from(&params.link_url()).to_string());
                    }
                    1
                }
                MENU_SEARCH => {
                    if let (Some(params), Some(browser)) = (params, browser) {
                        let words = CefString::from(&params.selection_text()).to_string();
                        shell::open_link(browser, &shell::search_url(words.trim()), false, false);
                    }
                    1
                }
                MENU_SAVE_LINK | MENU_SAVE_IMAGE => {
                    if let (Some(params), Some(host)) = (params, browser.and_then(|browser| browser.host())) {
                        let url = if command_id == MENU_SAVE_LINK { params.link_url() } else { params.source_url() };
                        host.start_download(Some(&CefString::from(&url)));
                    }
                    1
                }
                MENU_PICK => {
                    if let Some(browser) = browser {
                        pages::pick(browser);
                    }
                    1
                }
                MENU_SHOW_ALL => {
                    if let Some(site) = main_url(browser.as_deref()).and_then(|url| state::site_of(&url)) {
                        pages::show_all(&site);
                    }
                    1
                }
                MENU_MINI => {
                    if let Some(browser) = browser {
                        pages::toggle_mini(browser);
                    }
                    1
                }
                MENU_UPDATE => {
                    std::thread::spawn(state::update_engine);
                    1
                }
                _ => 0,
            }
        }
    }
}

fn main_url(browser: Option<&Browser>) -> Option<String> {
    Some(CefString::from(&browser?.main_frame()?.url()).to_string())
}

/// Switches shields for a site and tells the running page processes. The page needs a reload.
pub fn toggle_site(site: &str) {
    state::toggle_site(site);
    let browsers = BROWSERS.lock().unwrap().clone();
    for browser in browsers {
        let message = process_message_create(Some(&renderer::OFF_SITES_MESSAGE.into()));
        let (Some(mut message), Some(frame)) = (message, browser.main_frame()) else { continue };
        if let Some(arguments) = message.argument_list() {
            arguments.set_string(0, Some(&state::off_sites().as_str().into()));
        }
        frame.send_process_message(ProcessId::RENDERER, Some(&mut message));
    }
}
