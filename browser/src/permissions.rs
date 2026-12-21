//! Questions from pages, such as whether they may use the camera. Shown in the header by shell.js.
//! Runs on the UI thread. As in shell.rs, the list is never locked while CEF is called.

use crate::{downloads, shell, state};
use cef::*;
use serde_json::{Value, json};
use std::sync::Mutex;

enum Reply {
    /// Camera, microphone or screen. Chromium leaves remembering the answer to us.
    Media { wanted: u32, callback: MediaAccessCallback },
    /// Everything else. Chromium remembers the answer itself.
    Prompt { id: u64, callback: PermissionPromptCallback },
    /// Opening this address in another program.
    Program(String),
}

struct Question {
    id: i32,
    browser: i32,
    origin: String,
    /// Whether the answer counts for later visits too.
    keep: Option<RequestContext>,
    wish: String,
    reply: Reply,
}

static LIST: Mutex<Vec<Question>> = Mutex::new(Vec::new());
static NEXT_ID: Mutex<i32> = Mutex::new(0);

const MICROPHONE: u32 = sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE as u32;
const CAMERA: u32 = sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE as u32;

/// What a page wants: bits of cef_permission_request_types_t and the words for it, in German and English.
const WISHES: &[(u32, (&str, &str))] = {
    use sys::cef_permission_request_types_t as Type;
    &[
        (Type::CEF_PERMISSION_TYPE_CAMERA_STREAM as u32 | Type::CEF_PERMISSION_TYPE_CAMERA_PAN_TILT_ZOOM as u32, ("deine Kamera verwenden", "use your camera")),
        (Type::CEF_PERMISSION_TYPE_MIC_STREAM as u32, ("dein Mikrofon verwenden", "use your microphone")),
        (Type::CEF_PERMISSION_TYPE_GEOLOCATION as u32, ("deinen Standort wissen", "know your location")),
        (Type::CEF_PERMISSION_TYPE_NOTIFICATIONS as u32, ("dir Benachrichtigungen schicken", "send you notifications")),
        (Type::CEF_PERMISSION_TYPE_MULTIPLE_DOWNLOADS as u32, ("mehrere Dateien herunterladen", "download several files")),
        (Type::CEF_PERMISSION_TYPE_CLIPBOARD as u32, ("deine Zwischenablage lesen", "read your clipboard")),
        (
            Type::CEF_PERMISSION_TYPE_STORAGE_ACCESS as u32 | Type::CEF_PERMISSION_TYPE_TOP_LEVEL_STORAGE_ACCESS as u32,
            ("hier ihre Cookies verwenden", "use its cookies here"),
        ),
        (Type::CEF_PERMISSION_TYPE_IDENTITY_PROVIDER as u32, ("dich hier anmelden", "sign you in here")),
        (Type::CEF_PERMISSION_TYPE_FILE_SYSTEM_ACCESS as u32, ("Dateien auf deinem Rechner bearbeiten", "edit files on your computer")),
        (Type::CEF_PERMISSION_TYPE_DISK_QUOTA as u32, ("viel Speicherplatz belegen", "take up a lot of storage")),
        (
            Type::CEF_PERMISSION_TYPE_LOCAL_NETWORK_ACCESS_DEPRECATED as u32
                | Type::CEF_PERMISSION_TYPE_LOCAL_NETWORK as u32
                | Type::CEF_PERMISSION_TYPE_LOOPBACK_NETWORK as u32,
            ("auf Geräte und Programme in deinem Netzwerk zugreifen", "reach devices and programs on your network"),
        ),
        (Type::CEF_PERMISSION_TYPE_PROTECTED_MEDIA_IDENTIFIER as u32, ("dein Gerät für geschützte Videos erkennen", "identify your device for protected videos")),
        (Type::CEF_PERMISSION_TYPE_REGISTER_PROTOCOL_HANDLER as u32, ("bestimmte Links für dich öffnen", "open certain links for you")),
        (Type::CEF_PERMISSION_TYPE_MIDI_SYSEX as u32, ("deine MIDI-Geräte steuern", "control your MIDI devices")),
        (Type::CEF_PERMISSION_TYPE_LOCAL_FONTS as u32, ("deine installierten Schriften sehen", "see your installed fonts")),
        (Type::CEF_PERMISSION_TYPE_IDLE_DETECTION as u32, ("wissen, wann du am Rechner bist", "know when you are at your computer")),
        (Type::CEF_PERMISSION_TYPE_KEYBOARD_LOCK as u32, ("alle Tastenkürzel abfangen", "catch all keyboard shortcuts")),
        (Type::CEF_PERMISSION_TYPE_WINDOW_MANAGEMENT as u32, ("Fenster auf deinen Bildschirmen anordnen", "arrange windows on your screens")),
        (Type::CEF_PERMISSION_TYPE_CAPTURED_SURFACE_CONTROL as u32, ("den geteilten Tab steuern", "control the shared tab")),
        (Type::CEF_PERMISSION_TYPE_SENSORS as u32, ("deine Bewegungssensoren lesen", "read your motion sensors")),
        (
            Type::CEF_PERMISSION_TYPE_VR_SESSION as u32
                | Type::CEF_PERMISSION_TYPE_AR_SESSION as u32
                | Type::CEF_PERMISSION_TYPE_HAND_TRACKING as u32,
            ("VR oder AR starten", "start VR or AR"),
        ),
    ]
};

