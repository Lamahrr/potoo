//! Downloads of the new interface: saved to the download folder, shown in the sidebar.
//! Runs on the UI thread. As in shell.rs, the list is never locked while CEF is called.

use crate::{settings, shell};
use cef::*;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

#[derive(Clone, Copy, PartialEq)]
enum State {
    Running,
    Paused,
    Done,
    Failed,
}

struct Download {
    id: u32,
    /// The page it came from. Closing that page would end the progress reports.
    browser: i32,
    path: PathBuf,
    received: i64,
    /// 0 if the server does not say.
    total: i64,
    speed: i64,
    state: State,
    control: Option<DownloadItemCallback>,
    /// An extension from the web store: Chromium installs and removes the file itself.
    extension: bool,
}

impl Download {
    fn active(&self) -> bool {
        matches!(self.state, State::Running | State::Paused)
    }
}

static LIST: Mutex<Vec<Download>> = Mutex::new(Vec::new());

/// Number of unfinished downloads, of one page or of all.
pub fn active(browser: Option<i32>) -> usize {
    let list = LIST.lock().unwrap();
    list.iter().filter(|item| item.active() && browser.is_none_or(|id| item.browser == id)).count()
}

/// The list for `shell.js`, oldest first.
pub fn describe() -> Value {
    let list = LIST.lock().unwrap();
    list.iter()
        .filter(|item| !item.extension)
        .map(|item| {
            json!({
                "id": item.id,
                "name": item.path.file_name().unwrap_or_default().to_string_lossy(),
                "received": item.received,
                "total": item.total,
                "speed": item.speed,
                "state": match item.state {
                    State::Running => "running",
                    State::Paused => "paused",
                    State::Done => "done",
                    State::Failed => "failed",
                },
            })
        })
        .collect()
}

/// Handles the buttons in the sidebar.
pub fn act(action: &str, id: u32) {
    let found = LIST.lock().unwrap().iter().find(|item| item.id == id).map(|item| (item.path.clone(), item.control.clone()));
    match (action, found) {
        ("folder", None) => open(&folder()),
        ("folder", Some((path, _))) => show_in_folder(path),
        ("open", Some((path, _))) => open(&path),
        ("pause", Some((_, Some(control)))) => control.pause(),
        ("resume", Some((_, Some(control)))) => control.resume(),
        ("cancel", Some((_, Some(control)))) => control.cancel(),
        ("forget", Some(_)) => LIST.lock().unwrap().retain(|item| item.id != id || item.active()),
        _ => {}
    }
}

fn open(path: &Path) {
    let mut command = Command::new("xdg-open");
    command.arg(path);
    std::thread::spawn(move || command.status());
}

/// Opens an address in the program that the system has for it.
pub fn open_url(url: &str) {
    open(Path::new(url));
}

fn show_in_folder(path: PathBuf) {
    std::thread::spawn(move || {
        let shown = Command::new("dbus-send")
            .args(["--session", "--print-reply", "--dest=org.freedesktop.FileManager1"])
            .args(["/org/freedesktop/FileManager1", "org.freedesktop.FileManager1.ShowItems"])
            .arg(format!("array:string:{}", file_url(&path)))
            .arg("string:")
            .stdout(std::process::Stdio::null())
            .status();
        if !shown.is_ok_and(|status| status.success()) && let Some(parent) = path.parent() {
            open(parent);
        }
    });
}

fn file_url(path: &Path) -> String {
    let mut url = String::from("file://");
    for byte in path.as_os_str().as_encoded_bytes() {
        match byte {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'/' | b'-' | b'.' | b'_' | b'~' => url.push(*byte as char),
            _ => url.push_str(&format!("%{byte:02X}")),
        }
    }
    url
}

/// The user's download folder.
pub fn folder() -> PathBuf {
    let output = Command::new("xdg-user-dir").arg("DOWNLOAD").output();
    let path = output.map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned()).unwrap_or_default();
    let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
    // Without a download folder, xdg-user-dir answers with the home folder.
    if path.is_empty() || Path::new(&path) == home { home.join("Downloads") } else { path.into() }
}

/// `name` in `folder`, numbered if that is taken.
fn free_path(folder: &Path, name: &str, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let name = Path::new(name).file_name().and_then(|name| name.to_str()).unwrap_or("Download");
    let dot = name.rfind(".tar.").or(name.rfind('.')).filter(|&dot| dot > 0).unwrap_or(name.len());
    let (stem, extension) = name.split_at(dot);
    let names = (1..).map(|number| format!("{stem} ({number}){extension}"));
    std::iter::once(name.to_owned()).chain(names).map(|name| folder.join(name)).find(|path| !taken(path)).unwrap()
}

