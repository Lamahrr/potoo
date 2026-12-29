//! Runs scriptlets and hides ad elements. Runs in the sandboxed page processes.

use crate::{logins, pages, search, shell, state};
use cef::*;
use std::{cell::RefCell, collections::HashSet, sync::Arc};

/// Message from the browser process with the current list of sites that have shields off.
pub const OFF_SITES_MESSAGE: &str = "potoo-off-sites";
/// The same list as a command line switch, for newly started processes.
pub const OFF_SITES_SWITCH: &str = "potoo-off-sites";

/// Each with the frame and page it belongs to.
type Functions = Vec<(String, V8Context, V8Value)>;

thread_local! {
    /// What login.js returned for each page and frame: the function that fills its form.
    static FILL: RefCell<Functions> = const { RefCell::new(Vec::new()) };
    /// The same for page.js, which takes `(what, data)`.
    static PAGE: RefCell<Functions> = const { RefCell::new(Vec::new()) };
    /// The same for search/filter.js, which takes `(what)`.
    static SEARCH: RefCell<Functions> = const { RefCell::new(Vec::new()) };
}

wrap_render_process_handler! {
    pub struct PotooRenderProcessHandler;

    impl RenderProcessHandler {
        fn on_web_kit_initialized(&self) {
            if let Some(command_line) = command_line_get_global() {
                state::set_off_sites(&state::switch(&command_line, OFF_SITES_SWITCH));
            }
        }

        fn on_process_message_received(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _source_process: ProcessId,
            message: Option<&mut ProcessMessage>,
        ) -> ::std::os::raw::c_int {
            let Some(message) = message else { return 0 };
            if CefString::from(&message.name()).to_string() == logins::FILL_MESSAGE {
                let Some(list) = message.argument_list() else { return 1 };
                let text = |at: usize| v8_value_create_string(Some(&CefString::from(&list.string(at))));
                call(&FILL, frame, &[text(0), text(1), v8_value_create_bool(list.bool(2))]);
                return 1;
            }
            if CefString::from(&message.name()).to_string() == pages::TELL_MESSAGE {
                let Some(list) = message.argument_list() else { return 1 };
                let text = |at: usize| v8_value_create_string(Some(&CefString::from(&list.string(at))));
                call(&PAGE, frame, &[text(0), text(1)]);
                return 1;
            }
            if CefString::from(&message.name()).to_string() == search::TELL_MESSAGE {
                let Some(list) = message.argument_list() else { return 1 };
                let text = CefString::from(&list.string(0)).to_string();
                let what = if text == "quiet" { "quiet" } else { search::changed(&text, &frame.as_ref().map(|frame| CefString::from(&frame.url()).to_string()).unwrap_or_default()) };
                call(&SEARCH, frame, &[v8_value_create_string(Some(&what.into()))]);
                return 1;
            }
            if CefString::from(&message.name()).to_string() != OFF_SITES_MESSAGE {
                return 0;
            }
            if let Some(arguments) = message.argument_list() {
                state::set_off_sites(&CefString::from(&arguments.string(0)).to_string());
            }
            1
        }

        // Called before any script of the page runs.
        fn on_context_created(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            context: Option<&mut V8Context>,
        ) {
            let (Some(frame), Some(context)) = (frame, context) else { return };
            // Each extension that reads along has a world of its own in the page, and CEF reports those too.
            if frame.v8_context().is_none_or(|mut main| context.is_same(Some(&mut main)) == 0) {
                return;
            }
            if [shell::ORIGIN, shell::MENU].contains(&&*CefString::from(&frame.url()).to_string()) {
                connect_shell(frame, context);
                return;
            }
            let is_page = CefString::from(&frame.url()).to_string().starts_with("http");
            if is_page {
                start(&FILL, frame, context, include_str!("login.js"), logins::FOUND_MESSAGE, None);
                start_page(frame, context);
                start_search(frame, context);
            }
            protect(frame, context);
        }

        fn on_context_released(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            context: Option<&mut V8Context>,
        ) {
            let Some(context) = context else { return };
            // Dropped after the list is free again.
            for functions in [&FILL, &PAGE, &SEARCH] {
                let _gone: Vec<_> = functions.with_borrow_mut(|list| list.extract_if(.., |(_, other, _)| other.is_same(Some(context)) != 0).collect());
            }
        }
    }
}

