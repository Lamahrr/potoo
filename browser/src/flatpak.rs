//! Updates inside a Flatpak. The Flatpak portal of the system looks for a new version every half hour and
//! installs it when asked, signature checked, while Potoo keeps running. The next start takes it.
//! The first time the system asks the user whether Potoo may do that, and remembers the answer.

use crate::{shell, state};
use std::{
    collections::HashMap,
    path::Path,
    sync::atomic::{AtomicU8, Ordering},
    time::Duration,
};
use zbus::{
    MatchRule,
    blocking::{Connection, MessageIterator},
    message::Type,
    zvariant::{Fd, OwnedObjectPath, OwnedValue, Value},
};

const PORTAL: &str = "org.freedesktop.portal.Flatpak";
const PATH: &str = "/org/freedesktop/portal/Flatpak";
const MONITOR: &str = "org.freedesktop.portal.Flatpak.UpdateMonitor";
/// Spawn: use the version that is installed now, not the one that runs
const LATEST_VERSION: u32 = 2;

type Info = HashMap<String, OwnedValue>;

#[derive(Clone, Copy, PartialEq)]
#[repr(u8)]
pub enum Update {
    /// Nothing newer that we know of
    None,
    /// Installed, waits for the next start
    Ready,
    /// There is one, but Potoo may not install it: the user said no, or it wants new permissions
    ByHand,
}

static STATE: AtomicU8 = AtomicU8::new(Update::None as u8);

pub fn update() -> Update {
    match STATE.load(Ordering::Relaxed) {
        1 => Update::Ready,
        2 => Update::ByHand,
        _ => Update::None,
    }
}

fn set(update: Update) {
    STATE.store(update as u8, Ordering::Relaxed);
    shell::update_changed();
}

/// Follows the updates until Potoo ends. For a thread of its own.
pub fn watch() {
    if let Err(error) = follow() {
        eprintln!("potoo: no updates through Flatpak: {error}");
    }
}

fn follow() -> zbus::Result<()> {
    let bus = Connection::session()?;
    let rule = MatchRule::builder().msg_type(Type::Signal).sender(PORTAL)?.interface(MONITOR)?.build();
    let signals = MessageIterator::for_match_rule(rule, &bus, Some(64))?;
    let nothing = HashMap::<&str, Value>::new();
    let monitor: OwnedObjectPath = bus.call_method(Some(PORTAL), PATH, Some(PORTAL), "CreateUpdateMonitor", &(nothing,))?.body().deserialize()?;
    for signal in signals {
        let signal = signal?;
        let header = signal.header();
        if header.path().is_none_or(|path| path.as_str() != monitor.as_str()) {
            continue;
        }
        let info: Info = signal.body().deserialize()?;
        match header.member().map(|name| name.as_str()) {
            Some("UpdateAvailable") => {
                let commit = |name: &str| text(&info, name);
                // Another program, or the last run of Potoo, may have installed it already.
                if commit("local-commit") == commit("remote-commit") { set(Update::Ready) } else { install(&bus, &monitor) }
            }
            Some("Progress") => match info.get("status").and_then(|status| u32::try_from(status).ok()) {
                Some(2) => set(Update::Ready),
                Some(3) => {
                    let error = text(&info, "error").unwrap_or_default();
                    eprintln!("potoo: update failed: {error} {}", text(&info, "error_message").unwrap_or_default());
                    if error.ends_with("NotSupported") || error.ends_with("AccessDenied") || error.ends_with("NotAllowed") {
                        set(Update::ByHand);
                    } else {
                        // Most likely the network. The portal does not tell about the same update twice.
                        let (bus, monitor) = (bus.clone(), monitor.clone());
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_secs(60 * 60));
                            install(&bus, &monitor);
                        });
                    }
                }
                _ => {}
            },
            _ => {}
        }
    }
    Ok(())
}

fn text(info: &Info, name: &str) -> Option<String> {
    info.get(name).and_then(|value| <&str>::try_from(value).ok()).map(str::to_owned)
}

/// Only starts it, the rest comes as "Progress".
fn install(bus: &Connection, monitor: &OwnedObjectPath) {
    let nothing = HashMap::<&str, Value>::new();
    if let Err(error) = bus.call_method(Some(PORTAL), monitor.as_str(), Some(MONITOR), "Update", &("", nothing)) {
        eprintln!("potoo: update not started: {error}");
        set(Update::ByHand);
    }
}

/// Starts the installed version once this one has ended.
pub fn restart() -> bool {
    // Chromium removes the lock when it ends. The processes of this sandbox cannot be seen from the next one.
    let lock = state::data_dir().join("profile/SingletonLock");
    let wait = r#"lock=$1; shift; for _ in $(seq 100); do [ -L "$lock" ] || break; sleep .1; done; exec /app/bin/potoo "$@""#;
    // The same switches as now, but no addresses
    let switches = std::env::args().skip(1).filter(|arg| arg.starts_with("--"));
    let words = ["sh", "-c", wait, "sh"].map(str::to_owned).into_iter().chain([lock.to_string_lossy().into_owned()]).chain(switches);
    let bytes = |word: &str| word.bytes().chain([0]).collect::<Vec<u8>>();
    let words: Vec<_> = words.map(|word| bytes(&word)).collect();
    let folder = bytes(&std::env::var("HOME").ok().filter(|home| Path::new(home).is_dir()).unwrap_or("/".to_owned()));
    let (files, variables, options) = (HashMap::<u32, Fd>::new(), HashMap::<&str, &str>::new(), HashMap::<&str, Value>::new());
    let started = Connection::session().and_then(|bus| bus.call_method(Some(PORTAL), PATH, Some(PORTAL), "Spawn", &(folder, words, files, variables, LATEST_VERSION, options)));
    if let Err(error) = &started {
        eprintln!("potoo: cannot start again: {error}");
    }
    started.is_ok()
}
