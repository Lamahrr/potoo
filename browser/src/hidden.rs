//! An invisible window of Chromium's own kind. Extensions can open tabs only into such a window:
//! without one, `chrome.tabs.create` answers "No current window". What they open there becomes a
//! Potoo tab through `shell::ForeignClient`. Only made while an extension is installed.

use crate::{app, extensions};
use cef::*;
use std::sync::Mutex;

#[derive(Default)]
struct Hidden {
    window: Option<Window>,
    browser: Option<Browser>,
}

/// `Some` from the moment it is asked for.
static HIDDEN: Mutex<Option<Hidden>> = Mutex::new(None);

/// Makes the window if an extension is installed and it is not there yet. Cheap enough to call often.
pub fn ensure() {
    if HIDDEN.lock().unwrap().is_some() {
        return;
    }
    let loaded = std::env::args().any(|arg| arg.starts_with("--load-extension"));
    if !loaded && extensions::find("").is_empty() {
        return;
    }
    *HIDDEN.lock().unwrap() = Some(Hidden::default());
    window_create_top_level(Some(&mut HiddenWindowDelegate::new(())));
}

/// The native window that tabs of the hidden window share, to tell them apart.
pub fn handle() -> Option<u64> {
    let browser = HIDDEN.lock().unwrap().as_ref()?.browser.clone()?;
    Some(browser.host()?.window_handle() as u64)
}

/// With Potoo's own window: the program ends once every browser is closed.
pub fn close() {
    let Some(hidden) = HIDDEN.lock().unwrap().take() else { return };
    if let Some(host) = hidden.browser.and_then(|browser| browser.host()) {
        host.close_browser(1);
    }
    if let Some(window) = hidden.window {
        window.close();
    }
}

wrap_window_delegate! {
    struct HiddenWindowDelegate {
        // The macro only accepts view callbacks for types that have a field.
        _unused: (),
    }

    impl ViewDelegate {}

    impl PanelDelegate {}

    impl WindowDelegate {
        fn on_window_created(&self, window: Option<&mut Window>) {
            let Some(window) = window.cloned() else { return };
            let mut client = HiddenClient::new();
            let mut delegate = HiddenViewDelegate::new(());
            let view = browser_view_create(
                Some(&mut client),
                Some(&"about:blank".into()),
                Some(&BrowserSettings::default()),
                None,
                None,
                Some(&mut delegate),
            );
            if let Some(view) = view {
                window.add_child_view(Some(&mut View::from(&view)));
            }
            if let Some(hidden) = HIDDEN.lock().unwrap().as_mut() {
                hidden.window = Some(window);
            }
            // Never shown.
        }

        fn window_runtime_style(&self) -> RuntimeStyle {
            RuntimeStyle::CHROME
        }

        fn can_close(&self, _window: Option<&mut Window>) -> i32 {
            1
        }
    }
}

wrap_browser_view_delegate! {
    struct HiddenViewDelegate {
        // The macro only accepts view callbacks for types that have a field.
        _unused: (),
    }

    impl ViewDelegate {}

    impl BrowserViewDelegate {
        fn browser_runtime_style(&self) -> RuntimeStyle {
            RuntimeStyle::CHROME
        }
    }
}

wrap_client! {
    struct HiddenClient;

    impl Client {
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(HiddenLifeSpanHandler::new())
        }
    }
}

wrap_life_span_handler! {
    struct HiddenLifeSpanHandler;

    impl LifeSpanHandler {
        fn on_after_created(&self, browser: Option<&mut Browser>) {
            let Some(browser) = browser.cloned() else { return };
            app::browser_opened(Some(&mut browser.clone()));
            if let Some(hidden) = HIDDEN.lock().unwrap().as_mut() {
                hidden.browser = Some(browser);
            }
        }

        fn on_before_close(&self, browser: Option<&mut Browser>) {
            app::browser_closed(browser);
        }
    }
}
