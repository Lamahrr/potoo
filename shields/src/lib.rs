//! Ad and tracker blocking for Potoo, built on Brave's adblock-rust engine.

pub mod cname;
pub mod lists;

use adblock::{
    Engine, FilterSet,
    lists::ParseOptions,
    request::Request,
    resources::{PermissionMask, Resource},
};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

const RESOURCES: &str = include_str!("../assets/resources.json");
const COSMETIC_JS: &str = include_str!("cosmetic.js");
const TRUSTED: PermissionMask = PermissionMask::from_bits(1);

/// What to do with one network request.
#[derive(Debug, PartialEq)]
pub enum Verdict {
    Allow,
    Block,
    /// Serve this harmless stand-in instead, so sites that check for the resource keep working.
    Replace {
        mime: String,
        body: Vec<u8>,
    },
    /// Load this URL instead (tracking parameters removed).
    Rewrite(String),
}

pub struct Shields {
    engine: Engine,
}

impl Shields {
    /// Compiles the given `(text, trusted)` lists.
    pub fn from_lists<'a>(lists: impl IntoIterator<Item = (&'a str, bool)>) -> Self {
        let mut set = FilterSet::new(false);
        for (text, trusted) in lists {
            let permissions = if trusted { TRUSTED } else { PermissionMask::default() };
            set.add_filter_list(text.to_owned(), ParseOptions { permissions, ..Default::default() });
        }
        Self::with_resources(Engine::new_with_filter_set(set))
    }

    /// Loads a compiled engine. `None` if it was written by an incompatible version.
    pub fn from_compiled(data: &[u8]) -> Option<Self> {
        let mut engine = Engine::default();
        engine.deserialize(data).ok()?;
        Some(Self::with_resources(engine))
    }

    fn with_resources(mut engine: Engine) -> Self {
        let resources: Vec<Resource> =
            serde_json::from_str(RESOURCES).expect("bundled resources are valid");
        engine.use_resources(resources);
        Self { engine }
    }

    pub fn compile(&self) -> Vec<u8> {
        self.engine.serialize()
    }

    /// Checks a request. `kind` uses the webRequest names ("script", "sub_frame", ...).
    pub fn check(&self, url: &str, source: &str, kind: &str, method: &str) -> Verdict {
        let Ok(request) = Request::new(url, source, kind, method) else {
            return Verdict::Allow;
        };
        let result = self.engine.check_network_request(&request);
        // Never block what the user navigated to, only clean up its URL.
        if kind != "main_frame" && result.should_block() {
            return match result.redirect.as_deref().and_then(parse_data_url) {
                Some((mime, body)) => Verdict::Replace { mime, body },
                None => Verdict::Block,
            };
        }
        match result.rewritten_url {
            Some(new) if new != url => Verdict::Rewrite(new),
            _ => Verdict::Allow,
        }
    }

    /// Checks a request whose host is only an alias of `alias`.
    pub fn check_alias(&self, url: &str, alias: &str, source: &str, kind: &str, method: &str) -> Verdict {
        let Some((before, _, after)) = cname::split_host(url) else { return Verdict::Allow };
        let verdict = self.check(&format!("{before}{alias}{after}"), source, kind, method);
        // uBlock looks at the bare host here, and its exceptions ("@@||alias.test/|") are written for that.
        let excepted = verdict != Verdict::Allow
            && Request::new(&format!("{before}{alias}/"), source, kind, method)
                .is_ok_and(|request| self.engine.check_network_request(&request).exception.is_some());
        if excepted { Verdict::Allow } else { verdict }
    }

    /// The scripts to run in a document before any of its own code.
    /// `None` for pages that are not http(s).
    pub fn document_script(&self, url: &str) -> Option<DocumentScript> {
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return None;
        }
        let found = self.engine.url_cosmetic_resources(url);
        let csp = Request::new(url, url, "document", "get")
            .ok()
            .and_then(|request| self.engine.get_csp_directives(&request));
        let procedural: Vec<serde_json::Value> = found
            .procedural_actions
            .iter()
            .filter_map(|filter| serde_json::from_str(filter).ok())
            .collect();
        let config = serde_json::json!({
            "hide": found.hide_selectors,
            "procedural": procedural,
            "generic": !found.generichide,
            "csp": csp,
        });
        // uBlock's scriptlets expect a `scriptletGlobals` object in scope.
        let scriptlets = if found.injected_script.is_empty() {
            String::new()
        } else {
            format!("(function(){{const scriptletGlobals={{}};\n{}\n}})();", found.injected_script)
        };
        Some(DocumentScript {
            scriptlets,
            cosmetic: format!("(lookup=>({COSMETIC_JS})({config},lookup))"),
            exceptions: found.exceptions,
        })
    }

    /// Generic hiding rules that apply to classes and ids seen on a page.
    pub fn generic_selectors(
        &self,
        classes: &[String],
        ids: &[String],
        exceptions: &HashSet<String>,
    ) -> Vec<String> {
        self.engine.hidden_class_id_selectors(classes, ids, exceptions)
    }
}

