//! Local-first storage (SQLite, bundled):
//!
//! * gist cache (metadata + file contents) scoped per GitHub account,
//! * a trigram FTS5 index over descriptions, filenames and cached contents,
//! * local-only organization data (collections, tags, favorites/pins),
//! * local-only usage + activity history,
//! * settings and sync bookkeeping (`kv`), ETag cache for conditional requests.
//!
//! Tokens are NEVER stored here — they live in Windows Credential Manager.

use crate::error::{AppError, AppResult};
use crate::github::models::{ApiGist, ApiHistoryEntry, ApiUser};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

const SCHEMA_VERSION: i64 = 3;
/// Upper bound for one persisted draft or workspace payload.
pub const MAX_DRAFT_BYTES: usize = 24 * 1024 * 1024;
pub const MAX_WORKSPACE_BYTES: usize = 2 * 1024 * 1024;
const PREVIEW_CHARS: usize = 1200;
const PREVIEW_LINES: usize = 14;

// ------------------------------------------------------------------ types

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Owner {
    pub login: String,
    pub avatar_url: String,
    pub html_url: String,
}

impl From<&ApiUser> for Owner {
    fn from(u: &ApiUser) -> Self {
        Owner { login: u.login.clone(), avatar_url: u.avatar_url.clone(), html_url: u.html_url.clone() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub filename: String,
    pub language: Option<String>,
    pub size: u64,
    pub raw_url: Option<String>,
    pub mime_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GistSummary {
    pub id: String,
    pub description: String,
    pub public: bool,
    pub created_at: String,
    pub updated_at: String,
    pub comments: u64,
    pub html_url: String,
    pub owner: Option<Owner>,
    pub files: Vec<FileMeta>,
    pub truncated: bool,
    pub is_mine: bool,
    pub is_starred: bool,
    pub favorite: bool,
    pub pinned_at: Option<String>,
    pub tags: Vec<String>,
    pub collection_ids: Vec<i64>,
    pub view_count: i64,
    pub copy_count: i64,
    pub last_viewed_at: Option<String>,
    pub last_copied_at: Option<String>,
    pub preview: Option<String>,
    pub content_cached: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GistFile {
    pub filename: String,
    pub language: Option<String>,
    pub size: u64,
    pub raw_url: Option<String>,
    pub mime_type: Option<String>,
    /// Complete content when known. `None` if it could not be loaded.
    pub content: Option<String>,
    /// The API truncated this file and the full text could not be fetched.
    pub truncated: bool,
    pub too_large: bool,
    /// Binary (non-UTF-8) content: cannot be shown, copied or edited as text.
    #[serde(default)]
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub version: String,
    pub committed_at: Option<String>,
    pub user: Option<Owner>,
    pub additions: u64,
    pub deletions: u64,
    pub total: u64,
}

impl From<&ApiHistoryEntry> for HistoryEntry {
    fn from(h: &ApiHistoryEntry) -> Self {
        let cs = h.change_status.as_ref();
        HistoryEntry {
            version: h.version.clone(),
            committed_at: h.committed_at.clone(),
            user: h.user.as_ref().map(Owner::from),
            additions: cs.and_then(|c| c.additions).unwrap_or(0),
            deletions: cs.and_then(|c| c.deletions).unwrap_or(0),
            total: cs.and_then(|c| c.total).unwrap_or(0),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ForkOf {
    pub id: String,
    pub html_url: Option<String>,
    pub owner: Option<Owner>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GistDetail {
    pub summary: GistSummary,
    pub files: Vec<GistFile>,
    pub history: Vec<HistoryEntry>,
    pub fork_of: Option<ForkOf>,
    pub forks_count: u64,
    /// True when served from the local cache because GitHub was unreachable.
    pub offline: bool,
    /// The cached contents are older than the latest known listing.
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SmartFilter {
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub starred: Option<bool>,
    #[serde(default)]
    pub min_files: Option<u32>,
    #[serde(default)]
    pub updated_within_days: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub color: String,
    pub icon: Option<String>,
    pub smart_filter: Option<SmartFilter>,
    pub created_at: String,
    pub gist_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    pub id: i64,
    pub kind: String,
    pub gist_id: Option<String>,
    pub title: String,
    pub detail: Option<String>,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContentHit {
    pub gist_id: String,
    pub filename: Option<String>,
    pub line: Option<u32>,
    pub text: Option<String>,
    /// 0-based character column of the match within the *full* line.
    #[serde(default)]
    pub column: Option<u32>,
    /// Match length in characters.
    #[serde(default)]
    pub length: Option<u32>,
    /// Character offset where `text` starts within the full line.
    #[serde(default)]
    pub text_offset: Option<u32>,
}

#[derive(Debug, Clone, Copy, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    /// Matches returned per gist (1 = legacy behavior).
    pub max_per_gist: usize,
    pub match_case: bool,
    pub whole_word: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub gists: i64,
    /// Gists whose current contents are cached and indexed.
    pub indexed: i64,
    /// Gists still waiting for their contents to be cached.
    pub pending: i64,
    /// Files that can't be indexed (too large / binary / incomplete).
    pub unindexable_files: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DraftRecord {
    pub id: String,
    pub gist_id: Option<String>,
    pub base_updated_at: Option<String>,
    pub payload: String,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DraftSaved {
    pub id: String,
    pub revision: i64,
    /// Time the write was committed to disk.
    pub saved_at: String,
    /// False when a newer revision was already stored (this write was stale).
    pub applied: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub gists: i64,
    pub files_cached: i64,
    pub content_bytes: i64,
    pub db_bytes: i64,
}

/// Local metadata backup format (export/restore). Never contains tokens.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetadataBackup {
    pub format: String,
    pub version: u32,
    pub exported_at: String,
    pub collections: Vec<BackupCollection>,
    pub tags: HashMap<String, Vec<String>>,
    pub favorites: Vec<BackupFavorite>,
    #[serde(default)]
    pub settings: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupCollection {
    pub name: String,
    pub color: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub smart_filter: Option<SmartFilter>,
    #[serde(default)]
    pub gist_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupFavorite {
    pub gist_id: String,
    pub pinned_at: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CachedPage {
    pub etag: String,
    pub ids: Vec<String>,
    pub next: Option<String>,
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

pub fn file_metas(g: &ApiGist) -> Vec<FileMeta> {
    g.files
        .iter()
        .map(|(name, f)| FileMeta {
            filename: if f.filename.is_empty() { name.clone() } else { f.filename.clone() },
            language: f.language.clone(),
            size: f.size,
            raw_url: f.raw_url.clone(),
            mime_type: f.mime_type.clone(),
        })
        .collect()
}

fn preview_of(content: &str) -> String {
    let mut out = String::new();
    for (i, line) in content.split_inclusive('\n').enumerate() {
        if i >= PREVIEW_LINES || out.len() + line.len() > PREVIEW_CHARS {
            break;
        }
        out.push_str(line);
    }
    if out.is_empty() {
        out = content.chars().take(PREVIEW_CHARS).collect();
    }
    out
}

fn fts_phrase(q: &str) -> String {
    format!("\"{}\"", q.replace('"', "\"\""))
}


/// Character-indexed matches of `needle` in `line`.
pub fn find_matches(line: &str, needle: &str, match_case: bool, whole_word: bool) -> Vec<(usize, usize)> {
    let hay: Vec<char> = line.chars().collect();
    let pat: Vec<char> = needle.chars().collect();
    if pat.is_empty() || pat.len() > hay.len() {
        return vec![];
    }
    let eq = |a: char, b: char| if match_case { a == b } else { a.to_lowercase().eq(b.to_lowercase()) };
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let mut out = Vec::new();
    let mut i = 0;
    while i + pat.len() <= hay.len() {
        if (0..pat.len()).all(|k| eq(hay[i + k], pat[k])) {
            let before_ok = i == 0 || !is_word(hay[i - 1]) || !is_word(pat[0]);
            let after = i + pat.len();
            let after_ok = after == hay.len() || !is_word(hay[after]) || !is_word(pat[pat.len() - 1]);
            if !whole_word || (before_ok && after_ok) {
                out.push((i, pat.len()));
                i += pat.len();
                continue;
            }
        }
        i += 1;
    }
    out
}

/// A display window of at most ~160 chars around a match: (text, start offset).
fn snippet(line: &str, col: usize, len: usize) -> (String, usize) {
    let chars: Vec<char> = line.chars().collect();
    let lead = chars.iter().take_while(|c| c.is_whitespace()).count();
    let start = if col > 60 { (col - 50).max(lead) } else { lead.min(col) };
    let end = (col + len + 100).min(chars.len()).max(start);
    (chars[start..end].iter().collect(), start)
}

// -------------------------------------------------------------------- db

pub struct Db {
    conn: Mutex<Connection>,
}

/// A comment title stored on this PC. `source`: "builtin" | "ai" | "user".
#[derive(Debug, Clone, PartialEq)]
pub struct StoredTitle {
    pub body_hash: String,
    pub title: String,
    pub source: String,
    pub model: Option<String>,
}

impl Db {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let conn = Connection::open(path)?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version >= 1 && version < SCHEMA_VERSION {
            Self::backup_before_migration(&conn, path, version)?;
        }
        Self::init(conn)
    }

    /// Writes a consistent copy of the database (`VACUUM INTO`, safe with WAL
    /// and concurrent readers) before a schema migration, and verifies it.
    /// The migration does not run if the backup can't be created.
    fn backup_before_migration(conn: &Connection, path: &Path, version: i64) -> AppResult<()> {
        let backup = path.with_file_name(format!(
            "{}.bak-v{version}",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("gistdock.db")
        ));
        if backup.exists() {
            return Ok(());
        }
        let target = backup.to_string_lossy().replace('\'', "''");
        conn.execute_batch(&format!("VACUUM INTO '{target}'"))
            .map_err(|e| AppError::Db(format!("could not back up the database before upgrading: {e}")))?;
        let check = Connection::open(&backup)?;
        let ok: String = check.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
        let v: i64 = check.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if ok != "ok" || v != version {
            drop(check);
            let _ = std::fs::remove_file(&backup);
            return Err(AppError::Db("the pre-upgrade database backup failed verification".into()));
        }
        Ok(())
    }

    /// Backup file path used before migrating from `version` (for tests/docs).
    pub fn backup_path(path: &Path, version: i64) -> std::path::PathBuf {
        path.with_file_name(format!(
            "{}.bak-v{version}",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("gistdock.db")
        ))
    }

    pub fn open_in_memory() -> AppResult<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> AppResult<Self> {
        conn.pragma_update(None, "journal_mode", "WAL").ok();
        // FULL: a committed transaction (e.g. a draft write reported as
        // "saved") survives power loss, not only an application crash.
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        let db = Db { conn: Mutex::new(conn) };
        db.migrate()?;
        Ok(db)
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        // A poisoned lock only means another thread panicked mid-query;
        // SQLite itself stays consistent, so keep going.
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn migrate(&self) -> AppResult<()> {
        self.migrate_to(SCHEMA_VERSION)
    }

    fn migrate_to(&self, target: i64) -> AppResult<()> {
        let conn = self.lock();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version < 1 {
            conn.execute_batch(
                r#"
                CREATE TABLE IF NOT EXISTS kv (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS gists (
                    account TEXT NOT NULL,
                    id TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    public INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL DEFAULT '',
                    comments INTEGER NOT NULL DEFAULT 0,
                    html_url TEXT NOT NULL DEFAULT '',
                    owner_json TEXT,
                    files_json TEXT NOT NULL DEFAULT '[]',
                    truncated INTEGER NOT NULL DEFAULT 0,
                    is_mine INTEGER NOT NULL DEFAULT 0,
                    is_starred INTEGER NOT NULL DEFAULT 0,
                    detail_updated_at TEXT,
                    detail_etag TEXT,
                    history_json TEXT,
                    fork_of_json TEXT,
                    forks_count INTEGER NOT NULL DEFAULT 0,
                    synced_at TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (account, id)
                );
                CREATE INDEX IF NOT EXISTS gists_updated ON gists(account, updated_at DESC);
                CREATE TABLE IF NOT EXISTS gist_files (
                    gist_id TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    content TEXT,
                    truncated INTEGER NOT NULL DEFAULT 0,
                    too_large INTEGER NOT NULL DEFAULT 0,
                    binary INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (gist_id, filename)
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS gist_fts USING fts5(
                    gist_id UNINDEXED, description, filenames, content,
                    tokenize = 'trigram'
                );
                CREATE TABLE IF NOT EXISTS http_cache (
                    url TEXT PRIMARY KEY,
                    etag TEXT NOT NULL,
                    ids_json TEXT NOT NULL DEFAULT '[]',
                    next_url TEXT,
                    fetched_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS collections (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    color TEXT NOT NULL DEFAULT 'blue',
                    icon TEXT,
                    smart_filter_json TEXT,
                    created_at TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS collection_gists (
                    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
                    gist_id TEXT NOT NULL,
                    added_at TEXT NOT NULL,
                    PRIMARY KEY (collection_id, gist_id)
                );
                CREATE TABLE IF NOT EXISTS tags (
                    gist_id TEXT NOT NULL,
                    tag TEXT NOT NULL,
                    PRIMARY KEY (gist_id, tag)
                );
                CREATE TABLE IF NOT EXISTS favorites (
                    gist_id TEXT PRIMARY KEY,
                    pinned_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS usage (
                    gist_id TEXT PRIMARY KEY,
                    view_count INTEGER NOT NULL DEFAULT 0,
                    copy_count INTEGER NOT NULL DEFAULT 0,
                    last_viewed_at TEXT,
                    last_copied_at TEXT
                );
                CREATE TABLE IF NOT EXISTS activity (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL,
                    gist_id TEXT,
                    title TEXT NOT NULL,
                    detail TEXT,
                    at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS activity_at ON activity(at DESC);
                "#,
            )?;
            conn.pragma_update(None, "user_version", 1)?;
        }
        if version < 2 && target >= 2 {
            // v2 is purely additive (new tables only), so the v1.0.0 app can
            // still open a v2 database: it skips its migration (user_version
            // >= 1) and never touches these tables.
            conn.execute_batch(
                r#"
                BEGIN;
                CREATE TABLE IF NOT EXISTS workspace (
                    account TEXT PRIMARY KEY,
                    json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS drafts (
                    id TEXT NOT NULL,
                    account TEXT NOT NULL,
                    gist_id TEXT,
                    base_updated_at TEXT,
                    payload TEXT NOT NULL,
                    revision INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (account, id)
                );
                PRAGMA user_version = 2;
                COMMIT;
                "#,
            )?;
        }
        if version < 3 && target >= 3 {
            // v3 (1.2.3) is additive too: local titles for GitHub gist comments.
            // Only titles are stored, never comment text; GitHub is never changed.
            // `body_hash` fingerprints the comment text the title was made from.
            conn.execute_batch(
                r#"
                BEGIN;
                CREATE TABLE IF NOT EXISTS comment_titles (
                    account TEXT NOT NULL,
                    comment_id INTEGER NOT NULL,
                    gist_id TEXT NOT NULL,
                    body_hash TEXT NOT NULL,
                    title TEXT NOT NULL,
                    source TEXT NOT NULL,
                    model TEXT,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (account, comment_id)
                );
                CREATE INDEX IF NOT EXISTS comment_titles_gist ON comment_titles(account, gist_id);
                PRAGMA user_version = 3;
                COMMIT;
                "#,
            )?;
        }
        Ok(())
    }

    // ---------------------------------------------------------- comment titles

    /// Stored titles of a gist's comments, by comment id.
    pub fn comment_titles(&self, account: &str, gist_id: &str) -> AppResult<std::collections::HashMap<u64, StoredTitle>> {
        let conn = self.lock();
        let mut stmt = conn.prepare_cached(
            "SELECT comment_id, body_hash, title, source, model FROM comment_titles WHERE account = ?1 AND gist_id = ?2",
        )?;
        let rows = stmt.query_map(params![account, gist_id], |r| {
            Ok((
                r.get::<_, i64>(0)? as u64,
                StoredTitle { body_hash: r.get(1)?, title: r.get(2)?, source: r.get(3)?, model: r.get(4)? },
            ))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn comment_title(&self, account: &str, comment_id: u64) -> AppResult<Option<StoredTitle>> {
        Ok(self
            .lock()
            .query_row(
                "SELECT body_hash, title, source, model FROM comment_titles WHERE account = ?1 AND comment_id = ?2",
                params![account, comment_id as i64],
                |r| Ok(StoredTitle { body_hash: r.get(0)?, title: r.get(1)?, source: r.get(2)?, model: r.get(3)? }),
            )
            .optional()?)
    }

    pub fn set_comment_title(&self, account: &str, gist_id: &str, comment_id: u64, t: &StoredTitle) -> AppResult<()> {
        self.lock().execute(
            r#"INSERT INTO comment_titles(account, comment_id, gist_id, body_hash, title, source, model, updated_at)
               VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
               ON CONFLICT(account, comment_id) DO UPDATE SET gist_id = excluded.gist_id, body_hash = excluded.body_hash,
                 title = excluded.title, source = excluded.source, model = excluded.model, updated_at = excluded.updated_at"#,
            params![account, comment_id as i64, gist_id, t.body_hash, t.title, t.source, t.model, now()],
        )?;
        Ok(())
    }

    /// Writes a generated title only if the stored row still describes the
    /// same comment text and is not the user's own title (a late result must
    /// never overwrite a rename or a newer edit). Returns whether it was stored.
    pub fn set_generated_title_if_current(&self, account: &str, gist_id: &str, comment_id: u64, t: &StoredTitle) -> AppResult<bool> {
        let n = self.lock().execute(
            r#"UPDATE comment_titles SET title = ?4, source = ?5, model = ?6, updated_at = ?7
               WHERE account = ?1 AND comment_id = ?2 AND gist_id = ?3 AND body_hash = ?8 AND source <> 'user'"#,
            params![account, comment_id as i64, gist_id, t.title, t.source, t.model, now(), t.body_hash],
        )?;
        Ok(n > 0)
    }

    pub fn delete_comment_title(&self, account: &str, comment_id: u64) -> AppResult<()> {
        self.lock().execute("DELETE FROM comment_titles WHERE account = ?1 AND comment_id = ?2", params![account, comment_id as i64])?;
        Ok(())
    }

    /// Forgets titles of the gist's comments that no longer exist on GitHub.
    pub fn prune_comment_titles(&self, account: &str, gist_id: &str, keep: &[u64]) -> AppResult<usize> {
        let stored = self.comment_titles(account, gist_id)?;
        let conn = self.lock();
        let mut n = 0;
        for id in stored.keys().filter(|id| !keep.contains(id)) {
            n += conn.execute("DELETE FROM comment_titles WHERE account = ?1 AND comment_id = ?2", params![account, *id as i64])?;
        }
        Ok(n)
    }

    pub fn schema_version(&self) -> AppResult<i64> {
        Ok(self.lock().query_row("PRAGMA user_version", [], |r| r.get(0))?)
    }

    // ---------------------------------------------------- workspace/drafts

    pub fn get_workspace(&self, account: &str) -> AppResult<Option<String>> {
        Ok(self
            .lock()
            .query_row("SELECT json FROM workspace WHERE account = ?1", [account], |r| r.get(0))
            .optional()?)
    }

    pub fn save_workspace(&self, account: &str, json: &str) -> AppResult<()> {
        if json.len() > MAX_WORKSPACE_BYTES {
            return Err(AppError::Validation("Workspace state is too large to save.".into()));
        }
        serde_json::from_str::<serde_json::Value>(json)?;
        self.lock().execute(
            "INSERT INTO workspace(account, json, updated_at) VALUES(?1, ?2, ?3)
             ON CONFLICT(account) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at",
            params![account, json, now()],
        )?;
        Ok(())
    }

    /// Persists a draft. Writes are ordered by `revision`: an older revision
    /// never overwrites a newer one. Returns only after the commit.
    pub fn save_draft(
        &self,
        account: &str,
        id: &str,
        gist_id: Option<&str>,
        base_updated_at: Option<&str>,
        payload: &str,
        revision: i64,
    ) -> AppResult<DraftSaved> {
        if payload.len() > MAX_DRAFT_BYTES {
            return Err(AppError::TooLarge("This draft is too large to save locally (over 24 MB).".into()));
        }
        if id.is_empty() || id.len() > 100 {
            return Err(AppError::Validation("invalid draft id".into()));
        }
        serde_json::from_str::<serde_json::Value>(payload)?;
        let ts = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let conn = self.lock();
        let n = conn.execute(
            "INSERT INTO drafts(id, account, gist_id, base_updated_at, payload, revision, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(account, id) DO UPDATE SET
               gist_id = excluded.gist_id, base_updated_at = excluded.base_updated_at,
               payload = excluded.payload, revision = excluded.revision, updated_at = excluded.updated_at
             WHERE excluded.revision >= drafts.revision",
            params![id, account, gist_id, base_updated_at, payload, revision, ts],
        )?;
        Ok(DraftSaved { id: id.to_string(), revision, saved_at: ts, applied: n > 0 })
    }

    pub fn list_drafts(&self, account: &str) -> AppResult<Vec<DraftRecord>> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT id, gist_id, base_updated_at, payload, revision, updated_at FROM drafts WHERE account = ?1 ORDER BY updated_at",
        )?;
        let rows = stmt
            .query_map([account], |r| {
                Ok(DraftRecord {
                    id: r.get(0)?,
                    gist_id: r.get(1)?,
                    base_updated_at: r.get(2)?,
                    payload: r.get(3)?,
                    revision: r.get(4)?,
                    updated_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Deletes a draft. With `max_revision`, only deletes if no newer revision
    /// was written in the meantime (so a save racing with typing keeps edits).
    pub fn delete_draft(&self, account: &str, id: &str, max_revision: Option<i64>) -> AppResult<bool> {
        let n = match max_revision {
            Some(r) => self.lock().execute(
                "DELETE FROM drafts WHERE account = ?1 AND id = ?2 AND revision <= ?3",
                params![account, id, r],
            )?,
            None => self.lock().execute("DELETE FROM drafts WHERE account = ?1 AND id = ?2", params![account, id])?,
        };
        Ok(n > 0)
    }

    pub fn delete_all_drafts(&self, account: &str) -> AppResult<usize> {
        Ok(self.lock().execute("DELETE FROM drafts WHERE account = ?1", [account])?)
    }

    /// (drafts of this account, drafts of other accounts)
    pub fn draft_counts(&self, account: &str) -> AppResult<(i64, i64)> {
        let conn = self.lock();
        let mine: i64 = conn.query_row("SELECT COUNT(*) FROM drafts WHERE account = ?1", [account], |r| r.get(0))?;
        let other: i64 = conn.query_row("SELECT COUNT(*) FROM drafts WHERE account != ?1", [account], |r| r.get(0))?;
        Ok((mine, other))
    }

    // -------------------------------------------------------------- kv

    pub fn kv_get(&self, key: &str) -> AppResult<Option<String>> {
        Ok(self
            .lock()
            .query_row("SELECT value FROM kv WHERE key = ?1", [key], |r| r.get(0))
            .optional()?)
    }

    pub fn kv_set(&self, key: &str, value: &str) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn kv_delete(&self, key: &str) -> AppResult<()> {
        self.lock().execute("DELETE FROM kv WHERE key = ?1", [key])?;
        Ok(())
    }

    // ------------------------------------------------------- http cache

    /// Returns the cached (etag, item ids, next page url) of a listing page.
    pub fn etag_for(&self, url: &str) -> AppResult<Option<CachedPage>> {
        let row: Option<(String, String, Option<String>)> = self
            .lock()
            .query_row("SELECT etag, ids_json, next_url FROM http_cache WHERE url = ?1", [url], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?;
        Ok(row.map(|(etag, ids, next)| CachedPage { etag, ids: serde_json::from_str(&ids).unwrap_or_default(), next }))
    }

    pub fn set_etag(&self, url: &str, etag: &str, ids: &[String], next: Option<&str>) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO http_cache(url, etag, ids_json, next_url, fetched_at) VALUES(?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(url) DO UPDATE SET etag = excluded.etag, ids_json = excluded.ids_json,
                next_url = excluded.next_url, fetched_at = excluded.fetched_at",
            params![url, etag, serde_json::to_string(ids)?, next, now()],
        )?;
        Ok(())
    }

    // ------------------------------------------------------------ gists

    /// How many of `gists` are new to the cache or changed on GitHub since they
    /// were cached (by `updated_at`). A re-downloaded but unchanged listing page
    /// counts zero, so hourly reconciliations don't report phantom changes.
    pub fn count_changed(&self, account: &str, gists: &[ApiGist]) -> AppResult<u32> {
        let conn = self.lock();
        let mut stmt = conn.prepare_cached("SELECT updated_at FROM gists WHERE account = ?1 AND id = ?2")?;
        let mut n = 0;
        for g in gists {
            let cached: Option<String> = stmt.query_row(params![account, g.id], |r| r.get(0)).optional()?;
            if cached.as_deref() != Some(g.updated_at.as_str()) {
                n += 1;
            }
        }
        Ok(n)
    }

    /// Inserts or updates listing metadata. Does not touch cached contents
    /// unless the gist changed (then the stale detail marker stays until the
    /// next detail fetch, which compares `detail_updated_at`).
    pub fn upsert_gists(&self, account: &str, gists: &[ApiGist], mine: Option<bool>, starred: Option<bool>) -> AppResult<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let ts = now();
        for g in gists {
            let files = file_metas(g);
            let owner = g.owner.as_ref().map(Owner::from);
            let is_mine_val = mine.map(|m| m as i64);
            let is_starred_val = starred.map(|s| s as i64);
            tx.execute(
                r#"INSERT INTO gists(account, id, description, public, created_at, updated_at, comments, html_url,
                                     owner_json, files_json, truncated, is_mine, is_starred, synced_at)
                   VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, COALESCE(?12, 0), COALESCE(?13, 0), ?14)
                   ON CONFLICT(account, id) DO UPDATE SET
                     description = excluded.description, public = excluded.public, created_at = excluded.created_at,
                     updated_at = excluded.updated_at, comments = excluded.comments, html_url = excluded.html_url,
                     owner_json = excluded.owner_json, files_json = excluded.files_json, truncated = excluded.truncated,
                     is_mine = COALESCE(?12, gists.is_mine), is_starred = COALESCE(?13, gists.is_starred),
                     synced_at = excluded.synced_at"#,
                params![
                    account,
                    g.id,
                    g.description.clone().unwrap_or_default(),
                    g.public as i64,
                    g.created_at,
                    g.updated_at,
                    g.comments as i64,
                    g.html_url,
                    owner.map(|o| serde_json::to_string(&o).unwrap_or_default()),
                    serde_json::to_string(&files)?,
                    g.truncated as i64,
                    is_mine_val,
                    is_starred_val,
                    ts,
                ],
            )?;
            let filenames: Vec<&str> = files.iter().map(|f| f.filename.as_str()).collect();
            Self::update_fts_meta(&tx, &g.id, g.description.as_deref().unwrap_or(""), &filenames.join(" "))?;
        }
        tx.commit()?;
        Ok(())
    }

    fn update_fts_meta(conn: &Connection, id: &str, description: &str, filenames: &str) -> AppResult<()> {
        let existing: Option<String> = conn
            .query_row("SELECT content FROM gist_fts WHERE gist_id = ?1", [id], |r| r.get(0))
            .optional()?;
        conn.execute("DELETE FROM gist_fts WHERE gist_id = ?1", [id])?;
        conn.execute(
            "INSERT INTO gist_fts(gist_id, description, filenames, content) VALUES(?1, ?2, ?3, ?4)",
            params![id, description, filenames, existing.unwrap_or_default()],
        )?;
        Ok(())
    }

    /// Stores a full single-gist response (metadata + complete contents).
    /// `files` must already contain complete contents (truncation resolved).
    pub fn store_detail(
        &self,
        account: &str,
        g: &ApiGist,
        files: &[GistFile],
        etag: Option<&str>,
        is_mine: bool,
    ) -> AppResult<()> {
        self.upsert_gists(account, std::slice::from_ref(g), Some(is_mine), None)?;
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM gist_files WHERE gist_id = ?1", [&g.id])?;
        let mut all_content = String::new();
        for f in files {
            tx.execute(
                "INSERT INTO gist_files(gist_id, filename, content, truncated, too_large, binary) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![g.id, f.filename, f.content, f.truncated as i64, f.too_large as i64, f.binary as i64],
            )?;
            if let Some(c) = &f.content {
                // Index at most 512 KB per file to keep the FTS index small.
                let cut = c.char_indices().nth(512 * 1024).map(|(i, _)| i).unwrap_or(c.len());
                all_content.push_str(&c[..cut]);
                all_content.push('\n');
            }
        }
        let history: Vec<HistoryEntry> = g.history.as_deref().unwrap_or(&[]).iter().map(HistoryEntry::from).collect();
        let fork_of = g.fork_of.as_ref().map(|f| ForkOf {
            id: f.id.clone(),
            html_url: f.html_url.clone(),
            owner: f.owner.as_ref().map(Owner::from),
        });
        tx.execute(
            "UPDATE gists SET detail_updated_at = ?3, detail_etag = ?4, history_json = ?5, fork_of_json = ?6, forks_count = ?7
             WHERE account = ?1 AND id = ?2",
            params![
                account,
                g.id,
                g.updated_at,
                etag,
                serde_json::to_string(&history)?,
                fork_of.map(|f| serde_json::to_string(&f).unwrap_or_default()),
                g.forks.as_ref().map(|f| f.len() as i64).unwrap_or(0),
            ],
        )?;
        let filenames: Vec<&str> = files.iter().map(|f| f.filename.as_str()).collect();
        tx.execute("DELETE FROM gist_fts WHERE gist_id = ?1", [&g.id])?;
        tx.execute(
            "INSERT INTO gist_fts(gist_id, description, filenames, content) VALUES(?1, ?2, ?3, ?4)",
            params![g.id, g.description.clone().unwrap_or_default(), filenames.join(" "), all_content],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn detail_marker(&self, account: &str, id: &str) -> AppResult<Option<(Option<String>, Option<String>, String)>> {
        Ok(self
            .lock()
            .query_row(
                "SELECT detail_updated_at, detail_etag, updated_at FROM gists WHERE account = ?1 AND id = ?2",
                params![account, id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?)
    }

    /// Marks the cached detail as current (after a 304 on the detail request).
    pub fn touch_detail(&self, account: &str, id: &str) -> AppResult<()> {
        self.lock().execute(
            "UPDATE gists SET detail_updated_at = updated_at WHERE account = ?1 AND id = ?2 AND detail_updated_at IS NOT NULL",
            params![account, id],
        )?;
        Ok(())
    }

    /// Ids whose cached contents are missing or older than the listing.
    pub fn gists_needing_content(&self, account: &str, limit: usize) -> AppResult<Vec<String>> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT id FROM gists WHERE account = ?1 AND (detail_updated_at IS NULL OR detail_updated_at != updated_at)
             ORDER BY updated_at DESC LIMIT ?2",
        )?;
        let ids = stmt
            .query_map(params![account, limit as i64], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(ids)
    }

    pub fn mark_starred(&self, account: &str, id: &str, starred: bool) -> AppResult<()> {
        self.lock().execute(
            "UPDATE gists SET is_starred = ?3, synced_at = ?4 WHERE account = ?1 AND id = ?2",
            params![account, id, starred as i64, now()],
        )?;
        Ok(())
    }

    /// After a full starred sync: clear the flag on gists not in `ids`, and drop
    /// cached gists that are neither mine nor starred anymore.
    /// Rows touched at/after `started` (e.g. starred in the app mid-sync) are kept.
    pub fn reconcile_starred(&self, account: &str, ids: &HashSet<String>, started: &str) -> AppResult<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let current: Vec<String> = {
            let mut stmt = tx.prepare("SELECT id FROM gists WHERE account = ?1 AND is_starred = 1 AND synced_at < ?2")?;
            let rows = stmt.query_map(params![account, started], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
            rows
        };
        for id in current.iter().filter(|id| !ids.contains(*id)) {
            tx.execute("UPDATE gists SET is_starred = 0 WHERE account = ?1 AND id = ?2", params![account, id])?;
        }
        for id in ids {
            tx.execute("UPDATE gists SET is_starred = 1 WHERE account = ?1 AND id = ?2", params![account, id])?;
        }
        tx.commit()?;
        drop(conn);
        self.prune_orphans(account)
    }

    /// After a full listing of my gists: remove those that no longer exist.
    /// Returns (id, description) of removed gists.
    /// Gists written at/after `started` (created/forked in the app while the
    /// listing was being paginated) are never treated as deleted.
    pub fn reconcile_mine(&self, account: &str, ids: &HashSet<String>, started: &str) -> AppResult<Vec<(String, String)>> {
        let mut removed = Vec::new();
        {
            let mut conn = self.lock();
            let tx = conn.transaction()?;
            let current: Vec<(String, String)> = {
                let mut stmt = tx.prepare("SELECT id, description FROM gists WHERE account = ?1 AND is_mine = 1 AND synced_at < ?2")?;
                let rows = stmt
                    .query_map(params![account, started], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
                    .collect::<Result<Vec<_>, _>>()?;
                rows
            };
            for (id, desc) in current.into_iter().filter(|(id, _)| !ids.contains(id)) {
                tx.execute("UPDATE gists SET is_mine = 0 WHERE account = ?1 AND id = ?2", params![account, id])?;
                removed.push((id, desc));
            }
            tx.commit()?;
        }
        self.prune_orphans(account)?;
        Ok(removed)
    }

    fn prune_orphans(&self, account: &str) -> AppResult<()> {
        let conn = self.lock();
        let orphans: Vec<String> = {
            let mut stmt = conn.prepare("SELECT id FROM gists WHERE account = ?1 AND is_mine = 0 AND is_starred = 0")?;
            let rows = stmt.query_map([account], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
            rows
        };
        for id in orphans {
            Self::delete_gist_rows(&conn, account, &id)?;
        }
        Ok(())
    }

    fn delete_gist_rows(conn: &Connection, account: &str, id: &str) -> AppResult<()> {
        conn.execute("DELETE FROM gists WHERE account = ?1 AND id = ?2", params![account, id])?;
        let still_used: bool = conn
            .query_row("SELECT EXISTS(SELECT 1 FROM gists WHERE id = ?1)", [id], |r| r.get(0))?;
        if !still_used {
            conn.execute("DELETE FROM gist_files WHERE gist_id = ?1", [id])?;
            conn.execute("DELETE FROM gist_fts WHERE gist_id = ?1", [id])?;
        }
        Ok(())
    }

    /// Drops cached rows for a gist (e.g. GitHub returned 404) but keeps local
    /// metadata (tags, collections, favorites) in case the 404 was transient.
    pub fn drop_cached_gist(&self, account: &str, id: &str) -> AppResult<()> {
        let conn = self.lock();
        Self::delete_gist_rows(&conn, account, id)
    }

    /// Removes a gist from the cache (after deletion). Local metadata such as
    /// collection membership is removed too since the id is gone for good.
    pub fn remove_gist(&self, account: &str, id: &str) -> AppResult<()> {
        let conn = self.lock();
        Self::delete_gist_rows(&conn, account, id)?;
        conn.execute("DELETE FROM collection_gists WHERE gist_id = ?1", [id])?;
        conn.execute("DELETE FROM tags WHERE gist_id = ?1", [id])?;
        conn.execute("DELETE FROM favorites WHERE gist_id = ?1", [id])?;
        conn.execute("DELETE FROM usage WHERE gist_id = ?1", [id])?;
        Ok(())
    }

    pub fn list_summaries(&self, account: &str) -> AppResult<Vec<GistSummary>> {
        let conn = self.lock();
        let tags = Self::all_tags_map(&conn)?;
        let cols = Self::all_collection_map(&conn)?;
        let mut stmt = conn.prepare(
            r#"SELECT g.id, g.description, g.public, g.created_at, g.updated_at, g.comments, g.html_url,
                      g.owner_json, g.files_json, g.truncated, g.is_mine, g.is_starred,
                      f.pinned_at, u.view_count, u.copy_count, u.last_viewed_at, u.last_copied_at,
                      (SELECT substr(content, 1, 2000) FROM gist_files gf WHERE gf.gist_id = g.id AND gf.content IS NOT NULL ORDER BY gf.filename LIMIT 1),
                      g.detail_updated_at IS NOT NULL
               FROM gists g
               LEFT JOIN favorites f ON f.gist_id = g.id
               LEFT JOIN usage u ON u.gist_id = g.id
               WHERE g.account = ?1
               ORDER BY g.updated_at DESC"#,
        )?;
        let rows = stmt.query_map([account], |r| {
            let id: String = r.get(0)?;
            let owner_json: Option<String> = r.get(7)?;
            let files_json: String = r.get(8)?;
            let pinned_at: Option<String> = r.get(12)?;
            let preview: Option<String> = r.get(17)?;
            Ok(GistSummary {
                description: r.get(1)?,
                public: r.get::<_, i64>(2)? != 0,
                created_at: r.get(3)?,
                updated_at: r.get(4)?,
                comments: r.get::<_, i64>(5)? as u64,
                html_url: r.get(6)?,
                owner: owner_json.and_then(|j| serde_json::from_str(&j).ok()),
                files: serde_json::from_str(&files_json).unwrap_or_default(),
                truncated: r.get::<_, i64>(9)? != 0,
                is_mine: r.get::<_, i64>(10)? != 0,
                is_starred: r.get::<_, i64>(11)? != 0,
                favorite: pinned_at.is_some(),
                pinned_at,
                tags: tags.get(&id).cloned().unwrap_or_default(),
                collection_ids: cols.get(&id).cloned().unwrap_or_default(),
                view_count: r.get::<_, Option<i64>>(13)?.unwrap_or(0),
                copy_count: r.get::<_, Option<i64>>(14)?.unwrap_or(0),
                last_viewed_at: r.get(15)?,
                last_copied_at: r.get(16)?,
                preview: preview.map(|p| preview_of(&p)),
                content_cached: r.get::<_, i64>(18)? != 0,
                id,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn summary(&self, account: &str, id: &str) -> AppResult<Option<GistSummary>> {
        // The list query is cheap; reuse it to keep one mapping implementation.
        Ok(self.list_summaries(account)?.into_iter().find(|g| g.id == id))
    }

    pub fn cached_detail(&self, account: &str, id: &str) -> AppResult<Option<GistDetail>> {
        let Some(summary) = self.summary(account, id)? else { return Ok(None) };
        let conn = self.lock();
        let (history_json, fork_json, forks_count, has_detail, stale): (Option<String>, Option<String>, i64, bool, bool) =
            conn.query_row(
                "SELECT history_json, fork_of_json, forks_count, detail_updated_at IS NOT NULL,
                        detail_updated_at IS NULL OR detail_updated_at != updated_at
                 FROM gists WHERE account = ?1 AND id = ?2",
                params![account, id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )?;
        let mut contents: HashMap<String, (Option<String>, bool, bool, bool)> = HashMap::new();
        {
            let mut stmt = conn.prepare("SELECT filename, content, truncated, too_large, binary FROM gist_files WHERE gist_id = ?1")?;
            let rows = stmt.query_map([id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, i64>(2)? != 0,
                    r.get::<_, i64>(3)? != 0,
                    r.get::<_, i64>(4)? != 0,
                ))
            })?;
            for row in rows {
                let (name, c, t, tl, b) = row?;
                contents.insert(name, (c, t, tl, b));
            }
        }
        if !has_detail && contents.is_empty() {
            return Ok(None);
        }
        let files = summary
            .files
            .iter()
            .map(|m| {
                let (content, truncated, too_large, binary) = contents.remove(&m.filename).unwrap_or((None, false, false, false));
                GistFile {
                    filename: m.filename.clone(),
                    language: m.language.clone(),
                    size: m.size,
                    raw_url: m.raw_url.clone(),
                    mime_type: m.mime_type.clone(),
                    content,
                    truncated,
                    too_large,
                    binary,
                }
            })
            .collect();
        Ok(Some(GistDetail {
            summary,
            files,
            history: history_json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default(),
            fork_of: fork_json.and_then(|j| serde_json::from_str(&j).ok()),
            forks_count: forks_count as u64,
            offline: false,
            stale,
        }))
    }

    /// Full-text search over cached content. Queries of 3+ characters use the
    /// trigram FTS index (substring semantics, case-insensitive).
    pub fn search_content(&self, account: &str, query: &str, limit: usize) -> AppResult<Vec<ContentHit>> {
        self.search_content_ex(account, query, limit, SearchOptions { max_per_gist: 1, ..Default::default() }, 500)
    }

    /// Multi-match content search. Candidates come from the trigram index
    /// (case-insensitive substring); `match_case` / `whole_word` are applied
    /// while scanning lines. Returns up to `max_per_gist` hits per gist and at
    /// most `max_total` hits overall. Gists that match only by description or
    /// filename are returned with an empty hit (no line).
    pub fn search_content_ex(
        &self,
        account: &str,
        query: &str,
        limit: usize,
        opts: SearchOptions,
        max_total: usize,
    ) -> AppResult<Vec<ContentHit>> {
        let q = query.trim();
        if q.chars().count() < 3 {
            return Ok(vec![]);
        }
        if opts.max_per_gist > 1 || opts.match_case || opts.whole_word {
            return self.search_multi(account, q, limit, opts, max_total);
        }
        let conn = self.lock();
        let ids: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT f.gist_id FROM gist_fts f JOIN gists g ON g.id = f.gist_id AND g.account = ?1
                 WHERE gist_fts MATCH ?2 LIMIT ?3",
            )?;
            let rows = stmt
                .query_map(params![account, fts_phrase(q), limit as i64], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            rows
        };
        let needle = q.to_lowercase();
        let mut hits = Vec::with_capacity(ids.len());
        let mut stmt = conn.prepare("SELECT filename, content FROM gist_files WHERE gist_id = ?1 AND content IS NOT NULL ORDER BY filename")?;
        for id in ids {
            let mut hit = ContentHit { gist_id: id.clone(), filename: None, line: None, text: None, column: None, length: None, text_offset: None };
            let rows = stmt.query_map([&id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            'files: for row in rows {
                let (filename, content) = row?;
                for (i, line) in content.lines().enumerate() {
                    if line.to_lowercase().contains(&needle) {
                        hit.filename = Some(filename);
                        hit.line = Some(i as u32 + 1);
                        hit.text = Some(line.trim().chars().take(160).collect());
                        break 'files;
                    }
                }
            }
            hits.push(hit);
        }
        Ok(hits)
    }

    fn search_multi(&self, account: &str, q: &str, limit: usize, opts: SearchOptions, max_total: usize) -> AppResult<Vec<ContentHit>> {
        let conn = self.lock();
        let ids: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT f.gist_id FROM gist_fts f JOIN gists g ON g.id = f.gist_id AND g.account = ?1
                 WHERE gist_fts MATCH ?2 LIMIT ?3",
            )?;
            let rows = stmt
                .query_map(params![account, fts_phrase(q), limit as i64], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            rows
        };
        let per = opts.max_per_gist.max(1);
        let mut hits = Vec::new();
        let mut stmt = conn.prepare("SELECT filename, content FROM gist_files WHERE gist_id = ?1 AND content IS NOT NULL ORDER BY filename")?;
        for id in ids {
            if hits.len() >= max_total {
                break;
            }
            let mut found = 0usize;
            let rows = stmt.query_map([&id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            'files: for row in rows {
                let (filename, content) = row?;
                for (i, line) in content.lines().enumerate() {
                    for (col, len) in find_matches(line, q, opts.match_case, opts.whole_word) {
                        let (text, offset) = snippet(line, col, len);
                        hits.push(ContentHit {
                            gist_id: id.clone(),
                            filename: Some(filename.clone()),
                            line: Some(i as u32 + 1),
                            text: Some(text),
                            column: Some(col as u32),
                            length: Some(len as u32),
                            text_offset: Some(offset as u32),
                        });
                        found += 1;
                        if found >= per || hits.len() >= max_total {
                            break 'files;
                        }
                    }
                }
            }
            if found == 0 && !opts.match_case && !opts.whole_word {
                // Matched description/filenames only.
                hits.push(ContentHit { gist_id: id, filename: None, line: None, text: None, column: None, length: None, text_offset: None });
            }
        }
        Ok(hits)
    }

    /// How much of the account's gists is covered by the local content index.
    pub fn index_stats(&self, account: &str) -> AppResult<IndexStats> {
        let conn = self.lock();
        let (gists, indexed): (i64, i64) = conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(detail_updated_at IS NOT NULL AND detail_updated_at = updated_at), 0)
             FROM gists WHERE account = ?1",
            [account],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let unindexable: i64 = conn.query_row(
            "SELECT COUNT(*) FROM gist_files f JOIN gists g ON g.id = f.gist_id AND g.account = ?1
             WHERE f.content IS NULL OR f.truncated = 1 OR f.too_large = 1 OR f.binary = 1",
            [account],
            |r| r.get(0),
        )?;
        Ok(IndexStats { gists, indexed, pending: gists - indexed, unindexable_files: unindexable })
    }

    pub fn cache_stats(&self, account: Option<&str>) -> AppResult<CacheStats> {
        let conn = self.lock();
        let gists: i64 = match account {
            Some(a) => conn.query_row("SELECT COUNT(*) FROM gists WHERE account = ?1", [a], |r| r.get(0))?,
            None => conn.query_row("SELECT COUNT(*) FROM gists", [], |r| r.get(0))?,
        };
        let (files_cached, content_bytes): (i64, i64) = conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(LENGTH(CAST(content AS BLOB))), 0) FROM gist_files WHERE content IS NOT NULL",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let page_count: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0))?;
        let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0))?;
        Ok(CacheStats { gists, files_cached, content_bytes, db_bytes: page_count * page_size })
    }

    /// Drops cached GitHub data (not local metadata, settings or activity).
    pub fn clear_cache(&self) -> AppResult<()> {
        let conn = self.lock();
        conn.execute_batch(
            "DELETE FROM gists; DELETE FROM gist_files; DELETE FROM gist_fts; DELETE FROM http_cache;
             DELETE FROM kv WHERE key LIKE 'sync.%';",
        )?;
        conn.execute_batch("VACUUM;").ok();
        Ok(())
    }

    // ------------------------------------------------------ local meta

    fn all_tags_map(conn: &Connection) -> AppResult<HashMap<String, Vec<String>>> {
        let mut map: HashMap<String, Vec<String>> = HashMap::new();
        let mut stmt = conn.prepare("SELECT gist_id, tag FROM tags ORDER BY tag COLLATE NOCASE")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (id, tag) = row?;
            map.entry(id).or_default().push(tag);
        }
        Ok(map)
    }

    fn all_collection_map(conn: &Connection) -> AppResult<HashMap<String, Vec<i64>>> {
        let mut map: HashMap<String, Vec<i64>> = HashMap::new();
        let mut stmt = conn.prepare("SELECT gist_id, collection_id FROM collection_gists")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        for row in rows {
            let (id, c) = row?;
            map.entry(id).or_default().push(c);
        }
        Ok(map)
    }

    pub fn set_tags(&self, gist_id: &str, tags: &[String]) -> AppResult<Vec<String>> {
        let mut clean: Vec<String> = tags
            .iter()
            .map(|t| t.trim().trim_start_matches('#').to_string())
            .filter(|t| !t.is_empty() && t.len() <= 50)
            .collect();
        clean.sort_by_key(|t| t.to_lowercase());
        clean.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM tags WHERE gist_id = ?1", [gist_id])?;
        for t in &clean {
            tx.execute("INSERT INTO tags(gist_id, tag) VALUES(?1, ?2)", params![gist_id, t])?;
        }
        tx.commit()?;
        Ok(clean)
    }

    pub fn all_tags(&self) -> AppResult<Vec<(String, i64)>> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT tag, COUNT(*) FROM tags GROUP BY tag COLLATE NOCASE ORDER BY tag COLLATE NOCASE")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn set_favorite(&self, gist_id: &str, favorite: bool) -> AppResult<()> {
        let conn = self.lock();
        if favorite {
            conn.execute(
                "INSERT INTO favorites(gist_id, pinned_at) VALUES(?1, ?2) ON CONFLICT(gist_id) DO NOTHING",
                params![gist_id, now()],
            )?;
        } else {
            conn.execute("DELETE FROM favorites WHERE gist_id = ?1", [gist_id])?;
        }
        Ok(())
    }

    pub fn list_collections(&self) -> AppResult<Vec<Collection>> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT c.id, c.name, c.color, c.icon, c.smart_filter_json, c.created_at,
                    (SELECT COUNT(*) FROM collection_gists cg WHERE cg.collection_id = c.id)
             FROM collections c ORDER BY c.sort_order, c.name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let sf: Option<String> = r.get(4)?;
                Ok(Collection {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                    icon: r.get(3)?,
                    smart_filter: sf.and_then(|s| serde_json::from_str(&s).ok()),
                    created_at: r.get(5)?,
                    gist_count: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn create_collection(&self, name: &str, color: &str, icon: Option<&str>, smart: Option<&SmartFilter>) -> AppResult<i64> {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::Validation("Collection name cannot be empty.".into()));
        }
        let conn = self.lock();
        conn.execute(
            "INSERT INTO collections(name, color, icon, smart_filter_json, created_at, sort_order)
             VALUES(?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM collections))",
            params![name, color, icon, smart.map(|s| serde_json::to_string(s).unwrap_or_default()), now()],
        )?;
        Ok(conn.last_insert_rowid())
    }

    pub fn update_collection(&self, id: i64, name: &str, color: &str, icon: Option<&str>, smart: Option<&SmartFilter>) -> AppResult<()> {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::Validation("Collection name cannot be empty.".into()));
        }
        let n = self.lock().execute(
            "UPDATE collections SET name = ?2, color = ?3, icon = ?4, smart_filter_json = ?5 WHERE id = ?1",
            params![id, name, color, icon, smart.map(|s| serde_json::to_string(s).unwrap_or_default())],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("collection".into()));
        }
        Ok(())
    }

    pub fn delete_collection(&self, id: i64) -> AppResult<()> {
        let conn = self.lock();
        conn.execute("DELETE FROM collection_gists WHERE collection_id = ?1", [id])?;
        conn.execute("DELETE FROM collections WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn set_collection_membership(&self, collection_id: i64, gist_ids: &[String], member: bool) -> AppResult<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let ts = now();
        for id in gist_ids {
            if member {
                tx.execute(
                    "INSERT INTO collection_gists(collection_id, gist_id, added_at) VALUES(?1, ?2, ?3) ON CONFLICT DO NOTHING",
                    params![collection_id, id, ts],
                )?;
            } else {
                tx.execute(
                    "DELETE FROM collection_gists WHERE collection_id = ?1 AND gist_id = ?2",
                    params![collection_id, id],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------- usage & activity

    pub fn record_view(&self, gist_id: &str) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO usage(gist_id, view_count, last_viewed_at) VALUES(?1, 1, ?2)
             ON CONFLICT(gist_id) DO UPDATE SET view_count = view_count + 1, last_viewed_at = excluded.last_viewed_at",
            params![gist_id, now()],
        )?;
        Ok(())
    }

    pub fn record_copy(&self, gist_id: &str) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO usage(gist_id, copy_count, last_copied_at) VALUES(?1, 1, ?2)
             ON CONFLICT(gist_id) DO UPDATE SET copy_count = copy_count + 1, last_copied_at = excluded.last_copied_at",
            params![gist_id, now()],
        )?;
        Ok(())
    }

    pub fn add_activity(&self, kind: &str, gist_id: Option<&str>, title: &str, detail: Option<&str>) -> AppResult<()> {
        let conn = self.lock();
        conn.execute(
            "INSERT INTO activity(kind, gist_id, title, detail, at) VALUES(?1, ?2, ?3, ?4, ?5)",
            params![kind, gist_id, title, detail, now()],
        )?;
        // Keep the history bounded.
        conn.execute(
            "DELETE FROM activity WHERE id NOT IN (SELECT id FROM activity ORDER BY id DESC LIMIT 2000)",
            [],
        )?;
        Ok(())
    }

    pub fn list_activity(&self, limit: usize) -> AppResult<Vec<ActivityEntry>> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT id, kind, gist_id, title, detail, at FROM activity ORDER BY id DESC LIMIT ?1")?;
        let rows = stmt
            .query_map([limit as i64], |r| {
                Ok(ActivityEntry {
                    id: r.get(0)?,
                    kind: r.get(1)?,
                    gist_id: r.get(2)?,
                    title: r.get(3)?,
                    detail: r.get(4)?,
                    at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn clear_activity(&self) -> AppResult<()> {
        self.lock().execute_batch("DELETE FROM activity; DELETE FROM usage;")?;
        Ok(())
    }

    // --------------------------------------------------- backup/restore

    pub fn export_metadata(&self, settings: Option<serde_json::Value>) -> AppResult<MetadataBackup> {
        let collections = self.list_collections()?;
        let conn = self.lock();
        let members = Self::all_collection_map(&conn)?;
        let mut by_collection: HashMap<i64, Vec<String>> = HashMap::new();
        for (gist, cols) in members {
            for c in cols {
                by_collection.entry(c).or_default().push(gist.clone());
            }
        }
        let tags = Self::all_tags_map(&conn)?;
        let favorites = {
            let mut stmt = conn.prepare("SELECT gist_id, pinned_at FROM favorites ORDER BY pinned_at")?;
            let rows = stmt
                .query_map([], |r| Ok(BackupFavorite { gist_id: r.get(0)?, pinned_at: r.get(1)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            rows
        };
        Ok(MetadataBackup {
            format: "gistdock-metadata".into(),
            version: 1,
            exported_at: now(),
            collections: collections
                .into_iter()
                .map(|c| {
                    let mut ids = by_collection.remove(&c.id).unwrap_or_default();
                    ids.sort();
                    BackupCollection { name: c.name, color: c.color, icon: c.icon, smart_filter: c.smart_filter, gist_ids: ids }
                })
                .collect(),
            tags,
            favorites,
            settings,
        })
    }

    /// Replaces all local organization metadata with the backup's contents.
    pub fn restore_metadata(&self, backup: &MetadataBackup) -> AppResult<()> {
        if backup.format != "gistdock-metadata" || backup.version != 1 {
            return Err(AppError::Validation("This file is not a GistDock metadata backup.".into()));
        }
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        tx.execute_batch("DELETE FROM collection_gists; DELETE FROM collections; DELETE FROM tags; DELETE FROM favorites;")?;
        let ts = now();
        for (i, c) in backup.collections.iter().enumerate() {
            tx.execute(
                "INSERT INTO collections(name, color, icon, smart_filter_json, created_at, sort_order) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    c.name,
                    c.color,
                    c.icon,
                    c.smart_filter.as_ref().map(|s| serde_json::to_string(s).unwrap_or_default()),
                    ts,
                    i as i64
                ],
            )?;
            let cid = tx.last_insert_rowid();
            for g in &c.gist_ids {
                tx.execute(
                    "INSERT OR IGNORE INTO collection_gists(collection_id, gist_id, added_at) VALUES(?1, ?2, ?3)",
                    params![cid, g, ts],
                )?;
            }
        }
        for (gist, tags) in &backup.tags {
            for t in tags {
                tx.execute("INSERT OR IGNORE INTO tags(gist_id, tag) VALUES(?1, ?2)", params![gist, t])?;
            }
        }
        for f in &backup.favorites {
            tx.execute(
                "INSERT OR IGNORE INTO favorites(gist_id, pinned_at) VALUES(?1, ?2)",
                params![f.gist_id, f.pinned_at],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::github::models::{ApiGist, ApiGistFile};
    use std::collections::BTreeMap;

    fn gist(id: &str, updated: &str, desc: &str, files: &[(&str, &str)]) -> ApiGist {
        let mut map = BTreeMap::new();
        for (name, lang) in files {
            map.insert(
                name.to_string(),
                ApiGistFile {
                    filename: name.to_string(),
                    mime_type: None,
                    language: Some(lang.to_string()),
                    raw_url: Some(format!("https://gist.githubusercontent.com/o/{id}/raw/s/{name}")),
                    size: 10,
                    truncated: None,
                    content: None,
                    encoding: None,
                },
            );
        }
        ApiGist {
            id: id.into(),
            html_url: format!("https://gist.github.com/o/{id}"),
            git_pull_url: None,
            files: map,
            public: false,
            created_at: "2024-01-01T00:00:00Z".into(),
            updated_at: updated.into(),
            description: Some(desc.into()),
            comments: 0,
            owner: None,
            truncated: false,
            history: None,
            fork_of: None,
            forks: None,
        }
    }

    fn file(name: &str, content: &str) -> GistFile {
        GistFile {
            filename: name.into(),
            language: None,
            size: content.len() as u64,
            raw_url: None,
            mime_type: None,
            content: Some(content.into()),
            truncated: false,
            too_large: false,
            binary: false,
        }
    }

    #[test]
    fn upsert_list_and_detail_roundtrip() {
        let db = Db::open_in_memory().unwrap();
        let g = gist("g1", "2024-02-01T00:00:00Z", "WordPress helpers", &[("functions.php", "PHP")]);
        db.upsert_gists("me", &[g.clone()], Some(true), None).unwrap();
        let list = db.list_summaries("me").unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].is_mine);
        assert!(!list[0].content_cached);
        assert!(db.list_summaries("other").unwrap().is_empty(), "cache is account scoped");

        assert_eq!(db.gists_needing_content("me", 10).unwrap(), vec!["g1".to_string()]);
        db.store_detail("me", &g, &[file("functions.php", "<?php\nadd_action('init', 'x');\r\n")], Some("\"e1\""), true)
            .unwrap();
        assert!(db.gists_needing_content("me", 10).unwrap().is_empty());
        let d = db.cached_detail("me", "g1").unwrap().unwrap();
        // CRLF and exact content are preserved byte-for-byte.
        assert_eq!(d.files[0].content.as_deref(), Some("<?php\nadd_action('init', 'x');\r\n"));
        let list = db.list_summaries("me").unwrap();
        assert!(list[0].content_cached);
        assert!(list[0].preview.as_deref().unwrap().starts_with("<?php"));

        // A newer listing invalidates the cached detail marker.
        let g2 = gist("g1", "2024-03-01T00:00:00Z", "WordPress helpers", &[("functions.php", "PHP")]);
        db.upsert_gists("me", &[g2], Some(true), None).unwrap();
        assert_eq!(db.gists_needing_content("me", 10).unwrap().len(), 1);
    }

    #[test]
    fn content_search_uses_trigram_index() {
        let db = Db::open_in_memory().unwrap();
        let g = gist("g1", "2024-02-01T00:00:00Z", "misc", &[("q.sql", "SQL")]);
        db.upsert_gists("me", &[g.clone()], Some(true), None).unwrap();
        db.store_detail("me", &g, &[file("q.sql", "SELECT *\nFROM wp_postmeta WHERE meta_key = 'x';")], None, true).unwrap();
        let hits = db.search_content("me", "postmeta", 50).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line, Some(2));
        assert_eq!(hits[0].filename.as_deref(), Some("q.sql"));
        assert!(db.search_content("me", "POSTMETA", 50).unwrap().len() == 1, "case-insensitive");
        assert!(db.search_content("me", "zzzz", 50).unwrap().is_empty());
        assert!(db.search_content("me", "\"; DROP", 50).unwrap().is_empty(), "query is escaped");
        assert!(db.search_content("me", "ab", 50).unwrap().is_empty(), "short queries skip FTS");
    }

    #[test]
    fn reconcile_removes_deleted_and_unstarred() {
        let db = Db::open_in_memory().unwrap();
        db.upsert_gists("me", &[gist("a", "2024-01-01T00:00:00Z", "a", &[])], Some(true), None).unwrap();
        db.upsert_gists("me", &[gist("b", "2024-01-01T00:00:00Z", "b", &[])], Some(true), None).unwrap();
        db.upsert_gists("me", &[gist("s", "2024-01-01T00:00:00Z", "s", &[])], None, Some(true)).unwrap();
        let mine: HashSet<String> = ["a".to_string()].into_iter().collect();
        let later = "2999-01-01T00:00:00Z";
        // Rows synced after the sync started are protected.
        assert!(db.reconcile_mine("me", &mine, "2000-01-01T00:00:00Z").unwrap().is_empty());
        let removed = db.reconcile_mine("me", &mine, later).unwrap();
        assert_eq!(removed, vec![("b".to_string(), "b".to_string())]);
        db.reconcile_starred("me", &HashSet::new(), later).unwrap();
        let ids: Vec<String> = db.list_summaries("me").unwrap().into_iter().map(|g| g.id).collect();
        assert_eq!(ids, vec!["a".to_string()]);
    }

    #[test]
    fn collections_tags_favorites_and_backup() {
        let db = Db::open_in_memory().unwrap();
        db.upsert_gists("me", &[gist("a", "2024-01-01T00:00:00Z", "a", &[])], Some(true), None).unwrap();
        let c = db.create_collection("Python Utilities", "green", None, None).unwrap();
        assert!(db.create_collection("  ", "green", None, None).is_err());
        db.set_collection_membership(c, &["a".into()], true).unwrap();
        db.set_collection_membership(c, &["a".into()], true).unwrap(); // idempotent
        let tags = db.set_tags("a", &["#wp".into(), "WP".into(), "sql".into(), " ".into()]).unwrap();
        assert_eq!(tags, vec!["sql".to_string(), "wp".to_string()]);
        db.set_favorite("a", true).unwrap();

        let s = &db.list_summaries("me").unwrap()[0];
        assert_eq!(s.collection_ids, vec![c]);
        assert!(s.favorite);
        assert_eq!(db.list_collections().unwrap()[0].gist_count, 1);

        let backup = db.export_metadata(None).unwrap();
        db.delete_collection(c).unwrap();
        db.set_favorite("a", false).unwrap();
        db.set_tags("a", &[]).unwrap();
        db.restore_metadata(&backup).unwrap();
        let s = &db.list_summaries("me").unwrap()[0];
        assert_eq!(s.tags.len(), 2);
        assert!(s.favorite);
        assert_eq!(db.list_collections().unwrap()[0].name, "Python Utilities");
        assert_eq!(db.list_collections().unwrap()[0].gist_count, 1);

        let mut bad = backup.clone();
        bad.format = "other".into();
        assert!(db.restore_metadata(&bad).is_err());
    }

    #[test]
    fn usage_and_activity() {
        let db = Db::open_in_memory().unwrap();
        db.upsert_gists("me", &[gist("a", "2024-01-01T00:00:00Z", "a", &[])], Some(true), None).unwrap();
        db.record_copy("a").unwrap();
        db.record_copy("a").unwrap();
        db.record_view("a").unwrap();
        db.add_activity("copy", Some("a"), "Copied a", None).unwrap();
        let s = &db.list_summaries("me").unwrap()[0];
        assert_eq!((s.copy_count, s.view_count), (2, 1));
        assert_eq!(db.list_activity(10).unwrap().len(), 1);
        db.clear_activity().unwrap();
        assert!(db.list_activity(10).unwrap().is_empty());
        assert_eq!(db.list_summaries("me").unwrap()[0].copy_count, 0);
    }


    #[test]
    fn find_matches_case_and_word() {
        assert_eq!(find_matches("Foo foo FOO", "foo", false, false), vec![(0, 3), (4, 3), (8, 3)]);
        assert_eq!(find_matches("Foo foo FOO", "foo", true, false), vec![(4, 3)]);
        assert_eq!(find_matches("food foo_bar foo", "foo", false, true), vec![(13, 3)]);
        assert_eq!(find_matches("ünï ÜNÏ", "ünï", false, false), vec![(0, 3), (4, 3)]);
        assert!(find_matches("ab", "abc", false, false).is_empty());
    }

    #[test]
    fn multi_hit_search_with_options() {
        let db = Db::open_in_memory().unwrap();
        let g = gist("g1", "2024-02-01T00:00:00Z", "misc", &[("q.sql", "SQL")]);
        db.upsert_gists("me", &[g.clone()], Some(true), None).unwrap();
        db.store_detail("me", &g, &[file("q.sql", "select * from wp_postmeta;\nDELETE FROM WP_POSTMETA;\n-- wp_postmeta_x")], None, true).unwrap();
        let all = db.search_content_ex("me", "wp_postmeta", 50, SearchOptions { max_per_gist: 10, ..Default::default() }, 100).unwrap();
        assert_eq!(all.len(), 3);
        assert_eq!((all[0].line, all[0].column, all[0].length), (Some(1), Some(14), Some(11)));
        let cased = db.search_content_ex("me", "wp_postmeta", 50, SearchOptions { max_per_gist: 10, match_case: true, ..Default::default() }, 100).unwrap();
        assert_eq!(cased.iter().filter_map(|h| h.line).collect::<Vec<_>>(), vec![1, 3]);
        let word = db.search_content_ex("me", "wp_postmeta", 50, SearchOptions { max_per_gist: 10, whole_word: true, ..Default::default() }, 100).unwrap();
        assert_eq!(word.iter().filter_map(|h| h.line).collect::<Vec<_>>(), vec![1, 2]);
        let capped = db.search_content_ex("me", "wp_postmeta", 50, SearchOptions { max_per_gist: 2, ..Default::default() }, 100).unwrap();
        assert_eq!(capped.len(), 2);
        // Legacy single-hit API unchanged.
        assert_eq!(db.search_content("me", "wp_postmeta", 50).unwrap().len(), 1);
    }

    #[test]
    fn index_stats_reports_coverage() {
        let db = Db::open_in_memory().unwrap();
        let a = gist("a", "2024-02-01T00:00:00Z", "a", &[("a.txt", "Text")]);
        let b = gist("b", "2024-02-01T00:00:00Z", "b", &[("b.txt", "Text")]);
        db.upsert_gists("me", &[a.clone(), b], Some(true), None).unwrap();
        db.store_detail("me", &a, &[file("a.txt", "x")], None, true).unwrap();
        let s = db.index_stats("me").unwrap();
        assert_eq!((s.gists, s.indexed, s.pending), (2, 1, 1));
    }

    #[test]
    fn workspace_and_drafts_are_account_scoped_and_ordered() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.schema_version().unwrap(), SCHEMA_VERSION);
        db.save_workspace("me", r#"{"tabs":[]}"#).unwrap();
        assert!(db.get_workspace("other").unwrap().is_none());
        assert!(db.save_workspace("me", "not json").is_err());

        let s1 = db.save_draft("me", "d1", Some("g1"), Some("t0"), r#"{"v":1}"#, 1).unwrap();
        assert!(s1.applied);
        let s3 = db.save_draft("me", "d1", Some("g1"), Some("t0"), r#"{"v":3}"#, 3).unwrap();
        assert!(s3.applied);
        // A late, older write must not overwrite newer content.
        let s2 = db.save_draft("me", "d1", Some("g1"), Some("t0"), r#"{"v":2}"#, 2).unwrap();
        assert!(!s2.applied);
        assert_eq!(db.list_drafts("me").unwrap()[0].payload, r#"{"v":3}"#);
        assert!(db.list_drafts("other").unwrap().is_empty());
        assert_eq!(db.draft_counts("other").unwrap(), (0, 1));
        // Conditional delete keeps a newer revision.
        assert!(!db.delete_draft("me", "d1", Some(2)).unwrap());
        assert!(db.delete_draft("me", "d1", Some(3)).unwrap());
        // Size cap
        let big = format!("\"{}\"", "x".repeat(MAX_DRAFT_BYTES + 1));
        assert_eq!(db.save_draft("me", "d2", None, None, &big, 1).unwrap_err().kind(), "too_large");
        // clear_cache never deletes drafts
        db.save_draft("me", "d3", None, None, "{}", 1).unwrap();
        db.clear_cache().unwrap();
        assert_eq!(db.list_drafts("me").unwrap().len(), 1);
    }

    #[test]
    fn migrates_v1_file_with_verified_backup() {
        let dir = std::env::temp_dir().join(format!("gistdock-mig-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("gistdock.db");
        {
            // Build a v1 database exactly like v1.0.0 would.
            let db = Db::open_in_memory().unwrap();
            drop(db);
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("PRAGMA journal_mode=WAL;").unwrap();
            let v1 = Db { conn: Mutex::new(conn) };
            v1.migrate_to(1).unwrap();
            v1.kv_set("settings", r#"{"theme":"dark"}"#).unwrap();
            v1.create_collection("Keep me", "blue", None, None).unwrap();
            assert_eq!(v1.schema_version().unwrap(), 1);
        }
        let db = Db::open(&path).unwrap();
        assert_eq!(db.schema_version().unwrap(), SCHEMA_VERSION);
        assert_eq!(db.kv_get("settings").unwrap().as_deref(), Some(r#"{"theme":"dark"}"#));
        assert_eq!(db.list_collections().unwrap()[0].name, "Keep me");
        let bak = Db::backup_path(&path, 1);
        assert!(bak.exists(), "backup written before migrating");
        let b = Connection::open(&bak).unwrap();
        let v: i64 = b.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, 1);
        let n: i64 = b.query_row("SELECT COUNT(*) FROM collections", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        // Re-opening an already migrated DB does not create another backup or fail.
        drop(db);
        let _ = Db::open(&path).unwrap();
        // v1.0.0-compatible: every v1 table/column still exists unchanged.
        let c = Connection::open(&path).unwrap();
        c.execute_batch("SELECT id, account, files_json, detail_etag, is_starred FROM gists LIMIT 1;
                         SELECT gist_id, filename, content, truncated, too_large, binary FROM gist_files LIMIT 1;").unwrap();
        drop(c);
        drop(b);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_v2_file_to_comment_titles_with_backup() {
        let dir = std::env::temp_dir().join(format!("gistdock-mig3-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("gistdock.db");
        {
            // A 1.2.2 (schema v2) database with a draft and settings.
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("PRAGMA journal_mode=WAL;").unwrap();
            let v2 = Db { conn: Mutex::new(conn) };
            v2.migrate_to(2).unwrap();
            v2.kv_set("settings", r#"{"theme":"dark"}"#).unwrap();
            v2.save_draft("me", "d1", None, None, r#"{"v":1}"#, 1).unwrap();
            assert_eq!(v2.schema_version().unwrap(), 2);
        }
        let db = Db::open(&path).unwrap();
        assert_eq!(db.schema_version().unwrap(), 3);
        assert_eq!(db.kv_get("settings").unwrap().as_deref(), Some(r#"{"theme":"dark"}"#));
        assert_eq!(db.list_drafts("me").unwrap().len(), 1);
        assert!(Db::backup_path(&path, 2).exists(), "backup written before migrating");

        // Titles are local, per account, and generated ones never replace the user's.
        let t = |title: &str, source: &str, hash: &str| StoredTitle { body_hash: hash.into(), title: title.into(), source: source.into(), model: None };
        db.set_comment_title("me", "g1", 7, &t("Built In", "builtin", "h1")).unwrap();
        assert!(db.set_generated_title_if_current("me", "g1", 7, &t("From Model", "ai", "h1")).unwrap());
        assert!(!db.set_generated_title_if_current("me", "g1", 7, &t("Stale", "ai", "old-hash")).unwrap());
        db.set_comment_title("me", "g1", 7, &t("Mine", "user", "h1")).unwrap();
        assert!(!db.set_generated_title_if_current("me", "g1", 7, &t("From Model", "ai", "h1")).unwrap());
        assert_eq!(db.comment_title("me", 7).unwrap().unwrap().title, "Mine");
        assert!(db.comment_title("other", 7).unwrap().is_none());
        db.set_comment_title("me", "g1", 8, &t("Gone", "builtin", "h2")).unwrap();
        assert_eq!(db.prune_comment_titles("me", "g1", &[7]).unwrap(), 1);
        assert_eq!(db.comment_titles("me", "g1").unwrap().len(), 1);

        // A 1.2.2 build can still read a v3 file: the earlier tables are unchanged.
        drop(db);
        let c = Connection::open(&path).unwrap();
        c.execute_batch("SELECT id, account, files_json FROM gists LIMIT 1; SELECT account, comment_id, title, source FROM comment_titles LIMIT 1;").unwrap();
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn etag_cache_roundtrip() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.etag_for("u").unwrap().is_none());
        db.set_etag("u", "W/\"x\"", &["a".into()], Some("n")).unwrap();
        let p = db.etag_for("u").unwrap().unwrap();
        assert_eq!((p.etag.as_str(), p.ids, p.next.as_deref()), ("W/\"x\"", vec!["a".to_string()], Some("n")));
    }
}