/// Runs one of our scripts and keeps the function it returns. It gets `tell`, and `more` after that.
fn start(functions: &'static std::thread::LocalKey<RefCell<Functions>>, frame: &Frame, context: &V8Context, script: &str, message: &'static str, more: Option<V8Value>) -> Option<V8Value> {
    let start = eval(context, script)?;
    let tell = v8_value_create_function(Some(&"tell".into()), Some(&mut TellHandler::new(frame.clone(), message)));
    // An empty argument would make the whole call fail.
    let arguments: Vec<_> = [tell, more].into_iter().filter(Option::is_some).collect();
    let function = start.execute_function(None, Some(&arguments))?;
    let id = CefString::from(&frame.identifier()).to_string();
    functions.with_borrow_mut(|list| list.push((id, context.clone(), function.clone())));
    Some(function)
}

fn start_page(frame: &Frame, context: &V8Context) -> Option<()> {
    let function = start(&PAGE, frame, context, include_str!("page.js"), pages::HEARD_MESSAGE, None)?;
    let rules = pages::rules(&state::site_of(&CefString::from(&frame.url()).to_string())?);
    if rules != "[]" {
        let text = |text: &str| v8_value_create_string(Some(&text.into()));
        function.execute_function(None, Some(&[text("rules"), text(&rules)]));
    }
    Some(())
}

/// The filter on a page of search results.
fn start_search(frame: &Frame, context: &V8Context) -> Option<()> {
    if frame.is_main() == 0 {
        return None;
    }
    // Page processes of the Flatpak do not see the language of the system, but Chromium passes it on.
    let german = command_line_get_global().is_some_and(|line| state::switch(&line, "lang").starts_with("de"));
    let script = search::script(&CefString::from(&frame.url()).to_string(), german)?;
    let ask = v8_value_create_function(Some(&"ask".into()), Some(&mut AskHandler::new()));
    start(&SEARCH, frame, context, &script, search::HEARD_MESSAGE, ask).map(drop)
}

fn call(functions: &'static std::thread::LocalKey<RefCell<Functions>>, frame: Option<&mut Frame>, arguments: &[Option<V8Value>]) -> Option<()> {
    let id = CefString::from(&frame?.identifier()).to_string();
    let (mut context, function) = functions
        .with_borrow(|list| list.iter().rfind(|(other, ..)| *other == id).map(|(_, context, function)| (context.clone(), function.clone())))?;
    context.enter();
    function.execute_function_with_context(Some(&mut context), None, Some(arguments));
    context.exit();
    Some(())
}

wrap_v8_handler! {
    // What login.js and page.js call `tell`, with up to three texts
    struct TellHandler {
        frame: Frame,
        name: &'static str,
    }

    impl V8Handler {
        fn execute(
            &self,
            _name: Option<&CefString>,
            _object: Option<&mut V8Value>,
            arguments: Option<&[Option<V8Value>]>,
            _retval: Option<&mut Option<V8Value>>,
            _exception: Option<&mut CefString>,
        ) -> ::std::os::raw::c_int {
            let Some(mut message) = process_message_create(Some(&self.name.into())) else { return 0 };
            if let Some(list) = message.argument_list() {
                for (at, value) in arguments.unwrap_or_default().iter().flatten().take(3).enumerate() {
                    list.set_string(at, Some(&value.string().as_str().into()));
                }
            }
            self.frame.send_process_message(ProcessId::BROWSER, Some(&mut message));
            1
        }
    }
}

wrap_v8_handler! {
    // What search/filter.js calls `ask`
    struct AskHandler;

    impl V8Handler {
        fn execute(
            &self,
            _name: Option<&CefString>,
            _object: Option<&mut V8Value>,
            arguments: Option<&[Option<V8Value>]>,
            retval: Option<&mut Option<V8Value>>,
            _exception: Option<&mut CefString>,
        ) -> ::std::os::raw::c_int {
            let Some(Some(hosts)) = arguments.and_then(|arguments| arguments.first()) else { return 0 };
            if let Some(retval) = retval {
                *retval = v8_value_create_string(Some(&search::ask(&hosts.string()).as_str().into()));
            }
            1
        }
    }
}

