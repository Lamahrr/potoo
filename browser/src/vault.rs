//! The saved passwords: an encrypted file, with or without a master password. Knows nothing of pages.

use crate::{bookmarks, keyring, state};
use aes::{
    Aes128,
    cipher::{Array, BlockCipherDecrypt},
};
use chacha20poly1305::{ChaCha20Poly1305, KeyInit, aead::Aead};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write as _,
    os::unix::fs::OpenOptionsExt as _,
    path::Path,
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

const FILE: &str = "passwords.json";
/// Holds the key as long as there is no master password.
const KEY_FILE: &str = "passwords.key";

#[derive(Clone, PartialEq)]
pub struct Login {
    /// "https://a.example"
    pub origin: String,
    pub user: String,
    pub password: String,
    /// Seconds since 1970 of the last use
    pub used: u64,
}

struct Open {
    logins: Vec<Login>,
    /// Hosts whose passwords must not be saved
    never: Vec<String>,
    key: [u8; 32],
    /// Goes with the master password.
    salt: Option<[u8; 16]>,
}

enum State {
    Open(Open),
    Locked,
    /// The file is there, but cannot be read. Nothing may be written over it.
    Broken,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| Mutex::new(load()));

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).expect("the system has random numbers");
    bytes
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.is_ascii() || text.len() % 2 != 0 {
        return None;
    }
    (0..text.len()).step_by(2).map(|at| u8::from_str_radix(&text[at..at + 2], 16).ok()).collect()
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_secs())
}

/// Replaces a file in one step. Nobody else on this computer may read it.
fn write(path: &Path, data: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("new");
    let _ = fs::remove_file(&tmp);
    let mut file = fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&tmp)?;
    file.write_all(data.as_bytes())?;
    file.sync_all()?;
    fs::rename(tmp, path)
}

// --- The file ---

fn seal(open: &Open) -> String {
    let logins: Vec<Value> = open.logins.iter().map(|login| json!([login.origin, login.user, login.password, login.used])).collect();
    let data = json!({ "logins": logins, "never": open.never }).to_string();
    let nonce = random::<12>();
    let sealed = ChaCha20Poly1305::new(&open.key.into()).encrypt(&nonce.into(), data.as_bytes()).expect("fits into memory");
    json!({ "salt": open.salt.map(|salt| hex(&salt)), "nonce": hex(&nonce), "data": hex(&sealed) }).to_string()
}

fn unseal(file: &Value, key: [u8; 32], salt: Option<[u8; 16]>) -> Option<Open> {
    let nonce: [u8; 12] = unhex(file["nonce"].as_str()?)?.try_into().ok()?;
    let data = ChaCha20Poly1305::new(&key.into()).decrypt(&nonce.into(), &*unhex(file["data"].as_str()?)?).ok()?;
    let data: Value = serde_json::from_slice(&data).ok()?;
    let text = |value: &Value| Some(value.as_str()?.to_owned());
    let logins = data["logins"].as_array()?.iter();
    let logins = logins.map(|login| {
        Some(Login { origin: text(&login[0])?, user: text(&login[1])?, password: text(&login[2])?, used: login[3].as_u64()? })
    });
    Some(Open {
        logins: logins.collect::<Option<_>>()?,
        never: data["never"].as_array()?.iter().filter_map(text).collect(),
        key,
        salt,
    })
}

fn derive(master: &str, salt: &[u8; 16]) -> [u8; 32] {
    let mut key = [0; 32];
    argon2::Argon2::default().hash_password_into(master.as_bytes(), salt, &mut key).expect("valid sizes");
    key
}

fn read_file() -> Option<Value> {
    serde_json::from_slice(&fs::read(state::data_dir().join(FILE)).ok()?).ok()
}

fn read_key() -> Option<[u8; 32]> {
    unhex(fs::read_to_string(state::data_dir().join(KEY_FILE)).ok()?.trim())?.try_into().ok()
}

