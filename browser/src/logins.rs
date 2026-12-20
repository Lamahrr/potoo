//! Offers saved passwords to pages and new ones to the vault. The questions appear in the header, as
//! in permissions.rs. Runs on the UI thread; the list is never locked while CEF is called.

use crate::{shell, vault};
use cef::*;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

/// Messages from and to login.js.
pub const FOUND_MESSAGE: &str = "potoo-login-found";
pub const FILL_MESSAGE: &str = "potoo-login-fill";

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// Asks for the name first, the password follows on the next page.
    User,
    Login,
    New,
}

#[derive(Clone)]
struct Form {
    frame: Frame,
    origin: String,
    kind: Kind,
}

#[derive(Clone)]
struct Candidate {
    origin: String,
    user: String,
    password: String,
    sent: Instant,
    /// Signing in seems to have worked, so the user may be asked.
    worked: bool,
    /// Made up by us: the user does not know it, so it must not get lost.
    invented: bool,
}

#[derive(Default)]
struct Page {
    form: Option<Form>,
    /// The user does not want to be asked here for now.
    quiet: Option<String>,
    /// Only until the next page: the form has been filled, which may have been the wrong account.
    filled: bool,
    candidate: Option<Candidate>,
    /// The name from the first of two steps
    user: Option<(String, String, Instant)>,
    /// Filled in the first of two steps. The second one needs no other question.
    agreed: Option<(String, vault::Login, Instant)>,
}

static PAGES: LazyLock<Mutex<HashMap<i32, Page>>> = LazyLock::new(Default::default);

const STEPS: Duration = Duration::from_secs(180);

fn with<T>(browser: i32, f: impl FnOnce(&mut Page) -> T) -> T {
    f(PAGES.lock().unwrap().entry(browser).or_default())
}

pub fn forget(browser: i32) {
    PAGES.lock().unwrap().remove(&browser);
}

/// Another page begins. What was sent to the last one is still to be judged.
pub fn new_page(browser: i32) {
    with(browser, |page| {
        page.form = None;
        if std::mem::take(&mut page.filled) {
            page.quiet = None;
        }
    });
}

/// A page has a form, or the user has sent one. `private`: save nothing.
pub fn heard(browser: &Browser, frame: &Frame, private: bool, message: &ProcessMessage) -> Option<()> {
    let list = message.argument_list()?;
    let [what, user, password] = [0, 1, 2].map(|at| CefString::from(&list.string(at)).to_string());
    // Not what the page says, but where it really is
    let origin = vault::origin_of(&CefString::from(&frame.url()).to_string())?;
    let main = frame.is_main() != 0;
    let top = vault::origin_of(&CefString::from(&browser.main_frame()?.url()).to_string())?;
    if !main && !vault::same_owner(&origin, &top) {
        return None;
    }
    let id = browser.identifier();
    if what == "sent" {
        if !private {
            sent(id, origin, user, password);
        }
        return Some(());
    }
    let kind = match &*what {
        "user" => Some(Kind::User),
        "login" => Some(Kind::Login),
        "new" => Some(Kind::New),
        _ => None,
    };
    let name = |frame: &Frame| CefString::from(&frame.identifier()).to_string();
    let this = name(frame);
    let fill = with(id, |page| {
        // A frame without a form says nothing about the form of another.
        if kind.is_none() && page.form.as_ref().is_some_and(|form| name(&form.frame) != this) {
            return None;
        }
        if kind.is_none() {
            page.quiet = None;
        }
        page.form = kind.map(|kind| Form { frame: frame.clone(), origin: origin.clone(), kind });
        match (kind, &mut page.candidate) {
            // Asked again: the password was wrong.
            (Some(Kind::Login | Kind::New), Some(candidate)) if !candidate.invented => page.candidate = None,
            (None | Some(Kind::User), Some(candidate)) if candidate.sent.elapsed() < STEPS => candidate.worked = true,
            _ => {}
        }
        let agreed = page.agreed.take_if(|_| kind == Some(Kind::Login))?;
        (agreed.0 == origin && agreed.2.elapsed() < STEPS).then(|| {
            page.quiet = Some(origin.clone());
            page.filled = true;
            agreed.1
        })
    });
    if let Some(login) = fill {
        send(frame, &login.user, &login.password, false);
    }
    shell::question_arrived(id);
    Some(())
}

