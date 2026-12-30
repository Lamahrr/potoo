//! Tells whether a newer Chromium is ready for Potoo, and starts tools/update.sh to build it.

use crate::{flatpak, state};
use std::{fs, path::PathBuf, process::Command, sync::Mutex, time::Duration};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);
static LATEST: Mutex<Option<String>> = Mutex::new(None);

unsafe extern "C" {
    fn cef_version_info(entry: std::ffi::c_int) -> std::ffi::c_int;
}

/// The Chromium that runs. The constants of the crate may name an older one of the same branch: for a
/// security update only libcef.so is new.
pub fn chromium() -> String {
    // Safety: only returns numbers, 4 to 7 are those of Chromium (cef_version_info.h)
    [4, 5, 6, 7].map(|entry| unsafe { cef_version_info(entry) }.to_string()).join(".")
}

/// In a Flatpak, updates come from there (flatpak.rs).
pub fn in_flatpak() -> bool {
    state::in_flatpak()
}

fn project() -> Option<PathBuf> {
    // dist/potoo-browser belongs to the project next to it.
    Some(std::env::current_exe().ok()?.parent()?.parent()?.to_owned())
}

/// Whether a built and tested update waits for the next start.
pub fn ready() -> bool {
    if in_flatpak() {
        return flatpak::update() == flatpak::Update::Ready;
    }
    project().is_some_and(|project| project.join("dist-next/.fertig").exists())
}

/// Starts Potoo again once this one has ended, taking the update. False if that is not possible.
pub fn restart() -> bool {
    if in_flatpak() {
        return flatpak::restart();
    }
    let Some(script) = project().map(|project| project.join("tools/start.sh")).filter(|script| script.is_file()) else { return false };
    // The same switches as now, but no addresses.
    let switches = std::env::args().skip(1).filter(|arg| arg.starts_with("--"));
    Command::new(script).arg("--nach-ende").args(switches).spawn().is_ok()
}

/// Whether the last check found something newer.
pub fn available() -> bool {
    if in_flatpak() {
        return flatpak::update() == flatpak::Update::ByHand;
    }
    LATEST.lock().unwrap().as_ref().is_some_and(|latest| !latest.trim().is_empty())
}

/// Asks at most once a day, unless `now`. Takes a while; returns whether the answer is known.
pub fn check(now: bool) -> bool {
    if in_flatpak() {
        return true;
    }
    let file = state::data_dir().join("update-check");
    let fresh = fs::metadata(&file)
        .and_then(|meta| meta.modified())
        .is_ok_and(|time| time.elapsed().is_ok_and(|age| age < DAY));
    if fresh && !now && let Ok(latest) = fs::read_to_string(&file) {
        *LATEST.lock().unwrap() = Some(latest);
        return true;
    }
    // The same choice tools/update.sh makes. Prints nothing if there is nothing to build.
    let Some(script) = project().map(|project| project.join("tools/sicherheit.py")).filter(|script| script.is_file()) else { return false };
    let Ok(answer) = Command::new("python3").arg("-I").arg(script).arg("--ziel").output() else { return false };
    if !answer.status.success() {
        return false;
    }
    let latest = String::from_utf8_lossy(&answer.stdout).into_owned();
    if let Err(error) = fs::write(&file, &latest) {
        eprintln!("potoo: cannot save {}: {error}", file.display());
    }
    *LATEST.lock().unwrap() = Some(latest);
    true
}

/// Runs the update in a terminal. It builds Chromium, for hours; Potoo keeps running meanwhile and
/// tools/start.sh takes the new version at the next start.
pub fn start(standby: bool) -> bool {
    let script = project().map(|project| project.join("tools/update.sh"));
    let Some(script) = script.filter(|script: &PathBuf| script.is_file()) else { return false };
    let mut command = Command::new("konsole");
    command.arg("--hold").arg("-e").arg(script);
    if standby {
        command.arg("standby");
    }
    command.spawn().is_ok()
}