fn load() -> State {
    if !state::data_dir().join(FILE).exists() {
        let key = read_key().unwrap_or_else(random);
        return State::Open(Open { logins: Vec::new(), never: Vec::new(), key, salt: None });
    }
    let Some(file) = read_file() else { return State::Broken };
    if file["salt"].is_string() {
        return State::Locked;
    }
    read_key().and_then(|key| unseal(&file, key, None)).map_or(State::Broken, State::Open)
}

/// The key goes first: without it, the file would be lost.
fn save(open: &Open) -> std::io::Result<()> {
    let folder = state::data_dir();
    let key = folder.join(KEY_FILE);
    if open.salt.is_none() && read_key() != Some(open.key) {
        write(&key, &hex(&open.key))?;
    }
    write(&folder.join(FILE), &seal(open))?;
    if open.salt.is_some() && key.exists() {
        fs::remove_file(key)?;
    }
    Ok(())
}

/// Changes the passwords and saves them. `None` if they are locked or cannot be saved.
fn change<T>(f: impl FnOnce(&mut Open) -> T) -> Option<T> {
    let mut state = STATE.lock().unwrap();
    let State::Open(open) = &mut *state else { return None };
    let result = f(open);
    if let Err(error) = save(open) {
        eprintln!("potoo: cannot save the passwords: {error}");
        return None;
    }
    Some(result)
}

// --- Looking things up ---

pub fn origin_of(url: &str) -> Option<String> {
    let (scheme, rest) = url.split_once("://")?;
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let host = rest.split(['/', '?', '#']).next()?.rsplit('@').next()?.to_ascii_lowercase();
    (!host.is_empty()).then(|| format!("{scheme}://{host}"))
}

pub fn host_of(origin: &str) -> &str {
    let host = origin.split_once("://").map_or(origin, |(_, host)| host);
    host.rsplit_once(':').filter(|(_, port)| port.bytes().all(|byte| byte.is_ascii_digit())).map_or(host, |(host, _)| host)
}

/// "example.co.uk" of "login.example.co.uk". Everything under it belongs to the same owner.
fn domain_of(host: &str) -> &str {
    addr::parse_domain_name(host).ok().and_then(|name| name.root()).unwrap_or(host)
}

pub fn same_owner(one: &str, other: &str) -> bool {
    domain_of(host_of(one)) == domain_of(host_of(other))
}

/// Whether what was saved on `saved` may be offered on `page`, and how well it fits.
fn fits(saved: &str, page: &str) -> Option<u8> {
    if saved == page {
        return Some(2);
    }
    // Never hand something over unencrypted that came from an encrypted page.
    if !page.starts_with("https://") {
        return None;
    }
    if host_of(saved) == host_of(page) { Some(1) } else { same_owner(saved, page).then_some(0) }
}

#[derive(PartialEq)]
pub enum Access {
    Open,
    Locked,
    Broken,
}

pub fn access() -> Access {
    match &*STATE.lock().unwrap() {
        State::Open(_) => Access::Open,
        State::Locked => Access::Locked,
        State::Broken => Access::Broken,
    }
}

/// The logins for a page, the best first.
pub fn logins_for(page: &str) -> Vec<Login> {
    let state = STATE.lock().unwrap();
    let State::Open(open) = &*state else { return Vec::new() };
    let mut found: Vec<(u8, &Login)> = open.logins.iter().filter_map(|login| Some((fits(&login.origin, page)?, login))).collect();
    found.sort_by_key(|(fit, login)| std::cmp::Reverse((*fit, login.used)));
    let mut seen = HashSet::new();
    found.into_iter().filter(|(_, login)| seen.insert((&login.user, &login.password))).map(|(_, login)| login.clone()).collect()
}