fn sent(id: i32, origin: String, user: String, password: String) {
    if password.is_empty() {
        with(id, |page| page.user = Some((origin, user, Instant::now())));
        return;
    }
    let user = if user.is_empty() {
        let earlier = with(id, |page| page.user.clone());
        earlier.filter(|(from, _, at)| vault::same_owner(from, &origin) && at.elapsed() < STEPS).map_or(user, |(_, user, _)| user)
    } else {
        user
    };
    let wanted = vault::may_save(&origin) && !matches!(vault::knows(&origin, &user, &password), vault::Known::Yes);
    with(id, |page| {
        let invented = page.candidate.as_ref().is_some_and(|earlier| earlier.invented && earlier.password == password);
        page.candidate = wanted.then(|| Candidate { origin, user, password, sent: Instant::now(), worked: false, invented });
    });
}

fn send(frame: &Frame, user: &str, password: &str, fresh: bool) {
    let Some(mut message) = process_message_create(Some(&FILL_MESSAGE.into())) else { return };
    if let Some(list) = message.argument_list() {
        list.set_string(0, Some(&user.into()));
        list.set_string(1, Some(&password.into()));
        list.set_bool(2, fresh as i32);
    }
    frame.send_process_message(ProcessId::RENDERER, Some(&mut message));
}

// --- For the interface ---

/// What to ask about this page, for `shell.js`.
pub fn describe(browser: i32) -> Option<Value> {
    let (candidate, form, quiet) = {
        let pages = PAGES.lock().unwrap();
        let page = pages.get(&browser)?;
        (page.candidate.clone().filter(|candidate| candidate.worked), page.form.clone(), page.quiet.clone())
    };
    let site = |origin: &str| origin.strip_prefix("https://").unwrap_or(origin).to_owned();
    let question = |kind: &str, origin: &str, users: Vec<&str>| Some(json!({ "login": kind, "id": browser, "site": site(origin), "users": users }));
    if let Some(Candidate { origin, user, password, .. }) = &candidate {
        let kind = match vault::knows(origin, user, password) {
            vault::Known::OtherPassword => "change",
            _ => "save",
        };
        return question(kind, origin, vec![user]);
    }
    let Form { origin, kind, .. } = form.filter(|form| quiet.as_ref() != Some(&form.origin))?;
    if vault::access() == vault::Access::Locked {
        return (kind != Kind::New).then(|| question("locked", &origin, vec![]))?;
    }
    let logins = vault::logins_for(&origin);
    if !logins.is_empty() {
        return question("fill", &origin, logins.iter().map(|login| &*login.user).collect());
    }
    (kind == Kind::New && vault::may_save(&origin)).then(|| question("invent", &origin, vec![]))?
}

/// `chosen`: which of the offered logins.
pub fn answer(browser: i32, answer: &str, chosen: usize) {
    let (candidate, form) = with(browser, |page| (page.candidate.take_if(|candidate| candidate.worked), page.form.clone()));
    if let Some(candidate) = candidate {
        match answer {
            "allow" if vault::access() == vault::Access::Locked => {
                // Ask again once they are unlocked.
                with(browser, |page| page.candidate = Some(candidate));
                shell::open_passwords();
            }
            "allow" => {
                if !vault::save_login(&candidate.origin, &candidate.user, &candidate.password) {
                    with(browser, |page| page.candidate = Some(candidate));
                }
            }
            "deny" => vault::never(&candidate.origin),
            _ => {}
        }
        return;
    }
    let Some(form) = form else { return };
    if answer == "allow" && vault::access() == vault::Access::Locked {
        return shell::open_passwords();
    }
    with(browser, |page| {
        page.quiet = Some(form.origin.clone());
        page.filled = answer == "allow";
    });
    // The page may have moved on since the question appeared.
    let here = vault::origin_of(&CefString::from(&form.frame.url()).to_string());
    if answer != "allow" || form.frame.is_valid() == 0 || here.as_ref() != Some(&form.origin) {
        return;
    }
    if let Some(login) = vault::logins_for(&form.origin).into_iter().nth(chosen) {
        vault::used(&login);
        send(&form.frame, &login.user, &login.password, false);
        if form.kind == Kind::User {
            with(browser, |page| page.agreed = Some((form.origin, login, Instant::now())));
        }
    } else if form.kind == Kind::New {
        let password = vault::invent();
        send(&form.frame, "", &password, true);
        let candidate = Candidate { origin: form.origin, user: String::new(), password, sent: Instant::now(), worked: false, invented: true };
        with(browser, |page| page.candidate = Some(candidate));
    }
}

/// Ctrl+Shift+L: asks again after the user has waved the question away.
pub fn ask_again(browser: i32) {
    with(browser, |page| page.quiet = None);
}
