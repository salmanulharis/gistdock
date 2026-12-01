//! Builds clipboard text for every copy action. Content is never modified:
//! single-file copies are byte-for-byte identical to the gist file (including
//! CRLF line endings, tabs, trailing whitespace and special characters).
//! Combined copies only add separators/fences *around* the original text.
//!
//! Incomplete content (API truncation that could not be resolved) is refused
//! rather than silently copied.

use crate::db::{GistDetail, GistFile, GistSummary};
use crate::error::{AppError, AppResult};
use serde::Deserialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyMode {
    /// One-click copy: single file → content; multi-file → per settings.
    Auto,
    /// A specific file's raw content.
    File,
    /// All files joined with filename separators.
    All,
    /// A file as a fenced Markdown code block.
    Markdown,
    /// All files as Markdown code blocks with filename headings.
    MarkdownAll,
    GistUrl,
    RawUrl,
    Embed,
}

impl CopyMode {
    pub fn needs_content(self) -> bool {
        matches!(self, CopyMode::Auto | CopyMode::File | CopyMode::All | CopyMode::Markdown | CopyMode::MarkdownAll)
    }

    pub fn label(self) -> &'static str {
        match self {
            CopyMode::Auto | CopyMode::File => "Copied file content",
            CopyMode::All => "Copied all files",
            CopyMode::Markdown => "Copied Markdown code block",
            CopyMode::MarkdownAll => "Copied all files as Markdown",
            CopyMode::GistUrl => "Copied gist URL",
            CopyMode::RawUrl => "Copied raw file URL",
            CopyMode::Embed => "Copied embed code",
        }
    }
}

#[derive(Debug, Clone)]
pub struct CopyOptions {
    /// "ask" | "all" | "first"
    pub multi_file: String,
    /// "comment" | "plain"
    pub separator: String,
}

impl Default for CopyOptions {
    fn default() -> Self {
        CopyOptions { multi_file: "all".into(), separator: "comment".into() }
    }
}

/// URL-only copies, which need no file contents.
pub fn build_url_text(summary: &GistSummary, mode: CopyMode, filename: Option<&str>) -> AppResult<String> {
    match mode {
        CopyMode::GistUrl => Ok(summary.html_url.clone()),
        CopyMode::RawUrl => {
            let f = match filename {
                Some(n) => summary.files.iter().find(|f| f.filename == n),
                None => summary.files.first(),
            }
            .ok_or_else(|| AppError::NotFound("file".into()))?;
            f.raw_url.clone().ok_or_else(|| AppError::NotFound("raw URL".into()))
        }
        CopyMode::Embed => {
            let base = summary.html_url.trim_end_matches('/');
            if base.is_empty() {
                return Err(AppError::NotFound("gist URL".into()));
            }
            Ok(match filename {
                Some(n) => format!(
                    "<script src=\"{base}.js?file={}\"></script>",
                    url::form_urlencoded::byte_serialize(n.as_bytes()).collect::<String>()
                ),
                None => format!("<script src=\"{base}.js\"></script>"),
            })
        }
        _ => Err(AppError::Other("not a URL copy mode".into())),
    }
}

fn complete(f: &GistFile) -> AppResult<&str> {
    if f.binary {
        return Err(AppError::Other(format!("'{}' is a binary file and can't be copied as text.", f.filename)));
    }
    if f.too_large {
        return Err(AppError::TooLarge(format!(
            "\"{}\" is larger than 10 MB and GitHub only provides it through git. Clone the gist to get the full file.",
            f.filename
        )));
    }
    if f.truncated {
        return Err(AppError::Other(format!(
            "\"{}\" could not be fully downloaded, so it was not copied (to avoid copying partial content). Check your connection and try again.",
            f.filename
        )));
    }
    f.content
        .as_deref()
        .ok_or_else(|| AppError::Other(format!("The content of \"{}\" is not available offline.", f.filename)))
}