pub fn may_save(origin: &str) -> bool {
    match &*STATE.lock().unwrap() {
        State::Open(open) => !open.never.iter().any(|host| host == host_of(origin)),
        State::Locked => true,
        State::Broken => false,
    }
}

/// The saved login that `save` with these names would change.
fn place(open: &Open, origin: &str, user: &str) -> Option<usize> {
    let same = |login: &&Login| login.user == user && fits(&login.origin, origin).is_some();
    let best = open.logins.iter().filter(same).max_by_key(|login| fits(&login.origin, origin))?;
    open.logins.iter().position(|login| login == best)
}

pub enum Known {
    No,
    Yes,
    OtherPassword,
}

pub fn knows(origin: &str, user: &str, password: &str) -> Known {
    let state = STATE.lock().unwrap();
    let State::Open(open) = &*state else { return Known::No };
    match place(open, origin, user) {
        Some(at) if open.logins[at].password == password => Known::Yes,
        Some(_) => Known::OtherPassword,
        None => Known::No,
    }
}

// --- Changing them ---

pub fn save_login(origin: &str, user: &str, password: &str) -> bool {
    change(|open| match place(open, origin, user) {
        Some(at) => {
            open.logins[at].password = password.into();
            open.logins[at].used = now();
        }
        None => open.logins.push(Login { origin: origin.into(), user: user.into(), password: password.into(), used: now() }),
    })
    .is_some()
}

pub fn used(login: &Login) {
    change(|open| open.logins.iter_mut().filter(|other| *other == login).for_each(|login| login.used = now()));
}

pub fn never(origin: &str) {
    change(|open| open.never.push(host_of(origin).into()));
}

pub fn allow_again(host: &str) {
    change(|open| open.never.retain(|other| other != host));
}

pub fn remove(origin: &str, user: &str) {
    change(|open| open.logins.retain(|login| login.origin != origin || login.user != user));
}

pub fn password(origin: &str, user: &str) -> Option<String> {
    let state = STATE.lock().unwrap();
    let State::Open(open) = &*state else { return None };
    open.logins.iter().find(|login| login.origin == origin && login.user == user).map(|login| login.password.clone())
}

/// For `shell.js`, without the passwords themselves.
pub fn describe(query: &str) -> Value {
    let state = STATE.lock().unwrap();
    let State::Open(open) = &*state else {
        return json!({ "state": if matches!(*state, State::Locked) { "locked" } else { "broken" } });
    };
    let mut list: Vec<&Login> = open.logins.iter().filter(|login| {
        let text = format!("{} {}", login.origin, login.user).to_lowercase();
        query.to_lowercase().split_whitespace().all(|word| text.contains(word))
    }).collect();
    list.sort_by_key(|login| (domain_of(host_of(&login.origin)), host_of(&login.origin), &login.user));
    let list: Vec<Value> = list.iter().map(|login| json!({ "origin": login.origin, "user": login.user })).collect();
    json!({ "state": "open", "list": list, "count": open.logins.len(), "never": open.never, "master": open.salt.is_some() })
}

// --- The master password ---

/// Takes a moment on purpose, so call it in the background.
pub fn unlock(master: &str) -> bool {
    let Some(file) = read_file() else { return false };
    let Some(salt) = file["salt"].as_str().and_then(unhex).and_then(|salt| salt.try_into().ok()) else { return false };
    let Some(open) = unseal(&file, derive(master, &salt), Some(salt)) else { return false };
    let mut state = STATE.lock().unwrap();
    if matches!(*state, State::Locked) {
        *state = State::Open(open);
    }
    true
}

pub fn lock() {
    let mut state = STATE.lock().unwrap();
    if matches!(&*state, State::Open(open) if open.salt.is_some()) {
        *state = State::Locked;
    }
}

