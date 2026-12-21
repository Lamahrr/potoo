//! Tells whether a newer Chromium is ready for Potoo, and starts tools/update.sh to build it.

use crate::state;
use std::{fs, path::PathBuf, process::Command, sync::Mutex, time::Duration};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);
static LATEST: Mutex<Option<String>> = Mutex::new(None);

/// Version of the `cef` crate this program was built with, such as "158.1.1+158.0.7".
fn installed() -> &'static str {
    let lock = include_str!("../../Cargo.lock");
    let package = lock.split("[[package]]").find(|package| package.contains("\nname = \"cef\"\n"));
    package.and_then(|package| package.split("version = \"").nth(1)?.split('"').next()).unwrap_or_default()
}

fn numbers(version: &str) -> Vec<u64> {
    version.split(['.', '+']).map(|part| part.parse().unwrap_or(0)).collect()
}

/// In a Flatpak, updates come from there, together with the other programs.
pub fn in_flatpak() -> bool {
    std::path::Path::new("/.flatpak-info").exists()
}

fn project() -> Option<PathBuf> {
    // dist/potoo-browser belongs to the project next to it.
    Some(std::env::current_exe().ok()?.parent()?.parent()?.to_owned())
}

/// Whether a built and tested update waits for the next start.
pub fn ready() -> bool {
    project().is_some_and(|project| project.join("dist-next/.fertig").exists())
}

/// Starts Potoo again once this one has ended, taking the update. False if that is not possible.
pub fn restart() -> bool {
    let Some(script) = project().map(|project| project.join("tools/start.sh")).filter(|script| script.is_file()) else { return false };
    // The same switches as now, such as --neu, but no addresses.
    let switches = std::env::args().skip(1).filter(|arg| arg.starts_with("--"));
    Command::new(script).arg("--nach-ende").args(switches).spawn().is_ok()
}

/// Whether the last check found something newer.
pub fn available() -> bool {
    if in_flatpak() {
        return false;
    }
    LATEST.lock().unwrap().as_ref().is_some_and(|latest| numbers(latest) > numbers(installed()))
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
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .user_agent("generic-client")
        .build()
        .into();
    let answer = agent.get("https://crates.io/api/v1/crates/cef").call();
    let answer = answer.and_then(|mut answer| answer.body_mut().read_to_string()).unwrap_or_default();
    let answer: serde_json::Value = serde_json::from_str(&answer).unwrap_or_default();
    let Some(latest) = answer["crate"]["max_stable_version"].as_str() else { return false };
    if let Err(error) = fs::write(&file, latest) {
        eprintln!("potoo: cannot save {}: {error}", file.display());
    }
    *LATEST.lock().unwrap() = Some(latest.to_owned());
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(numbers("158.10.0+158.0.9") > numbers("158.2.0+158.0.7"));
        assert!(numbers("159.0.0+159.0.1") > numbers(installed()));
        assert!(numbers(installed())[0] >= 158);
    }
}
