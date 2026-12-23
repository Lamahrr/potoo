use std::collections::HashSet;
use potoo_shields::{Shields, Verdict, cname::split_host};

const SITE: &str = "https://news.example/";

fn shields(rules: &str) -> Shields {
    Shields::from_lists([(rules, true)])
}

#[test]
fn blocks_and_respects_exceptions() {
    let s = shields("||ads.test^\n@@||ads.test/ok.js");
    assert_eq!(s.check("https://ads.test/a.js", SITE, "script", "get"), Verdict::Block);
    assert_eq!(s.check("https://ads.test/ok.js", SITE, "script", "get"), Verdict::Allow);
    assert_eq!(s.check("https://fine.test/a.js", SITE, "script", "get"), Verdict::Allow);
}

#[test]
fn never_blocks_the_visited_page() {
    let s = shields("||ads.test^$all");
    assert_eq!(s.check("https://ads.test/", "https://ads.test/", "main_frame", "get"), Verdict::Allow);
}

#[test]
fn serves_stand_in_resources() {
    let s = shields("||ads.test^$script,redirect=noop.js");
    let Verdict::Replace { mime, body } = s.check("https://ads.test/a.js", SITE, "script", "get") else {
        panic!("expected a replacement");
    };
    assert_eq!(mime, "application/javascript");
    assert!(!body.is_empty());
}

#[test]
fn strips_tracking_parameters() {
    let s = shields("*$removeparam=utm_source");
    assert_eq!(
        s.check("https://shop.test/?id=1&utm_source=x", SITE, "main_frame", "get"),
        Verdict::Rewrite("https://shop.test/?id=1".into())
    );
}

#[test]
fn injects_scriptlets_only_where_permitted() {
    let rule = "video.example##+js(trusted-set-constant, adsOn, false)\nvideo.example##+js(set-constant, ads, false)";
    let trusted = shields(rule).document_script("https://video.example/").unwrap().scriptlets;
    let untrusted = Shields::from_lists([(rule, false)]);
    let untrusted = untrusted.document_script("https://video.example/").unwrap().scriptlets;
    assert!(trusted.contains("adsOn"));
    assert!(!untrusted.contains("adsOn"));
    assert!(untrusted.contains(r#""ads""#));
}

#[test]
fn survives_compilation() {
    let s = Shields::from_compiled(&shields("||ads.test^\n##.ad-box").compile()).unwrap();
    assert_eq!(s.check("https://ads.test/a.js", SITE, "script", "get"), Verdict::Block);
    let found = s.generic_selectors(&["ad-box".into(), "text".into()], &[], &HashSet::new());
    assert_eq!(found, [".ad-box"]);
    assert!(Shields::from_compiled(b"garbage").is_none());
}

#[test]
fn splits_hosts() {
    assert_eq!(split_host("https://u:p@a.test:8443/x?y"), Some(("https://u:p@", "a.test", ":8443/x?y")));
    assert_eq!(split_host("https://a.test"), Some(("https://", "a.test", "")));
    assert_eq!(split_host("about:blank"), None);
}

#[test]
fn aliases_respect_exceptions_for_the_bare_host() {
    let check = |rules: &str, alias| shields(rules).check_alias("https://x.news.example/i.js", alias, SITE, "script", "get");
    let block = "||tracker.test^$third-party";
    assert_eq!(check(block, "a.tracker.test"), Verdict::Block);
    assert_eq!(check(block, "a.fine.test"), Verdict::Allow);
    assert_eq!(check(&format!("{block}\n@@||tracker.test/|$domain=news.example"), "a.tracker.test"), Verdict::Allow);
    assert_eq!(check(&format!("{block}\n@@||tracker.test/|$domain=other.example"), "a.tracker.test"), Verdict::Block);
    // A rule for a path still counts if nothing speaks against it.
    assert_eq!(check("||tracker.test/i.js", "a.tracker.test"), Verdict::Block);
}

#[test]
fn google_cookie_question_can_save_the_choice() {
    let s = Shields::from_lists([("||play.google.com/log", false), (potoo_shields::lists::FIXES, true)]);
    let log = "https://play.google.com/log?format=json&hasfast=true&authuser=0";
    assert_eq!(s.check(log, "https://consent.google.com/c/o?continue=x", "xmlhttprequest", "post"), Verdict::Allow);
    // Elsewhere it stays blocked.
    assert_eq!(s.check(log, "https://www.google.com/search?q=x", "xmlhttprequest", "post"), Verdict::Block);
}
