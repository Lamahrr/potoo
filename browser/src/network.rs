//! Blocks, replaces and cleans up network requests. Runs in the browser process.

use crate::state;
use cef::*;
use std::sync::{Arc, Mutex};
use potoo_shields::{Verdict, cname};

/// Stand-in response for a blocked request: MIME type and body.
type StandIn = Arc<(String, Vec<u8>)>;

/// What we need to know about a request to judge it.
#[derive(Clone)]
struct Subject {
    url: String,
    source: String,
    top: String,
    kind: &'static str,
    method: String,
}

impl Subject {
    fn judge(&self, url: &str) -> Verdict {
        match &*state::ENGINE.read().unwrap() {
            Some(shields) => shields.check(url, &self.source, self.kind, &self.method),
            None => Verdict::Allow,
        }
    }

    /// The host to look up if this could be a tracker disguised as part of the site.
    fn cloak_candidate(&self) -> Option<&str> {
        if self.kind == "main_frame" {
            return None;
        }
        let (_, host, _) = cname::split_host(&self.url)?;
        let (_, top, _) = cname::split_host(&self.top)?;
        (host != top && base_domain(host) == base_domain(top)).then_some(host)
    }

    fn judge_alias(&self, alias: &str) -> Verdict {
        match &*state::ENGINE.read().unwrap() {
            Some(shields) => shields.check_alias(&self.url, alias, &self.source, self.kind, &self.method),
            None => Verdict::Allow,
        }
    }
}

/// Good enough to spot same-site hosts; a miss only skips or adds one DNS lookup.
fn base_domain(host: &str) -> &str {
    host.rmatch_indices('.').nth(1).map_or(host, |(i, _)| &host[i + 1..])
}

fn kind_of(resource_type: ResourceType) -> &'static str {
    use sys::cef_resource_type_t::*;
    match resource_type.into() {
        RT_MAIN_FRAME | RT_NAVIGATION_PRELOAD_MAIN_FRAME => "main_frame",
        RT_SUB_FRAME | RT_NAVIGATION_PRELOAD_SUB_FRAME => "sub_frame",
        RT_STYLESHEET => "stylesheet",
        RT_SCRIPT | RT_WORKER | RT_SHARED_WORKER | RT_SERVICE_WORKER => "script",
        RT_IMAGE | RT_FAVICON => "image",
        RT_FONT_RESOURCE => "font",
        RT_OBJECT | RT_PLUGIN_RESOURCE => "object",
        RT_MEDIA => "media",
        RT_XHR => "xhr",
        RT_PING => "ping",
        RT_CSP_REPORT => "csp_report",
        _ => "other",
    }
}

/// Shared by the per-tab handler and the one for requests without a tab (service workers).
pub fn handler_for(
    browser: Option<&mut Browser>,
    request: Option<&mut Request>,
    initiator: Option<&CefString>,
) -> Option<ResourceRequestHandler> {
    let request = request?;
    let url = CefString::from(&request.url()).to_string();
    if !url.starts_with("http") {
        return None;
    }
    // Chromium fetches the icon of a normal tab itself, without the page as the source. Potoo's own
    // interface shows the icons of the tabs.
    let own = initiator.is_some_and(|origin| origin.to_string().starts_with(&format!("{}://", crate::shell::SCHEME)));
    if own || request.resource_type() == ResourceType::FAVICON {
        return None;
    }
    let kind = kind_of(request.resource_type());
    let initiator = initiator.map(CefString::to_string).filter(|origin| origin.starts_with("http"));
    let top = if kind == "main_frame" {
        url.clone()
    } else {
        browser
            .and_then(|browser| browser.main_frame())
            .map(|frame| CefString::from(&frame.url()).to_string())
            .filter(|top| top.starts_with("http"))
            .or_else(|| initiator.clone())
            .unwrap_or_default()
    };
    if kind == "main_frame" {
        state::reset_blocked(&url);
    }
    if state::is_off(&top) {
        return None;
    }
    let source = if kind == "main_frame" { url.clone() } else { initiator.unwrap_or_else(|| top.clone()) };
    let method = CefString::from(&request.method()).to_string().to_ascii_lowercase();
    let subject = Subject { url, source, top, kind, method };
    Some(ShieldsRequestHandler::new(subject, Arc::default()))
}