pub struct DocumentScript {
    /// Runs in the page's global scope. May be empty.
    pub scriptlets: String,
    /// Evaluates to a function. Call it with a native function
    /// `(classesJson, idsJson) => selectorsJson` that wraps [`Shields::generic_selectors`].
    pub cosmetic: String,
    /// Pass these to [`Shields::generic_selectors`].
    pub exceptions: HashSet<String>,
}

fn parse_data_url(url: &str) -> Option<(String, Vec<u8>)> {
    let (mime, body) = url.strip_prefix("data:")?.split_once(";base64,")?;
    Some((mime.to_owned(), BASE64_STANDARD.decode(body).ok()?))
}

pub(crate) fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let tmp = path.with_extension(format!("tmp{}", std::process::id()));
    fs::write(&tmp, data)?;
    fs::rename(tmp, path)
}

/// On-disk state: raw lists, the compiled engine and the user's own rules.
#[derive(Clone)]
pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub const MAX_AGE: Duration = Duration::from_secs(12 * 60 * 60);

    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    fn lists_dir(&self) -> PathBuf {
        self.dir.join("lists")
    }

    pub fn engine_path(&self) -> PathBuf {
        self.dir.join("engine.dat")
    }

    pub fn user_rules_path(&self) -> PathBuf {
        self.dir.join("my-rules.txt")
    }

    fn fixes_path(&self) -> PathBuf {
        self.dir.join("fixes-version")
    }

    /// Loads the compiled engine, if there is a usable one. One compiled before the current
    /// corrections is compiled again from the lists on disk, if they are there.
    pub fn load(&self) -> Option<Shields> {
        let current = fs::read_to_string(self.fixes_path()).is_ok_and(|version| version == lists::FIXES_VERSION);
        if !current && let Ok(shields) = self.rebuild() {
            return Some(shields);
        }
        Shields::from_compiled(&fs::read(self.engine_path()).ok()?)
    }

    pub fn is_stale(&self) -> bool {
        self.age().is_none_or(|age| age > Self::MAX_AGE)
    }

    /// Time since the last download of the lists.
    pub fn age(&self) -> Option<std::time::Duration> {
        let updated = fs::metadata(self.lists_dir().join(".updated")).and_then(|meta| meta.modified()).ok()?;
        SystemTime::now().duration_since(updated).ok()
    }

    /// Compiles the cached lists plus the user's rules and saves the result.
    pub fn rebuild(&self) -> io::Result<Shields> {
        let mut texts = Vec::new();
        for list in lists::all() {
            if let Ok(text) = fs::read_to_string(self.lists_dir().join(lists::file_name(list))) {
                texts.push((text, list.trusted));
            }
        }
        if texts.is_empty() {
            return Err(io::Error::new(io::ErrorKind::NotFound, "no filter lists downloaded yet"));
        }
        texts.push((lists::FIXES.to_owned(), true));
        if let Ok(text) = fs::read_to_string(self.user_rules_path()) {
            texts.push((text, true));
        }
        let shields =
            Shields::from_lists(texts.iter().map(|(text, trusted)| (text.as_str(), *trusted)));
        write_atomic(&self.engine_path(), &shields.compile())?;
        write_atomic(&self.fixes_path(), lists::FIXES_VERSION.as_bytes())?;
        Ok(shields)
    }

    /// Downloads fresh lists, then rebuilds.
    pub fn update(&self) -> io::Result<Shields> {
        let failed = lists::download(&self.lists_dir())?;
        let shields = self.rebuild()?;
        if failed.is_empty() {
            fs::write(self.lists_dir().join(".updated"), "")?;
        }
        Ok(shields)
    }
}