/// `None` if some of it has no name: then the user could not know what they agree to.
fn describe_wish(wanted: u32) -> Option<String> {
    let known = WISHES.iter().fold(0, |all, (bits, _)| all | bits);
    if wanted == 0 || wanted & !known != 0 {
        return None;
    }
    let wishes: Vec<&str> = WISHES.iter().filter(|(bits, _)| wanted & bits != 0).map(|(_, (de, en))| state::tr(de, en)).collect();
    Some(wishes.join(state::tr(" und ", " and ")))
}

fn describe_media(wanted: u32) -> &'static str {
    match (wanted & CAMERA != 0, wanted & MICROPHONE != 0) {
        _ if wanted & !(CAMERA | MICROPHONE) != 0 => state::tr("deinen Bildschirm sehen", "see your screen"),
        (true, true) => state::tr("deine Kamera und dein Mikrofon verwenden", "use your camera and your microphone"),
        (true, false) => state::tr("deine Kamera verwenden", "use your camera"),
        _ => state::tr("dein Mikrofon verwenden", "use your microphone"),
    }
}

/// "https://a.example" of "https://a.example/page"
fn origin_of(url: &str) -> &str {
    let host = url.find("://").map_or(0, |at| at + 3);
    &url[..url[host..].find(['/', '?', '#']).map_or(url.len(), |end| host + end)]
}

// --- For the interface ---

/// The oldest open question of a page, for `shell.js`.
pub fn describe(browser: i32) -> Option<Value> {
    let list = LIST.lock().unwrap();
    let question = list.iter().find(|question| question.browser == browser)?;
    // Only what is not encrypted needs its scheme shown.
    let site = question.origin.strip_prefix("https://").unwrap_or(&question.origin);
    Some(json!({ "id": question.id, "site": site, "wish": question.wish }))
}

pub fn answer(id: i32, answer: &str) {
    let question = {
        let mut list = LIST.lock().unwrap();
        let Some(index) = list.iter().position(|question| question.id == id) else { return };
        list.remove(index)
    };
    let value = match answer {
        "allow" => ContentSettingValues::ALLOW,
        "deny" => ContentSettingValues::BLOCK,
        _ => ContentSettingValues::ASK,
    };
    match question.reply {
        Reply::Media { wanted, callback } => {
            if let Some(context) = question.keep.filter(|_| value != ContentSettingValues::ASK) {
                let origin = CefString::from(&*question.origin);
                for kind in media_settings(wanted) {
                    context.set_content_setting(Some(&origin), Some(&origin), kind, value);
                }
            }
            if value == ContentSettingValues::ALLOW { callback.cont(wanted) } else { callback.cancel() }
        }
        Reply::Prompt { callback, .. } => callback.cont(match answer {
            "allow" => PermissionRequestResult::ACCEPT,
            "deny" => PermissionRequestResult::DENY,
            _ => PermissionRequestResult::DISMISS,
        }),
        Reply::Program(url) => {
            if answer == "allow" {
                downloads::open_url(&url);
            }
        }
    }
}

/// The page is gone, and with it what it asked for.
pub fn forget(browser: i32) {
    let gone: Vec<Question> = LIST.lock().unwrap().extract_if(.., |question| question.browser == browser).collect();
    for question in gone {
        // Chromium withdraws its own questions itself.
        if let Reply::Media { callback, .. } = question.reply {
            callback.cancel();
        }
    }
}

