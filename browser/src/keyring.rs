//! The password that Chrome, Chromium and Brave keep in the password store of the system: KWallet on
//! KDE, the Secret Service on GNOME and others. Chromium derives the key for its "v11" passwords from it.
//! Blocks while the store asks the user, so only from a background thread.

use std::collections::HashMap;
use zbus::{
    blocking::Connection,
    zvariant::{OwnedObjectPath, OwnedValue, Value},
};

/// `browser` as Chromium names its folders: "Chrome", "Chromium" or "Brave".
pub fn safe_storage(browser: &str) -> Option<String> {
    let bus = Connection::session().ok()?;
    kwallet(&bus, browser).or_else(|| secret_service(&bus, browser))
}

const APP: &str = "Potoo";

/// For each item: session, parameters, the secret and its type
type Secrets = HashMap<OwnedObjectPath, (OwnedObjectPath, Vec<u8>, Vec<u8>, String)>;

fn kwallet(bus: &Connection, browser: &str) -> Option<String> {
    for (service, path) in [("org.kde.kwalletd6", "/modules/kwalletd6"), ("org.kde.kwalletd5", "/modules/kwalletd5")] {
        macro_rules! call {
            ($method:expr, $body:expr) => {
                bus.call_method(Some(service), path, Some("org.kde.KWallet"), $method, $body)
            };
        }
        let Ok(wallet) = call!("networkWallet", &()).and_then(|reply| reply.body().deserialize::<String>()) else { continue };
        let Ok(handle) = call!("open", &(wallet.as_str(), 0i64, APP)).and_then(|reply| reply.body().deserialize::<i32>()) else { continue };
        if handle < 0 {
            continue;
        }
        let folder = format!("{browser} Keys");
        let key = format!("{browser} Safe Storage");
        let password = call!("readPassword", &(handle, folder.as_str(), key.as_str(), APP)).and_then(|reply| reply.body().deserialize::<String>());
        let _ = call!("close", &(handle, false, APP));
        if let Ok(password) = password.map(|password| password.trim().to_owned())
            && !password.is_empty()
        {
            return Some(password);
        }
    }
    None
}

fn secret_service(bus: &Connection, browser: &str) -> Option<String> {
    const SERVICE: &str = "org.freedesktop.secrets";
    macro_rules! service {
        ($method:expr, $body:expr) => {
            bus.call_method(Some(SERVICE), "/org/freedesktop/secrets", Some("org.freedesktop.Secret.Service"), $method, $body)
        };
    }
    // "plain": the secret comes as it is. It only travels over the bus of this session.
    let (_, session): (OwnedValue, OwnedObjectPath) = service!("OpenSession", &("plain", Value::from(""))).ok()?.body().deserialize().ok()?;
    let application = browser.to_lowercase();
    let wanted = HashMap::from([("application", application.as_str())]);
    let found: Option<(Vec<OwnedObjectPath>, Vec<OwnedObjectPath>)> = service!("SearchItems", &(wanted,)).ok().and_then(|reply| reply.body().deserialize().ok());
    let mut items = Vec::new();
    if let Some((open, locked)) = found {
        items = open;
        // Without asking: a store that is locked stays locked, the user can export instead.
        if !locked.is_empty()
            && let Ok((opened, _prompt)) = service!("Unlock", &(locked,)).and_then(|reply| reply.body().deserialize::<(Vec<OwnedObjectPath>, OwnedObjectPath)>())
        {
            items.extend(opened);
        }
    }
    let secrets: Option<Secrets> = (!items.is_empty())
        .then(|| service!("GetSecrets", &(items, &session)).ok()?.body().deserialize().ok())
        .flatten();
    let _ = bus.call_method(Some(SERVICE), session.as_str(), Some("org.freedesktop.Secret.Session"), "Close", &());
    secrets?.into_values().find_map(|(_, _, value, _)| String::from_utf8(value).ok().filter(|password| !password.is_empty()))
}

/// The AES key for "v11" from that password, as Chromium makes it on Linux.
pub fn key_of(password: &str) -> [u8; 16] {
    let mut key = [0; 16];
    pbkdf2::pbkdf2_hmac::<sha1::Sha1>(password.as_bytes(), b"saltysalt", 1, &mut key);
    key
}

#[cfg(test)]
mod tests {
    #[test]
    fn makes_the_key_like_chromium() {
        // Chromium's key without a store ("peanuts") is the one in vault.rs.
        assert_eq!(super::key_of("peanuts"), [0xfd, 0x62, 0x1f, 0xe5, 0xa2, 0xb4, 0x02, 0x53, 0x9d, 0xfa, 0x14, 0x7c, 0xa9, 0x27, 0x27, 0x78]);
    }
}