/// An empty one removes it. `old` has to be right if there is one.
pub fn set_master(old: &str, new: &str) -> bool {
    let salt = match &*STATE.lock().unwrap() {
        State::Open(open) => open.salt.map(|salt| (salt, open.key)),
        _ => return false,
    };
    if salt.is_some_and(|(salt, key)| derive(old, &salt) != key) {
        return false;
    }
    let salt = (!new.is_empty()).then(random::<16>);
    let key = salt.map_or_else(random, |salt| derive(new, &salt));
    change(|open| {
        open.salt = salt;
        open.key = key;
    })
    .is_some()
}

// --- A new password ---

/// Four groups that are easy to type on another device: about 95 bits.
pub fn invent() -> String {
    // Without characters that look alike
    const SIGNS: &[u8] = b"abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    loop {
        let sign = || loop {
            let byte = random::<1>()[0] as usize;
            // Evenly, so no remainder
            if byte < 256 / SIGNS.len() * SIGNS.len() {
                break SIGNS[byte % SIGNS.len()] as char;
            }
        };
        let groups: Vec<String> = (0..4).map(|_| (0..4).map(|_| sign()).collect()).collect();
        let password = groups.join("-");
        // What most sites ask for
        let has = |test: fn(&char) -> bool| password.chars().any(|sign| test(&sign));
        if has(char::is_ascii_lowercase) && has(char::is_ascii_uppercase) && has(char::is_ascii_digit) {
            return password;
        }
    }
}

// --- Taking them over ---

/// Adds what is not there yet. Returns how many that were.
fn add(found: Vec<Login>) -> Option<usize> {
    change(|open| {
        let before = open.logins.len();
        for login in found {
            let known = open.logins.iter().any(|other| other.origin == login.origin && other.user == login.user);
            if !known && !login.password.is_empty() {
                open.logins.push(login);
            }
        }
        open.logins.len() - before
    })
}

/// From Brave, Chrome and Chromium: how many were added, how many stayed locked in the password store
/// of the system. `None`: nothing there. May ask the store, so not on the UI thread.
pub fn import_browsers() -> Option<(usize, usize)> {
    let (mut found, mut locked) = (Vec::new(), 0);
    // The key of each browser, asked for once and only when it is needed
    let mut keys: HashMap<&str, Option<[u8; 16]>> = HashMap::new();
    for (browser, profile) in bookmarks::all_profiles() {
        let mut key = || *keys.entry(browser).or_insert_with(|| keyring::safe_storage(browser).map(|password| keyring::key_of(&password)));
        for name in ["Login Data", "Login Data For Account"] {
            let path = profile.join(name);
            if path.is_file() {
                match read_chromium(&path, &mut key) {
                    Ok((logins, other)) => {
                        found.extend(logins);
                        locked += other;
                    }
                    Err(error) => eprintln!("potoo: cannot read the passwords of {browser}: {error}"),
                }
            }
        }
    }
    if found.is_empty() && locked == 0 {
        return None;
    }
    Some((add(found)?, locked))
}

type Key<'a> = &'a mut dyn FnMut() -> Option<[u8; 16]>;

fn read_chromium(path: &Path, key: Key) -> Result<(Vec<Login>, usize), Box<dyn std::error::Error>> {
    // The browser may be running and locks its file. The copy is as secret as the file itself.
    let data = fs::read(path)?;
    let copy = state::data_dir().join("import-logins.tmp");
    let _ = fs::remove_file(&copy);
    fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&copy)?.write_all(&data)?;
    let result = read_copy(&copy, key);
    fs::remove_file(copy)?;
    Ok(result?)
}

fn read_copy(path: &Path, key: Key) -> rusqlite::Result<(Vec<Login>, usize)> {
    let database = rusqlite::Connection::open(path)?;
    let mut query = database.prepare("SELECT signon_realm, username_value, password_value FROM logins WHERE blacklisted_by_user = 0 AND scheme = 0")?;
    let rows = query.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, Vec<u8>>(2)?)))?;
    let (mut found, mut locked) = (Vec::new(), 0);
    for row in rows {
        let (realm, user, secret) = row?;
        let Some(origin) = origin_of(&realm) else { continue };
        match decrypt_chromium(&secret, key) {
            Some(password) => found.push(Login { origin, user, password, used: 0 }),
            None => locked += 1,
        }
    }
    Ok((found, locked))
}

