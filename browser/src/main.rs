//! Potoo: a Chromium browser with a built-in Rust ad blocker.

mod app;
mod bookmarks;
mod downloads;
mod extensions;
mod flatpak;
mod history;
mod keyring;
mod logins;
mod network;
mod pages;
mod permissions;
mod printing;
mod renderer;
mod search;
mod settings;
mod shell;
mod state;
mod updates;
mod vault;

use cef::*;

/// Chromium keeps its own memory allocator off in CEF on Linux, so everything goes through glibc's,
/// which gives each busy thread its own 64 MB area and keeps what was freed. Two areas and handing
/// back large blocks right away: about a tenth less memory with ten tabs.
/// Page processes are forked from ours and inherit it.
///
/// The graphics process gets no blocks of their own from the system: glibc makes those larger with
/// `mremap`, and Chromium's sandbox ends the process for it. Games crashed that way, with a driver
/// that seemed to be at fault.
fn tame_malloc(graphics: bool) {
    unsafe extern "C" {
        fn mallopt(param: std::ffi::c_int, value: std::ffi::c_int) -> std::ffi::c_int;
    }
    const M_TRIM_THRESHOLD: std::ffi::c_int = -1;
    const M_MMAP_THRESHOLD: std::ffi::c_int = -3;
    const M_MMAP_MAX: std::ffi::c_int = -4;
    const M_ARENA_MAX: std::ffi::c_int = -8;
    // SAFETY: plain settings of the C library, set before any other thread exists.
    unsafe {
        mallopt(M_ARENA_MAX, 2);
        if graphics {
            mallopt(M_MMAP_MAX, 0);
        } else {
            mallopt(M_MMAP_THRESHOLD, 128 * 1024);
        }
        mallopt(M_TRIM_THRESHOLD, 128 * 1024);
    }
}

fn main() {
    // POTOO_GLIBC_MALLOC=1 keeps glibc's defaults, to compare (tools/messen)
    if std::env::var_os("POTOO_GLIBC_MALLOC").is_none() {
        // Forked from the zygote without a sandbox, or started anew.
        let graphics = std::env::args().any(|arg| arg == "--type=gpu-process" || arg == "--no-zygote-sandbox");
        tame_malloc(graphics);
    }
    // SAFETY: nothing else runs yet that could read the environment. Chromium names its windows after this.
    unsafe { std::env::set_var("CHROME_DESKTOP", format!("{}.desktop", state::APP_ID)) };
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    let args = cef::args::Args::new();
    let command_line = args.as_cmd_line().expect("valid command line");
    let process_type = state::switch(&command_line, "type");

    // Page processes are forked from the zygote and cannot read files once they
    // are sandboxed. Loading the rules here shares one copy between all of them.
    if process_type == "zygote" {
        state::load_engine();
        pages::load();
        search::load();
    }
    // In the Flatpak, page processes are not forked from the zygote but started anew, in a sandbox that
    // shows them only the folder named here.
    let pages_dir = state::switch(&command_line, state::PAGES_DIR_SWITCH);
    if process_type == "renderer" && !pages_dir.is_empty() {
        state::use_pages_dir(&pages_dir);
        pages::load();
        search::load();
    }

    let mut app = app::PotooApp::new();
    let code = execute_process(Some(args.as_main_args()), Some(&mut app), std::ptr::null_mut());
    if code >= 0 {
        std::process::exit(code);
    }

    state::adopt_old_data();
    let profile = state::data_dir().join("profile");
    std::fs::create_dir_all(&profile).expect("cannot create the profile folder");
    // Chromium compares resolved paths, and /home is a symlink on some systems.
    let profile = profile.canonicalize().expect("the profile folder exists");
    // Left over from the old interface's toolbar button.
    let _ = std::fs::remove_file(profile.join("NativeMessagingHosts/potoo.json"));
    printing::clean();
    // Potoo restores its tabs itself. Chromium would open its own copies of them in our window.
    let _ = std::fs::remove_dir_all(state::data_dir().join("profile/Default/Sessions"));
    history::finish_clearing();
    if !state::load_engine() {
        eprintln!("potoo: first start, downloading filter lists ...");
        state::update_engine();
    }
    state::share_with_pages();

    let profile = profile.to_string_lossy();
    let settings = Settings {
        root_cache_path: CefString::from(&*profile),
        cache_path: CefString::from(&*format!("{profile}/Default")),
        locale: CefString::from(state::locale()),
        persist_session_cookies: 1,
        log_severity: LogSeverity::ERROR,
        ..Default::default()
    };
    let started = initialize(
        Some(args.as_main_args()),
        Some(&settings),
        Some(&mut app),
        std::ptr::null_mut(),
    );
    if started != 1 {
        // Also happens when a running instance took over this launch. All is well then, and any other
        // code has the desktop note down a failed program.
        const TAKEN_OVER: i32 = 24; // CEF_RESULT_CODE_NORMAL_EXIT_PROCESS_NOTIFIED
        std::process::exit(match get_exit_code() {
            TAKEN_OVER => 0,
            code => code,
        });
    }
    run_message_loop();
    shutdown();
    history::finish_clearing();
}