// --- Remembered answers ---

fn media_settings(wanted: u32) -> impl Iterator<Item = ContentSettingTypes> {
    [(CAMERA, ContentSettingTypes::MEDIASTREAM_CAMERA), (MICROPHONE, ContentSettingTypes::MEDIASTREAM_MIC)]
        .into_iter()
        .filter(move |(bit, _)| wanted & bit != 0)
        .map(|(_, kind)| kind)
}

const REMEMBERED: &[ContentSettingTypes] = &[
    ContentSettingTypes::MEDIASTREAM_CAMERA,
    ContentSettingTypes::MEDIASTREAM_MIC,
    ContentSettingTypes::CAMERA_PAN_TILT_ZOOM,
    ContentSettingTypes::GEOLOCATION,
    ContentSettingTypes::NOTIFICATIONS,
    ContentSettingTypes::AUTOMATIC_DOWNLOADS,
    ContentSettingTypes::CLIPBOARD_READ_WRITE,
    ContentSettingTypes::LOCAL_NETWORK_ACCESS,
    ContentSettingTypes::LOCAL_NETWORK,
    ContentSettingTypes::LOOPBACK_NETWORK,
    ContentSettingTypes::MIDI_SYSEX,
    ContentSettingTypes::LOCAL_FONTS,
    ContentSettingTypes::IDLE_DETECTION,
    ContentSettingTypes::KEYBOARD_LOCK,
    ContentSettingTypes::WINDOW_MANAGEMENT,
    ContentSettingTypes::SENSORS,
    ContentSettingTypes::VR,
    ContentSettingTypes::AR,
    ContentSettingTypes::HAND_TRACKING,
];
/// Not simply allowed or blocked, but with details. The second one counts how often a question was
/// waved away; after a few times Chromium stops asking for a week.
const REMEMBERED_DETAILS: &[ContentSettingTypes] =
    &[ContentSettingTypes::GEOLOCATION_WITH_OPTIONS, ContentSettingTypes::PERMISSION_AUTOBLOCKER_DATA];

/// The questions of this page that the user has answered before.
fn remembered(context: &RequestContext, url: &str) -> Vec<ContentSettingTypes> {
    let origin = CefString::from(origin_of(url));
    let simple = REMEMBERED.iter().filter(|&&kind| {
        let value = context.content_setting(Some(&origin), Some(&origin), kind);
        let decided = value == ContentSettingValues::ALLOW || value == ContentSettingValues::BLOCK;
        decided && value != context.content_setting(None, None, kind)
    });
    let detailed = REMEMBERED_DETAILS.iter().filter(|&&kind| {
        let value = context.website_setting(Some(&origin), Some(&origin), kind);
        value.is_some_and(|value| {
            let same = context.website_setting(None, None, kind);
            value.get_type() != ValueType::NULL && same.is_none_or(|mut same| value.is_equal(Some(&mut same)) == 0)
        })
    });
    simple.chain(detailed).copied().collect()
}

pub fn any_remembered(context: &RequestContext, url: &str) -> bool {
    !remembered(context, url).is_empty()
}

/// Touches only what is set: Chromium ends the program for kinds that it lacks on this system.
pub fn reset(context: &RequestContext, url: &str) {
    let origin = CefString::from(origin_of(url));
    for kind in remembered(context, url) {
        context.set_website_setting(Some(&origin), Some(&origin), kind, None);
    }
}

// --- Browser callbacks ---

/// A page wants to open `url` in another program. One question at a time, or a page could flood the user.
pub fn ask_for_program(browser: &Browser, scheme: &str, url: String) {
    let asked = LIST.lock().unwrap().iter().any(|question| {
        question.browser == browser.identifier() && matches!(question.reply, Reply::Program(_))
    });
    if asked {
        return;
    }
    let page = browser.main_frame().map(|frame| CefString::from(&frame.url()).to_string()).unwrap_or_default();
    let page = if page.starts_with("http") { page } else { state::tr("Diese Seite", "This page").to_owned() };
    let wish = if state::locale() == "de" { format!("ein anderes Programm öffnen ({scheme}-Link)") } else { format!("open another program ({scheme} link)") };
    ask(browser, &page, None, wish, Reply::Program(url));
}