wrap_resource_request_handler! {
    struct ShieldsRequestHandler {
        subject: Subject,
        stand_in: Arc<Mutex<Option<StandIn>>>,
    }

    impl ResourceRequestHandler {
        fn on_before_resource_load(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            callback: Option<&mut Callback>,
        ) -> ReturnValue {
            let Some(request) = request else { return ReturnValue::CONTINUE };
            // "Do not sell or share my data", which counts by law in some places.
            request.set_header_by_name(Some(&"Sec-GPC".into()), Some(&"1".into()), 1);
            // Differs from the original URL after a redirect.
            let mut subject = self.subject.clone();
            subject.url = CefString::from(&request.url()).to_string();

            match subject.judge(&subject.url) {
                Verdict::Allow => {}
                Verdict::Rewrite(url) => {
                    request.set_url(Some(&CefString::from(&*url)));
                    return ReturnValue::CONTINUE;
                }
                verdict => {
                    if std::env::var_os("POTOO_DEBUG").is_some() {
                        eprintln!("potoo: blocked {} on {}", subject.url, subject.top);
                    }
                    return block(verdict, &subject.top, &self.stand_in);
                }
            }

            let Some(host) = subject.cloak_candidate().map(str::to_owned) else {
                return ReturnValue::CONTINUE;
            };
            match (cname::cached(&host), callback.cloned()) {
                (Some(None), _) | (None, None) => ReturnValue::CONTINUE,
                (Some(Some(alias)), _) => {
                    block(subject.judge_alias(&alias), &subject.top, &self.stand_in)
                },
                (None, Some(callback)) => {
                    let stand_in = self.stand_in.clone();
                    std::thread::spawn(move || {
                        let verdict = match cname::resolve(&host) {
                            Some(alias) => subject.judge_alias(&alias),
                            None => Verdict::Allow,
                        };
                        if block(verdict, &subject.top, &stand_in) == ReturnValue::CANCEL {
                            callback.cancel();
                        } else {
                            callback.cont();
                        }
                    });
                    ReturnValue::CONTINUE_ASYNC
                }
            }
        }

        fn resource_handler(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
        ) -> Option<ResourceHandler> {
            let content = self.stand_in.lock().unwrap().take()?;
            Some(StandInHandler::new(content, self.subject.source.clone(), Arc::default()))
        }
    }
}

/// Carries out a verdict. A stand-in lets the request continue; `resource_handler` then answers it.
fn block(verdict: Verdict, top: &str, stand_in: &Mutex<Option<StandIn>>) -> ReturnValue {
    match verdict {
        Verdict::Allow | Verdict::Rewrite(_) => ReturnValue::CONTINUE,
        Verdict::Block => {
            state::count_blocked(top);
            ReturnValue::CANCEL
        }
        Verdict::Replace { mime, body } => {
            state::count_blocked(top);
            *stand_in.lock().unwrap() = Some(Arc::new((mime, body)));
            ReturnValue::CONTINUE
        }
    }
}

/// Answers a request with fixed content.
pub fn respond(mime: &str, body: Vec<u8>) -> ResourceHandler {
    StandInHandler::new(Arc::new((mime.to_owned(), body)), String::new(), Arc::default())
}

wrap_resource_handler! {
    struct StandInHandler {
        content: StandIn,
        source: String,
        position: Arc<Mutex<usize>>,
    }

    impl ResourceHandler {
        fn open(
            &self,
            _request: Option<&mut Request>,
            handle_request: Option<&mut ::std::os::raw::c_int>,
            _callback: Option<&mut Callback>,
        ) -> ::std::os::raw::c_int {
            if let Some(handle_request) = handle_request {
                *handle_request = 1;
            }
            1
        }

        fn response_headers(
            &self,
            response: Option<&mut Response>,
            response_length: Option<&mut i64>,
            _redirect_url: Option<&mut CefString>,
        ) {
            if let Some(response) = response {
                response.set_status(200);
                response.set_mime_type(Some(&CefString::from(&*self.content.0)));
                // Requests made with CORS fail without these.
                let origin = cname::split_host(&self.source).map_or("*".to_owned(), |(before, host, after)| {
                    let port = after.split('/').next().unwrap_or_default();
                    format!("{before}{host}{port}")
                });
                for (name, value) in [
                    ("Access-Control-Allow-Origin", &*origin),
                    ("Access-Control-Allow-Credentials", "true"),
                    ("Cross-Origin-Resource-Policy", "cross-origin"),
                    ("Cache-Control", "no-store"),
                ] {
                    response.set_header_by_name(Some(&name.into()), Some(&value.into()), 1);
                }
            }
            if let Some(length) = response_length {
                *length = self.content.1.len() as i64;
            }
        }

        fn read(
            &self,
            data_out: *mut u8,
            bytes_to_read: ::std::os::raw::c_int,
            bytes_read: Option<&mut ::std::os::raw::c_int>,
            _callback: Option<&mut ResourceReadCallback>,
        ) -> ::std::os::raw::c_int {
            let mut position = self.position.lock().unwrap();
            let rest = &self.content.1[*position..];
            let count = rest.len().min(bytes_to_read.max(0) as usize);
            // SAFETY: CEF provides a buffer of `bytes_to_read` bytes, and `count` is at most that.
            unsafe { std::ptr::copy_nonoverlapping(rest.as_ptr(), data_out, count) };
            *position += count;
            if let Some(bytes_read) = bytes_read {
                *bytes_read = count as _;
            }
            (count > 0) as _
        }
    }
}