pub fn build_content_text(d: &GistDetail, mode: CopyMode, filename: Option<&str>, opts: &CopyOptions) -> AppResult<String> {
    if d.files.is_empty() {
        return Err(AppError::NotFound("This gist has no files.".into()));
    }
    let pick = |name: Option<&str>| -> AppResult<&GistFile> {
        match name {
            Some(n) => d.files.iter().find(|f| f.filename == n).ok_or_else(|| AppError::NotFound(format!("file {n}"))),
            None => Ok(&d.files[0]),
        }
    };
    let all_guard = || -> AppResult<()> {
        if d.summary.truncated {
            return Err(AppError::TooLarge(
                "This gist has more than 300 files; GitHub's API does not list them all. Clone it to get every file.".into(),
            ));
        }
        Ok(())
    };
    match mode {
        CopyMode::File => Ok(complete(pick(filename)?)?.to_string()),
        CopyMode::Auto => {
            if filename.is_some() || d.files.len() == 1 || opts.multi_file == "first" {
                Ok(complete(pick(filename)?)?.to_string())
            } else {
                all_guard()?;
                join_all(&d.files, &opts.separator)
            }
        }
        CopyMode::All => {
            all_guard()?;
            join_all(&d.files, &opts.separator)
        }
        CopyMode::Markdown => {
            let f = pick(filename)?;
            Ok(markdown_block(f, complete(f)?))
        }
        CopyMode::MarkdownAll => {
            all_guard()?;
            let mut parts = Vec::with_capacity(d.files.len());
            for f in &d.files {
                parts.push(format!("**{}**\n\n{}", f.filename, markdown_block(f, complete(f)?)));
            }
            Ok(parts.join("\n\n"))
        }
        _ => build_url_text(&d.summary, mode, filename),
    }
}

/// Joins files with clearly marked separators. Each file's content is kept
/// verbatim; a newline is only inserted between files when a file lacks a
/// trailing newline (so the next separator starts on its own line).
pub fn join_all(files: &[GistFile], separator: &str) -> AppResult<String> {
    if files.len() == 1 {
        return Ok(complete(&files[0])?.to_string());
    }
    let mut out = String::new();
    for (i, f) in files.iter().enumerate() {
        let content = complete(f)?;
        if i > 0 {
            if !out.ends_with('\n') {
                out.push_str(line_ending(content));
            }
            out.push_str(line_ending(content));
        }
        out.push_str(&separator_line(&f.filename, f.language.as_deref(), separator));
        out.push_str(line_ending(content));
        out.push_str(content);
    }
    Ok(out)
}

fn line_ending(content: &str) -> &'static str {
    if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

pub fn separator_line(filename: &str, language: Option<&str>, style: &str) -> String {
    let label = format!("===== {filename} =====");
    if style == "plain" {
        return label;
    }
    match comment_style(filename, language) {
        Comment::Line(p) => format!("{p} {label}"),
        Comment::Block(open, close) => format!("{open} {label} {close}"),
        Comment::None => label,
    }
}