fn ask(browser: &Browser, origin: &str, keep: Option<RequestContext>, wish: String, reply: Reply) {
    let id = {
        let mut next = NEXT_ID.lock().unwrap();
        *next += 1;
        *next
    };
    let browser = browser.identifier();
    let origin = origin_of(origin).to_owned();
    LIST.lock().unwrap().push(Question { id, browser, origin, keep, wish, reply });
    shell::question_arrived(browser);
}

wrap_permission_handler! {
    pub struct PotooPermissionHandler;

    impl PermissionHandler {
        fn on_request_media_access_permission(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            requesting_origin: Option<&CefString>,
            requested_permissions: u32,
            callback: Option<&mut MediaAccessCallback>,
        ) -> ::std::os::raw::c_int {
            let (Some(browser), Some(origin), Some(callback)) = (browser, requesting_origin, callback) else { return 0 };
            if !shell::is_tab(browser) {
                return 0;
            }
            let origin = origin.to_string();
            let origin = origin_of(&origin);
            let page = browser.main_frame().map(|frame| CefString::from(&frame.url()).to_string()).unwrap_or_default();
            // Never for the screen, nor for something embedded: that could then also listen on other sites.
            let device = requested_permissions & !(CAMERA | MICROPHONE) == 0;
            let keep = browser
                .host()
                .and_then(|host| host.request_context())
                .filter(|_| device && origin.starts_with("http") && origin == origin_of(&page));
            if let Some(context) = &keep {
                let url = CefString::from(origin);
                let saved: Vec<_> = media_settings(requested_permissions)
                    .map(|kind| context.content_setting(Some(&url), Some(&url), kind))
                    .collect();
                if saved.contains(&ContentSettingValues::BLOCK) {
                    callback.cancel();
                    return 1;
                }
                if saved.iter().all(|value| *value == ContentSettingValues::ALLOW) {
                    callback.cont(requested_permissions);
                    return 1;
                }
            }
            let reply = Reply::Media { wanted: requested_permissions, callback: callback.clone() };
            ask(browser, origin, keep, describe_media(requested_permissions).into(), reply);
            1
        }

        fn on_show_permission_prompt(
            &self,
            browser: Option<&mut Browser>,
            prompt_id: u64,
            requesting_origin: Option<&CefString>,
            requested_permissions: u32,
            callback: Option<&mut PermissionPromptCallback>,
        ) -> ::std::os::raw::c_int {
            let (Some(browser), Some(origin), Some(callback)) = (browser, requesting_origin, callback) else { return 0 };
            // Games hide the mouse pointer this way. Escape always brings it back.
            if requested_permissions == sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_POINTER_LOCK as u32 {
                callback.cont(PermissionRequestResult::ACCEPT);
                return 1;
            }
            match describe_wish(requested_permissions).filter(|_| shell::is_tab(browser)) {
                Some(wish) => {
                    let reply = Reply::Prompt { id: prompt_id, callback: callback.clone() };
                    ask(browser, &origin.to_string(), None, wish, reply);
                }
                // Without an answer the page might wait forever.
                None => callback.cont(PermissionRequestResult::DISMISS),
            }
            1
        }

        fn on_dismiss_permission_prompt(
            &self,
            _browser: Option<&mut Browser>,
            prompt_id: u64,
            _result: PermissionRequestResult,
        ) {
            let gone: Vec<Question> = LIST
                .lock()
                .unwrap()
                .extract_if(.., |question| matches!(question.reply, Reply::Prompt { id, .. } if id == prompt_id))
                .collect();
            if !gone.is_empty() {
                shell::render();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origins() {
        assert_eq!(origin_of("https://a.example/x?y"), "https://a.example");
        assert_eq!(origin_of("https://a.example:8443"), "https://a.example:8443");
        assert_eq!(origin_of("https://a.example?b://c/"), "https://a.example");
    }

    #[test]
    fn names_every_wish_or_refuses() {
        use sys::cef_permission_request_types_t as Type;
        let (camera, microphone) = (Type::CEF_PERMISSION_TYPE_CAMERA_STREAM as u32, Type::CEF_PERMISSION_TYPE_MIC_STREAM as u32);
        assert_eq!(
            describe_wish(camera | microphone).as_deref(),
            Some("deine Kamera verwenden und dein Mikrofon verwenden")
        );
        assert_eq!(describe_wish(camera | 1 << 31), None);
        assert_eq!(describe_wish(0), None);
    }
}