wrap_download_handler! {
    pub struct PotooDownloadHandler;

    impl DownloadHandler {
        fn can_download(
            &self,
            _browser: Option<&mut Browser>,
            _url: Option<&CefString>,
            _request_method: Option<&CefString>,
        ) -> ::std::os::raw::c_int {
            1
        }

        fn on_before_download(
            &self,
            browser: Option<&mut Browser>,
            download_item: Option<&mut DownloadItem>,
            suggested_name: Option<&CefString>,
            callback: Option<&mut BeforeDownloadCallback>,
        ) -> ::std::os::raw::c_int {
            let (Some(browser), Some(item), Some(callback)) = (browser, download_item, callback) else { return 0 };
            let folder = folder();
            if let Err(error) = std::fs::create_dir_all(&folder) {
                eprintln!("potoo: cannot create {}: {error}", folder.display());
            }
            let name = suggested_name.map(CefString::to_string).unwrap_or_default();
            let path = {
                let mut list = LIST.lock().unwrap();
                let path = free_path(&folder, &name, |path| {
                    path.exists() || list.iter().any(|item| item.active() && item.path == path)
                });
                list.push(Download {
                    id: item.id(),
                    browser: browser.identifier(),
                    path: path.clone(),
                    received: 0,
                    total: item.total_bytes().max(0),
                    speed: 0,
                    state: State::Running,
                    control: None,
                    extension: is_extension(&CefString::from(&item.url()).to_string(), &name),
                });
                path
            };
            callback.cont(Some(&path.to_string_lossy().as_ref().into()), settings::on("askFolder") as _);
            shell::download_started(browser);
            1
        }

        fn on_download_updated(
            &self,
            browser: Option<&mut Browser>,
            download_item: Option<&mut DownloadItem>,
            callback: Option<&mut DownloadItemCallback>,
        ) {
            let (Some(browser), Some(item)) = (browser, download_item) else { return };
            let id = item.id();
            let canceled = item.is_canceled() != 0;
            let state = if item.is_complete() != 0 {
                State::Done
            } else if item.is_interrupted() != 0 {
                State::Failed
            } else if item.is_paused() != 0 {
                State::Paused
            } else {
                State::Running
            };
            let (received, total, speed) = (item.received_bytes(), item.total_bytes().max(0), item.current_speed());
            let ended = {
                let mut list = LIST.lock().unwrap();
                // Reports also come before the download has a place in the list.
                let Some(entry) = list.iter_mut().find(|entry| entry.id == id) else { return };
                (entry.received, entry.total, entry.speed, entry.state) = (received, total, speed, state);
                // The user may have chosen another place.
                let path = CefString::from(&item.full_path()).to_string();
                if !path.is_empty() {
                    entry.path = path.into();
                }
                entry.control = callback.cloned().filter(|_| entry.active());
                let ended = canceled || !entry.active();
                if canceled || (ended && entry.extension) {
                    list.retain(|entry| entry.id != id);
                }
                ended
            };
            if ended {
                shell::download_ended(browser.identifier());
            }
            shell::render();
        }
    }
}

/// The file the web store sends when the user adds an extension.
fn is_extension(url: &str, name: &str) -> bool {
    let host = url.split("://").nth(1).and_then(|rest| rest.split(['/', '?']).next()).unwrap_or_default();
    name.to_ascii_lowercase().ends_with(".crx") && (host.ends_with(".googleusercontent.com") || host.ends_with(".google.com"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_store_files() {
        assert!(is_extension("https://clients2.googleusercontent.com/crx/blobs/abc/EIMADPBC_4_9_135_0.crx", "EIMADPBC_4_9_135_0.crx"));
        assert!(!is_extension("https://example.com/tool.crx", "tool.crx"));
        assert!(!is_extension("https://clients2.googleusercontent.com/file.zip", "file.zip"));
    }

    #[test]
    fn numbers_taken_names() {
        let folder = Path::new("/d");
        let name = |name, taken: &[&str]| {
            let path = free_path(folder, name, |path| taken.iter().any(|taken| folder.join(taken) == path));
            path.file_name().unwrap().to_str().unwrap().to_owned()
        };
        assert_eq!(name("a.pdf", &[]), "a.pdf");
        assert_eq!(name("a.pdf", &["a.pdf", "a (1).pdf"]), "a (2).pdf");
        assert_eq!(name("a.tar.gz", &["a.tar.gz"]), "a (1).tar.gz");
        assert_eq!(name(".profile", &[".profile"]), ".profile (1)");
        assert_eq!(name("../../etc/passwd", &[]), "passwd");
        assert_eq!(name("..", &[]), "Download");
    }

    #[test]
    fn escapes_file_urls() {
        assert_eq!(file_url(Path::new("/d/ä, b.txt")), "file:///d/%C3%A4%2C%20b.txt");
    }
}