/// "v10": without a password store, Chromium on Linux uses this key, the same for everyone.
/// "v11": the key comes from the password store of the system (`key`).
fn decrypt_chromium(secret: &[u8], key: Key) -> Option<String> {
    const KEY: [u8; 16] = [0xfd, 0x62, 0x1f, 0xe5, 0xa2, 0xb4, 0x02, 0x53, 0x9d, 0xfa, 0x14, 0x7c, 0xa9, 0x27, 0x27, 0x78];
    let (secret, key) = match secret.split_at_checked(3)? {
        (b"v10", secret) => (secret, KEY),
        (b"v11", secret) => (secret, key()?),
        _ => return None,
    };
    if secret.is_empty() || secret.len() % 16 != 0 {
        return None;
    }
    let cipher = Aes128::new(&Array::from(key));
    let (mut plain, mut before) = (Vec::with_capacity(secret.len()), [b' '; 16]);
    for block in secret.chunks_exact(16) {
        let block: [u8; 16] = block.try_into().ok()?;
        let mut out = Array::from(block);
        cipher.decrypt_block(&mut out);
        plain.extend(out.iter().zip(before).map(|(byte, before)| byte ^ before));
        before = block;
    }
    let padding = *plain.last()? as usize;
    if !(1..=16).contains(&padding) || !plain.iter().rev().take(padding).all(|byte| *byte as usize == padding) {
        return None;
    }
    plain.truncate(plain.len() - padding);
    String::from_utf8(plain).ok()
}

/// What Chrome, Brave, Edge, Firefox, Bitwarden and others export. `None` if it is something else.
pub fn import_csv(path: &Path) -> Option<usize> {
    add(read_csv(&fs::read_to_string(path).ok()?)?)
}

fn read_csv(text: &str) -> Option<Vec<Login>> {
    let rows = split_csv(text.trim_start_matches('\u{feff}'));
    let names: Vec<String> = rows.first()?.iter().map(|name| name.trim().to_lowercase()).collect();
    let column = |wanted: &[&str]| wanted.iter().find_map(|name| names.iter().position(|other| other == name));
    let url = column(&["url", "login_uri", "website", "login url", "web site"])?;
    let user = column(&["username", "login_username", "user", "login", "login name"])?;
    let password = column(&["password", "login_password"])?;
    Some(
        rows[1..]
            .iter()
            .filter_map(|row| {
                let address = row.get(url)?.trim();
                let origin = if address.contains("://") { origin_of(address) } else { origin_of(&format!("https://{address}")) };
                Some(Login { origin: origin?, user: row.get(user)?.clone(), password: row.get(password)?.clone(), used: 0 })
            })
            .collect(),
    )
}

