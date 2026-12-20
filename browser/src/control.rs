//! Lets the start page and the toolbar button (`ui/`) talk to the blocker.
//!
//! They use Chromium's native messaging: Chromium starts this program as a helper, and only for
//! our own extension. The helper passes one message on to the running browser through a socket.

use crate::{app, state};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, BufRead, BufReader, Read, Write},
    os::unix::{
        fs::PermissionsExt,
        net::{UnixListener, UnixStream},
    },
    path::{Path, PathBuf},
    sync::atomic::Ordering,
};

const HOST_NAME: &str = "potoo";

fn socket_path() -> PathBuf {
    state::data_dir().join("control.sock")
}

fn origin() -> String {
    format!("chrome-extension://{}/", app::UI_EXTENSION)
}

/// Tells Chromium where the helper is. Call before Chromium starts.
pub fn register(profile: &Path) -> io::Result<()> {
    let dir = profile.join("NativeMessagingHosts");
    fs::create_dir_all(&dir)?;
    let manifest = json!({
        "name": HOST_NAME,
        "description": "Potoo",
        "path": std::env::current_exe()?,
        "type": "stdio",
        "allowed_origins": [origin()],
    });
    fs::write(dir.join(format!("{HOST_NAME}.json")), manifest.to_string())
}

// --- Helper process ---

/// Whether Chromium started this process as the helper.
pub fn is_helper() -> bool {
    std::env::args().nth(1).is_some_and(|arg| arg == origin())
}

/// Passes one message from the extension to the browser and the answer back.
pub fn run_helper() -> io::Result<()> {
    let mut length = [0; 4];
    io::stdin().read_exact(&mut length)?;
    let mut message = Vec::new();
    io::stdin().take(u32::from_ne_bytes(length).into()).read_to_end(&mut message)?;

    let mut socket = UnixStream::connect(socket_path())?;
    message.push(b'\n');
    socket.write_all(&message)?;
    let mut answer = String::new();
    BufReader::new(socket).read_line(&mut answer)?;

    let mut stdout = io::stdout().lock();
    stdout.write_all(&(answer.len() as u32).to_ne_bytes())?;
    stdout.write_all(answer.as_bytes())?;
    stdout.flush()
}

// --- Browser process ---

pub fn listen() -> io::Result<()> {
    let path = socket_path();
    // Left over from the last run. Only one browser per profile gets here.
    let _ = fs::remove_file(&path);
    let listener = UnixListener::bind(&path)?;
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    std::thread::spawn(move || {
        for socket in listener.incoming().flatten() {
            std::thread::spawn(move || serve(socket));
        }
    });
    Ok(())
}

fn serve(mut socket: UnixStream) -> io::Result<()> {
    let mut line = String::new();
    BufReader::new(&socket).read_line(&mut line)?;
    let message: Value = serde_json::from_str(&line)?;
    writeln!(socket, "{}", answer(&message))
}

fn answer(message: &Value) -> Value {
    let url = message["url"].as_str().unwrap_or_default();
    let site = state::site_of(url);
    match (message["action"].as_str(), &site) {
        (Some("toggle"), Some(site)) => app::toggle_site(site),
        (Some("update"), _) => return json!({ "ok": state::update_engine() }),
        _ => {}
    }
    json!({
        "off": state::is_off(url),
        "blocked": site.as_deref().map_or(0, state::blocked_on),
        "total": state::BLOCKED.load(Ordering::Relaxed),
        "site": site,
    })
}