/// Gives Potoo's own interface a function to send commands to the browser process.
fn connect_shell(frame: &Frame, context: &V8Context) -> Option<()> {
    let name = CefString::from("potooSend");
    let mut send = v8_value_create_function(Some(&name), Some(&mut SendHandler::new(frame.clone())))?;
    context.global()?.set_value_bykey(Some(&name), Some(&mut send), V8Propertyattribute::default());
    Some(())
}

wrap_v8_handler! {
    struct SendHandler {
        frame: Frame,
    }

    impl V8Handler {
        fn execute(
            &self,
            _name: Option<&CefString>,
            _object: Option<&mut V8Value>,
            arguments: Option<&[Option<V8Value>]>,
            _retval: Option<&mut Option<V8Value>>,
            _exception: Option<&mut CefString>,
        ) -> ::std::os::raw::c_int {
            let Some(Some(data)) = arguments.and_then(|arguments| arguments.first()) else { return 0 };
            let Some(mut message) = process_message_create(Some(&shell::MESSAGE.into())) else { return 0 };
            if let Some(list) = message.argument_list() {
                list.set_string(0, Some(&data.string().as_str().into()));
            }
            self.frame.send_process_message(ProcessId::BROWSER, Some(&mut message));
            1
        }
    }
}

/// Goes with the Sec-GPC header in network.rs.
const GPC: &str = "Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, enumerable: true, configurable: true })";

fn protect(frame: &Frame, context: &V8Context) -> Option<()> {
    let engine = state::ENGINE.read().unwrap();
    let shields = engine.as_ref()?;

    // about:blank and srcdoc frames belong to the page that created them.
    let mut url = CefString::from(&frame.url()).to_string();
    if !url.starts_with("http") {
        url = eval(context, "self.origin")?.string() + "/";
    }
    let top = eval(context, "(a => a?.length ? a[a.length - 1] : '')(location.ancestorOrigins)")?.string();
    if state::is_off(if top.is_empty() { &url } else { &top }) {
        return None;
    }

    eval(context, GPC);
    let script = shields.document_script(&url)?;
    if !script.scriptlets.is_empty() {
        eval(context, &script.scriptlets);
    }
    let start = eval(context, &script.cosmetic)?;
    let mut handler = LookupHandler::new(Arc::new(script.exceptions));
    let lookup = v8_value_create_function(Some(&"lookup".into()), Some(&mut handler));
    start.execute_function(None, Some(&[lookup]));
    Some(())
}

fn eval(context: &V8Context, code: &str) -> Option<V8Value> {
    let mut result = None;
    let mut exception = None;
    let ok = context.eval(Some(&code.into()), None, 0, Some(&mut result), Some(&mut exception));
    if ok == 0 {
        if std::env::var_os("POTOO_DEBUG").is_some() {
            let message = exception.map(|e| CefString::from(&e.message()).to_string());
            eprintln!("potoo: page script failed: {message:?}");
        }
        return None;
    }
    result
}

trait StringExt {
    fn string(&self) -> String;
}

impl StringExt for V8Value {
    fn string(&self) -> String {
        CefString::from(&self.string_value()).to_string()
    }
}

wrap_v8_handler! {
    // `(classesJson, idsJson) => selectorsJson`
    struct LookupHandler {
        exceptions: Arc<HashSet<String>>,
    }

    impl V8Handler {
        fn execute(
            &self,
            _name: Option<&CefString>,
            _object: Option<&mut V8Value>,
            arguments: Option<&[Option<V8Value>]>,
            retval: Option<&mut Option<V8Value>>,
            _exception: Option<&mut CefString>,
        ) -> ::std::os::raw::c_int {
            let list = |index: usize| -> Vec<String> {
                arguments
                    .and_then(|arguments| arguments.get(index)?.as_ref())
                    .and_then(|value| serde_json::from_str(&value.string()).ok())
                    .unwrap_or_default()
            };
            let selectors = match &*state::ENGINE.read().unwrap() {
                Some(shields) => shields.generic_selectors(&list(0), &list(1), &self.exceptions),
                None => Vec::new(),
            };
            if let Some(retval) = retval {
                let json = serde_json::to_string(&selectors).unwrap_or_default();
                *retval = v8_value_create_string(Some(&json.as_str().into()));
            }
            1
        }
    }
}