fn split_csv(text: &str) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut field, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut signs = text.chars().peekable();
    while let Some(sign) = signs.next() {
        match sign {
            '"' if quoted && signs.peek() == Some(&'"') => field.extend(signs.next()),
            '"' => quoted = !quoted,
            ',' if !quoted => row.push(std::mem::take(&mut field)),
            '\r' if !quoted => {}
            '\n' if !quoted => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            _ => field.push(sign),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

/// Readable for everyone who gets the file, as other programs expect it.
pub fn export_csv(path: &Path) -> bool {
    let state = STATE.lock().unwrap();
    let State::Open(open) = &*state else { return false };
    let quote = |text: &str| format!("\"{}\"", text.replace('"', "\"\""));
    let rows = open.logins.iter().map(|login| [host_of(&login.origin), &login.origin, &login.user, &login.password].map(quote).join(",") + "\n");
    write(path, &("name,url,username,password\n".to_owned() + &rows.collect::<String>())).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn login(origin: &str, user: &str, password: &str) -> Login {
        Login { origin: origin.into(), user: user.into(), password: password.into(), used: 0 }
    }

    #[test]
    fn only_the_right_key_opens_it() {
        let salt = random();
        let open = Open { logins: vec![login("https://a.example", "ich", "ge\"heim ü")], never: vec!["b.example".into()], key: derive("richtig", &salt), salt: Some(salt) };
        let sealed = seal(&open);
        assert!(!sealed.contains("geheim") && !sealed.contains("a.example"));
        let file: Value = serde_json::from_str(&sealed).unwrap();
        let again = unseal(&file, derive("richtig", &salt), Some(salt)).unwrap();
        assert!(again.logins == open.logins && again.never == open.never);
        assert!(unseal(&file, derive("falsch", &salt), Some(salt)).is_none());
        let mut changed = file.clone();
        let data = changed["data"].as_str().unwrap();
        let first = if data.starts_with('0') { '1' } else { '0' };
        changed["data"] = json!(format!("{first}{}", &data[1..]));
        assert!(unseal(&changed, open.key, Some(salt)).is_none());
    }

    #[test]
    fn only_offered_where_it_belongs() {
        let saved = "https://login.example.co.uk";
        assert_eq!(fits(saved, saved), Some(2));
        assert_eq!(fits(saved, "https://www.example.co.uk"), Some(0));
        assert_eq!(fits("http://example.com", "https://example.com"), Some(1));
        for page in ["http://login.example.co.uk", "https://other.co.uk", "https://example.co.uk.evil.com", "https://login-example.co.uk"] {
            assert_eq!(fits(saved, page), None, "{page}");
        }
        assert_eq!(fits("https://one.github.io", "https://two.github.io"), None);
        assert_eq!(fits("http://192.168.0.1", "http://192.168.0.1:81"), None);
        assert_eq!(fits("https://192.168.0.1", "https://192.168.1.1"), None);
        assert_eq!(origin_of("https://example.com@evil.com:8443/x"), Some("https://evil.com:8443".into()));
        assert_eq!(origin_of("data:text/html,x"), None);
    }

    #[test]
    fn reads_the_files_of_others() {
        let chrome = "name,url,username,password,note\nA,https://a.example/login?x,ich,\"a,\"\"b\nc\",\n";
        assert!(read_csv(chrome).unwrap() == [login("https://a.example", "ich", "a,\"b\nc")]);
        let bitwarden = "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\r\n,,login,B,,,0,b.example,du,pw,\r\n";
        assert!(read_csv(bitwarden).unwrap() == [login("https://b.example", "du", "pw")]);
        assert!(read_csv("datum,betrag\n1,2\n").is_none());
    }

    #[test]
    fn decrypts_like_chromium() {
        // openssl enc -aes-128-cbc with this key and an initial vector of spaces
        let secret = unhex("763130d7bbd5551125a6444cf1726686644de6").unwrap();
        let none = &mut || None;
        assert_eq!(decrypt_chromium(&secret, none).as_deref(), Some("Tagschläfer-42"));
        assert_eq!(decrypt_chromium(b"v11abcdefghijklmnop", none), None);
        assert_eq!(decrypt_chromium(b"v10", none), None);
        // The same text as v11, with a key from the store
        let mut v11 = secret.clone();
        v11[2] = b'1';
        let other = &mut || Some(crate::keyring::key_of("peanuts"));
        assert_eq!(decrypt_chromium(&v11, other).as_deref(), Some("Tagschläfer-42"));
        assert_eq!(decrypt_chromium(&v11, &mut || Some([7; 16])), None);
    }

    #[test]
    fn invents_good_ones() {
        let (one, other) = (invent(), invent());
        assert_ne!(one, other);
        assert_eq!(one.len(), 19);
    }
}
