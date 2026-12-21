//! Printing. CEF has no dialog for it on Linux, so the page becomes a PDF that opens in the
//! system's viewer, which can print and save it.

use crate::downloads;
use cef::*;
use std::{fs, path::PathBuf};

fn folder() -> PathBuf {
    let base = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from);
    let home = || PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".cache");
    base.unwrap_or_else(home).join("potoo-browser/print")
}

/// Printed pages may be private, so none outlives the next start.
pub fn clean() {
    let _ = fs::remove_dir_all(folder());
}

pub fn print(browser: &Browser, title: &str) {
    let Some(host) = browser.host() else { return };
    let name: String = title.chars().map(|c| if c.is_alphanumeric() || " -_,".contains(c) { c } else { ' ' }).take(80).collect();
    let name = if name.trim().is_empty() { crate::state::tr("Seite", "Page") } else { name.trim() };
    if let Err(error) = fs::create_dir_all(folder()) {
        eprintln!("potoo: cannot create the folder for printing: {error}");
        return;
    }
    let path = folder().join(format!("{name}.pdf"));
    let settings = PdfPrintSettings {
        print_background: 1,
        // A4 in inches
        paper_width: 8.27,
        paper_height: 11.69,
        prefer_css_page_size: 1,
        ..Default::default()
    };
    host.print_to_pdf(Some(&path.to_string_lossy().as_ref().into()), Some(&settings), Some(&mut OpenPdf::new(())));
}

wrap_pdf_print_callback! {
    struct OpenPdf {
        _unused: (),
    }

    impl PdfPrintCallback {
        fn on_pdf_print_finished(&self, path: Option<&CefString>, ok: ::std::os::raw::c_int) {
            match path {
                Some(path) if ok != 0 => downloads::open_url(&path.to_string()),
                _ => eprintln!("potoo: the page could not be printed"),
            }
        }
    }
}

wrap_task! {
    struct Print {
        browser: Browser,
        waiting: Option<PrintDialogCallback>,
    }

    impl Task {
        fn execute(&self) {
            if let Some(waiting) = &self.waiting {
                waiting.cancel();
                // Chromium needs a moment to end this attempt.
                post_delayed_task(ThreadId::UI, Some(&mut Print::new(self.browser.clone(), None)), 500);
                return;
            }
            crate::shell::print(&self.browser);
        }
    }
}

wrap_print_handler! {
    pub struct PotooPrintHandler;

    impl PrintHandler {
        // Without a size and a resolution, Chromium reports a missing printer.
        fn on_print_settings(
            &self,
            _browser: Option<&mut Browser>,
            settings: Option<&mut PrintSettings>,
            get_defaults: ::std::os::raw::c_int,
        ) {
            if let Some(settings) = settings.filter(|_| get_defaults != 0) {
                let size = Size { width: 2480, height: 3508 };
                let area = Rect { x: 0, y: 0, width: size.width, height: size.height };
                settings.set_dpi(300);
                settings.set_printer_printable_area(Some(&size), Some(&area), 1);
            }
        }

        // Asked for by the page itself, by the menu or by the PDF viewer. Without an answer, the page would hang.
        fn on_print_dialog(
            &self,
            browser: Option<&mut Browser>,
            _has_selection: ::std::os::raw::c_int,
            callback: Option<&mut PrintDialogCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(browser) = browser {
                post_task(ThreadId::UI, Some(&mut Print::new(browser.clone(), callback.cloned())));
            }
            // Saying no right here would show a message about a missing printer.
            1
        }

        fn pdf_paper_size(&self, _browser: Option<&mut Browser>, device_units_per_inch: ::std::os::raw::c_int) -> Size {
            let units = |inches: f64| (inches * f64::from(device_units_per_inch)) as i32;
            Size { width: units(8.27), height: units(11.69) }
        }
    }
}
