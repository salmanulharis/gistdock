//! Strongly typed GitHub REST API models (as returned by the API) plus the
//! request payloads GistDock sends. Field names follow the API exactly.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiUser {
    pub login: String,
    pub id: u64,
    #[serde(default)]
    pub avatar_url: String,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiGistFile {
    #[serde(default)]
    pub filename: String,
    #[serde(default, rename = "type")]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub raw_url: Option<String>,
    #[serde(default)]
    pub size: u64,
    /// Present on single-gist responses. `true` when `content` was cut off
    /// (files over ~1 MB); the full text must be fetched from `raw_url`.
    #[serde(default)]
    pub truncated: Option<bool>,
    /// Only present on single-gist / revision responses, never on listings.
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub encoding: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiChangeStatus {
    #[serde(default)]
    pub total: Option<u64>,
    #[serde(default)]
    pub additions: Option<u64>,
    #[serde(default)]
    pub deletions: Option<u64>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiHistoryEntry {
    pub version: String,
    #[serde(default)]
    pub committed_at: Option<String>,
    #[serde(default)]
    pub user: Option<ApiUser>,
    #[serde(default)]
    pub change_status: Option<ApiChangeStatus>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiForkRef {
    pub id: String,
    #[serde(default)]
    pub html_url: Option<String>,
    #[serde(default)]
    pub owner: Option<ApiUser>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiGist {
    pub id: String,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub git_pull_url: Option<String>,
    #[serde(default)]
    pub files: BTreeMap<String, ApiGistFile>,
    #[serde(default)]
    pub public: bool,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub comments: u64,
    #[serde(default)]
    pub owner: Option<ApiUser>,
    /// `true` when the gist has more than 300 files and the file list was cut.
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub history: Option<Vec<ApiHistoryEntry>>,
    #[serde(default)]
    pub fork_of: Option<Box<ApiForkRef>>,
    #[serde(default)]
    pub forks: Option<Vec<serde_json::Value>>,
}

/// Fork listing entry (`GET /gists/{id}/forks`).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiFork {
    pub id: String,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub owner: Option<ApiUser>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct ApiComment {
    pub id: u64,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub user: Option<ApiUser>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub author_association: Option<String>,
}

/// `PATCH /gists/{id}` file operation. `None` for the whole entry deletes the
/// file; `filename` renames it; `content` replaces it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FilePatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filename: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreateGistBody {
    pub description: String,
    pub public: bool,
    pub files: BTreeMap<String, FileContentBody>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileContentBody {
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateGistBody {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// `None` value = delete that file.
    pub files: BTreeMap<String, Option<FilePatch>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiErrorBody {
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub errors: Option<Vec<serde_json::Value>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_listing_gist_without_content() {
        let json = r#"{
            "id": "abc123",
            "html_url": "https://gist.github.com/octo/abc123",
            "files": {
                "b.py": {"filename": "b.py", "type": "application/x-python", "language": "Python", "raw_url": "https://gist.githubusercontent.com/octo/abc123/raw/x/b.py", "size": 12},
                "a.js": {"filename": "a.js", "type": "application/javascript", "language": "JavaScript", "raw_url": "https://gist.githubusercontent.com/octo/abc123/raw/y/a.js", "size": 5}
            },
            "public": false,
            "created_at": "2024-01-01T00:00:00Z",
            "updated_at": "2024-01-02T00:00:00Z",
            "description": null,
            "comments": 3,
            "owner": {"login": "octo", "id": 1, "avatar_url": "https://avatars.githubusercontent.com/u/1"},
            "truncated": false
        }"#;
        let g: ApiGist = serde_json::from_str(json).unwrap();
        assert_eq!(g.files.len(), 2);
        // BTreeMap keeps GitHub's alphabetical file order.
        assert_eq!(g.files.keys().next().unwrap(), "a.js");
        assert!(g.files["a.js"].content.is_none());
        assert!(!g.public);
        assert_eq!(g.comments, 3);
    }

    #[test]
    fn update_body_serializes_deletes_as_null() {
        let mut files = BTreeMap::new();
        files.insert("old.txt".to_string(), None);
        files.insert(
            "keep.txt".to_string(),
            Some(FilePatch { filename: Some("renamed.txt".into()), content: None }),
        );
        let body = UpdateGistBody { description: None, files };
        let v = serde_json::to_value(&body).unwrap();
        assert!(v["files"]["old.txt"].is_null());
        assert_eq!(v["files"]["keep.txt"]["filename"], "renamed.txt");
        assert!(v["files"]["keep.txt"].get("content").is_none());
        assert!(v.get("description").is_none());
    }
}