enum Comment {
    Line(&'static str),
    Block(&'static str, &'static str),
    None,
}

fn extension(filename: &str) -> String {
    let lower = filename.to_ascii_lowercase();
    if lower == "dockerfile" || lower == "makefile" {
        return lower;
    }
    lower.rsplit_once('.').map(|(_, e)| e.to_string()).unwrap_or_default()
}

fn comment_style(filename: &str, language: Option<&str>) -> Comment {
    match extension(filename).as_str() {
        "js" | "mjs" | "cjs" | "jsx" | "ts" | "tsx" | "java" | "c" | "h" | "cc" | "cpp" | "cxx" | "hpp" | "cs" | "go"
        | "rs" | "dart" | "kt" | "kts" | "swift" | "scala" | "groovy" | "scss" | "less" | "jsonc" | "proto" | "zig" => {
            Comment::Line("//")
        }
        "py" | "rb" | "sh" | "bash" | "zsh" | "fish" | "ps1" | "psm1" | "yaml" | "yml" | "toml" | "r" | "pl" | "pm"
        | "dockerfile" | "makefile" | "mk" | "conf" | "ini" | "env" | "tf" | "hcl" | "nix" | "ex" | "exs" | "jl" | "cmake"
        | "gitignore" | "properties" => Comment::Line("#"),
        "sql" | "lua" | "hs" | "elm" | "ada" => Comment::Line("--"),
        "bat" | "cmd" => Comment::Line("REM"),
        "vim" => Comment::Line("\""),
        "html" | "htm" | "xml" | "svg" | "md" | "markdown" | "vue" | "svelte" | "xaml" | "csproj" => {
            Comment::Block("<!--", "-->")
        }
        "css" => Comment::Block("/*", "*/"),
        "php" => Comment::Line("//"),
        "json" | "txt" | "csv" | "" => match language {
            Some("Python") | Some("Shell") | Some("YAML") => Comment::Line("#"),
            Some("JavaScript") | Some("TypeScript") => Comment::Line("//"),
            _ => Comment::None,
        },
        _ => Comment::None,
    }
}

/// Markdown info string for a file (GitHub language name or extension).
pub fn markdown_lang(filename: &str, language: Option<&str>) -> String {
    if let Some(l) = language {
        let mapped = match l {
            "C++" => "cpp",
            "C#" => "csharp",
            "F#" => "fsharp",
            "Shell" => "bash",
            "PowerShell" => "powershell",
            "Objective-C" => "objectivec",
            "Text" | "Plain Text" => "text",
            "Vim Script" => "vim",
            "Batchfile" => "bat",
            "Dockerfile" => "dockerfile",
            "Markdown" => "markdown",
            "HTML+PHP" => "php",
            other => return other.to_ascii_lowercase().replace(' ', ""),
        };
        return mapped.into();
    }
    match extension(filename).as_str() {
        "py" => "python",
        "js" | "mjs" | "cjs" => "javascript",
        "ts" => "typescript",
        "rs" => "rust",
        "rb" => "ruby",
        "sh" | "bash" => "bash",
        "yml" => "yaml",
        "md" => "markdown",
        "kt" => "kotlin",
        "cs" => "csharp",
        e => return e.to_string(),
    }
    .into()
}

/// Wraps content in a fence longer than any backtick run inside it, so the
/// content can never terminate the block early.
pub fn markdown_block(f: &GistFile, content: &str) -> String {
    let mut longest = 0;
    let mut run = 0;
    for ch in content.chars() {
        if ch == '`' {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
    }
    let fence = "`".repeat((longest + 1).max(3));
    let lang = markdown_lang(&f.filename, f.language.as_deref());
    let nl = if content.ends_with('\n') { "" } else { "\n" };
    format!("{fence}{lang}\n{content}{nl}{fence}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{FileMeta, GistSummary};

    fn file(name: &str, lang: Option<&str>, content: &str) -> GistFile {
        GistFile {
            filename: name.into(),
            language: lang.map(String::from),
            size: content.len() as u64,
            raw_url: Some(format!("https://gist.githubusercontent.com/o/abc/raw/sha/{name}")),
            mime_type: None,
            content: Some(content.into()),
            truncated: false,
            too_large: false,
            binary: false,
        }
    }

    fn detail(files: Vec<GistFile>) -> GistDetail {
        GistDetail {
            summary: GistSummary {
                id: "abc".into(),
                description: "d".into(),
                public: false,
                created_at: String::new(),
                updated_at: String::new(),
                comments: 0,
                html_url: "https://gist.github.com/o/abc".into(),
                owner: None,
                files: files
                    .iter()
                    .map(|f| FileMeta {
                        filename: f.filename.clone(),
                        language: f.language.clone(),
                        size: f.size,
                        raw_url: f.raw_url.clone(),
                        mime_type: None,
                    })
                    .collect(),
                truncated: false,
                is_mine: true,
                is_starred: false,
                favorite: false,
                pinned_at: None,
                tags: vec![],
                collection_ids: vec![],
                view_count: 0,
                copy_count: 0,
                last_viewed_at: None,
                last_copied_at: None,
                preview: None,
                content_cached: true,
            },
            files,
            history: vec![],
            fork_of: None,
            forks_count: 0,
            offline: false,
            stale: false,
        }
    }

    const TRICKY: &str = "def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n";

    #[test]
    fn single_file_copy_is_byte_exact() {
        let d = detail(vec![file("a.py", Some("Python"), TRICKY)]);
        let opts = CopyOptions::default();
        assert_eq!(build_content_text(&d, CopyMode::Auto, None, &opts).unwrap(), TRICKY);
        assert_eq!(build_content_text(&d, CopyMode::File, Some("a.py"), &opts).unwrap(), TRICKY);
    }

    #[test]
    fn no_trailing_newline_is_preserved() {
        let d = detail(vec![file("a.txt", None, "no newline")]);
        assert_eq!(build_content_text(&d, CopyMode::Auto, None, &CopyOptions::default()).unwrap(), "no newline");
    }

    #[test]
    fn multi_file_auto_follows_setting() {
        let d = detail(vec![file("a.js", Some("JavaScript"), "let a = 1;\n"), file("b.py", Some("Python"), "b = 2")]);
        let all = build_content_text(&d, CopyMode::Auto, None, &CopyOptions { multi_file: "all".into(), separator: "comment".into() }).unwrap();
        assert_eq!(all, "// ===== a.js =====\nlet a = 1;\n\n# ===== b.py =====\nb = 2");
        let first = build_content_text(&d, CopyMode::Auto, None, &CopyOptions { multi_file: "first".into(), separator: "comment".into() }).unwrap();
        assert_eq!(first, "let a = 1;\n");
        let plain = build_content_text(&d, CopyMode::All, None, &CopyOptions { multi_file: "all".into(), separator: "plain".into() }).unwrap();
        assert_eq!(plain, "===== a.js =====\nlet a = 1;\n\n===== b.py =====\nb = 2");
        // A specific file always copies just that file.
        assert_eq!(build_content_text(&d, CopyMode::Auto, Some("b.py"), &CopyOptions::default()).unwrap(), "b = 2");
    }

    #[test]
    fn copy_all_keeps_each_file_verbatim() {
        let d = detail(vec![file("a.py", Some("Python"), TRICKY), file("b.css", Some("CSS"), "a{}")]);
        let all = build_content_text(&d, CopyMode::All, None, &CopyOptions::default()).unwrap();
        assert!(all.contains(TRICKY));
        assert!(all.starts_with("# ===== a.py =====\r\n"));
        assert!(all.ends_with("/* ===== b.css ===== */\na{}"));
    }

    #[test]
    fn markdown_fence_outgrows_backticks_in_content() {
        let content = "Use ```js\ncode\n``` blocks and ```` too\n";
        let d = detail(vec![file("README.md", Some("Markdown"), content)]);
        let md = build_content_text(&d, CopyMode::Markdown, None, &CopyOptions::default()).unwrap();
        assert!(md.starts_with("`````markdown\n"));
        assert!(md.ends_with("\n`````"));
        assert!(md.contains(content));
        let d2 = detail(vec![file("x.cpp", Some("C++"), "int main(){}")]);
        assert_eq!(
            build_content_text(&d2, CopyMode::Markdown, None, &CopyOptions::default()).unwrap(),
            "```cpp\nint main(){}\n```"
        );
    }

    #[test]
    fn markdown_all_has_filename_headings() {
        let d = detail(vec![file("a.sh", Some("Shell"), "echo hi\n"), file("b.sql", Some("SQL"), "select 1;")]);
        let md = build_content_text(&d, CopyMode::MarkdownAll, None, &CopyOptions::default()).unwrap();
        assert_eq!(md, "**a.sh**\n\n```bash\necho hi\n```\n\n**b.sql**\n\n```sql\nselect 1;\n```");
    }

    #[test]
    fn truncated_or_missing_content_is_refused() {
        let mut f = file("big.log", None, "partial...");
        f.truncated = true;
        let d = detail(vec![f]);
        assert!(build_content_text(&d, CopyMode::Auto, None, &CopyOptions::default()).is_err());
        let mut f = file("huge.bin", None, "");
        f.too_large = true;
        f.content = None;
        let d = detail(vec![f]);
        assert_eq!(build_content_text(&d, CopyMode::File, None, &CopyOptions::default()).unwrap_err().kind(), "too_large");
        let mut f = file("x.txt", None, "");
        f.content = None;
        assert!(build_content_text(&detail(vec![f]), CopyMode::File, None, &CopyOptions::default()).is_err());
    }

    #[test]
    fn truncated_file_list_refuses_copy_all() {
        let mut d = detail(vec![file("a", None, "1"), file("b", None, "2")]);
        d.summary.truncated = true;
        assert!(build_content_text(&d, CopyMode::All, None, &CopyOptions::default()).is_err());
        assert_eq!(build_content_text(&d, CopyMode::File, Some("b"), &CopyOptions::default()).unwrap(), "2");
    }

    #[test]
    fn url_modes() {
        let d = detail(vec![file("a b.py", Some("Python"), "x")]);
        let s = &d.summary;
        assert_eq!(build_url_text(s, CopyMode::GistUrl, None).unwrap(), "https://gist.github.com/o/abc");
        assert_eq!(
            build_url_text(s, CopyMode::RawUrl, Some("a b.py")).unwrap(),
            "https://gist.githubusercontent.com/o/abc/raw/sha/a b.py"
        );
        assert_eq!(
            build_url_text(s, CopyMode::Embed, None).unwrap(),
            "<script src=\"https://gist.github.com/o/abc.js\"></script>"
        );
        assert_eq!(
            build_url_text(s, CopyMode::Embed, Some("a b.py")).unwrap(),
            "<script src=\"https://gist.github.com/o/abc.js?file=a+b.py\"></script>"
        );
        assert!(build_url_text(s, CopyMode::RawUrl, Some("missing")).is_err());
    }

    #[test]
    fn separator_styles() {
        assert_eq!(separator_line("x.sql", None, "comment"), "-- ===== x.sql =====");
        assert_eq!(separator_line("index.html", None, "comment"), "<!-- ===== index.html ===== -->");
        assert_eq!(separator_line("data.json", None, "comment"), "===== data.json =====");
        assert_eq!(separator_line("Dockerfile", None, "comment"), "# ===== Dockerfile =====");
    }
}
