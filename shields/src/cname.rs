//! CNAME uncloaking: finds trackers hiding behind a subdomain of the visited site.

use std::{
    collections::HashMap,
    ffi::{CStr, CString},
    sync::{LazyLock, Mutex},
};

static CACHE: LazyLock<Mutex<HashMap<String, Option<String>>>> = LazyLock::new(Default::default);

/// The cached canonical name: `None` if not looked up yet, `Some(None)` if there is no alias.
pub fn cached(host: &str) -> Option<Option<String>> {
    CACHE.lock().unwrap().get(host).cloned()
}

/// Looks up the canonical name with the system resolver. Blocks.
pub fn resolve(host: &str) -> Option<String> {
    let found = lookup(host).filter(|name| !name.eq_ignore_ascii_case(host));
    let mut cache = CACHE.lock().unwrap();
    if cache.len() > 10_000 {
        cache.clear();
    }
    cache.insert(host.to_owned(), found.clone());
    found
}

fn lookup(host: &str) -> Option<String> {
    let host = CString::new(host).ok()?;
    let mut list = std::ptr::null_mut();
    // SAFETY: `host` and `hints` outlive the call; `list` is only read and freed on success.
    unsafe {
        let mut hints: libc::addrinfo = std::mem::zeroed();
        hints.ai_flags = libc::AI_CANONNAME;
        hints.ai_socktype = libc::SOCK_STREAM;
        if libc::getaddrinfo(host.as_ptr(), std::ptr::null(), &hints, &mut list) != 0 {
            return None;
        }
        let name = (*list).ai_canonname;
        let name = (!name.is_null())
            .then(|| CStr::from_ptr(name).to_string_lossy().trim_end_matches('.').to_owned());
        libc::freeaddrinfo(list);
        name
    }
}

/// Splits a URL into (before host, host, after host). `None` for IPv6 hosts.
pub fn split_host(url: &str) -> Option<(&str, &str, &str)> {
    let start = url.find("://")? + 3;
    let end = url[start..].find(['/', '?', '#']).map_or(url.len(), |i| start + i);
    let host_start = url[start..end].rfind('@').map_or(start, |i| start + i + 1);
    let host_end = url[host_start..end].find(':').map_or(end, |i| host_start + i);
    let host = &url[host_start..host_end];
    (!host.is_empty() && !host.starts_with('['))
        .then_some((&url[..host_start], host, &url[host_end..]))
}
