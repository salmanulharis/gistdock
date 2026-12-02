//! Thin, typed GitHub REST client for the Gist endpoints.
//!
//! * Tokens are passed per call and only ever sent to the configured API origin.
//! * Conditional requests (`If-None-Match`) are supported; `304` responses do
//!   not count against the primary rate limit.
//! * Secondary rate limits (`retry-after`) and transient 5xx errors are
//!   retried with bounded exponential backoff. Primary rate-limit exhaustion is
//!   surfaced as [`AppError::RateLimited`] so callers can stop and report.
//! * Raw file downloads are restricted to an allowlist of origins
//!   (`https://gist.githubusercontent.com` in production).

use super::models::*;
use crate::error::{AppError, AppResult};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, IF_NONE_MATCH, USER_AGENT};
use reqwest::{Method, RequestBuilder, Response, StatusCode};
use serde::de::DeserializeOwned;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;
use std::time::Duration;

pub const API_BASE: &str = "https://api.github.com";
pub const RAW_ORIGIN: &str = "https://gist.githubusercontent.com";
const API_VERSION: &str = "2022-11-28";
/// GitHub serves files up to 10 MB through raw URLs; larger ones need git.
pub const MAX_RAW_BYTES: u64 = 10 * 1024 * 1024;
const PER_PAGE: u32 = 100;
const MAX_RETRIES: u32 = 3;

/// Result of a conditional GET.
#[derive(Debug)]
pub enum Conditional<T> {
    Modified { value: T, etag: Option<String>, next: Option<String> },
    NotModified,
}

#[derive(Debug, Default, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitInfo {
    pub remaining: i64,
    pub limit: i64,
    pub reset_epoch: i64,
}

#[derive(Clone)]
pub struct GitHubClient {
    http: reqwest::Client,
    api_base: String,
    raw_origins: Arc<Vec<String>>,
    rate_remaining: Arc<AtomicI64>,
    rate_limit: Arc<AtomicI64>,
    rate_reset: Arc<AtomicI64>,
    retry_base: Duration,
}

impl GitHubClient {
    pub fn new() -> Self {
        Self::with_endpoints(API_BASE, vec![RAW_ORIGIN.to_string()])
    }

    /// Used by tests to point the client at a mock server.
    pub fn with_endpoints(api_base: &str, raw_origins: Vec<String>) -> Self {
        let mut headers = HeaderMap::new();
        headers.insert(ACCEPT, HeaderValue::from_static("application/vnd.github+json"));
        headers.insert("X-GitHub-Api-Version", HeaderValue::from_static(API_VERSION));
        headers.insert(USER_AGENT, HeaderValue::from_static(concat!("GistDock/", env!("CARGO_PKG_VERSION"))));
        let http = reqwest::Client::builder()
            .default_headers(headers)
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(90))
            // Never follow redirects automatically: a redirect could carry the
            // Authorization header to an unexpected host.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("failed to build HTTP client");
        Self {
            http,
            api_base: api_base.trim_end_matches('/').to_string(),
            raw_origins: Arc::new(raw_origins),
            rate_remaining: Arc::new(AtomicI64::new(-1)),
            rate_limit: Arc::new(AtomicI64::new(-1)),
            rate_reset: Arc::new(AtomicI64::new(0)),
            retry_base: Duration::from_millis(800),
        }
    }

    #[cfg(test)]
    pub fn fast_retries(mut self) -> Self {
        self.retry_base = Duration::from_millis(5);
        self
    }

    pub fn rate_limit(&self) -> RateLimitInfo {
        RateLimitInfo {
            remaining: self.rate_remaining.load(Ordering::Relaxed),
            limit: self.rate_limit.load(Ordering::Relaxed),
            reset_epoch: self.rate_reset.load(Ordering::Relaxed),
        }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.api_base, path)
    }

    fn req(&self, method: Method, url: &str, token: &str) -> RequestBuilder {
        self.http.request(method, url).header(AUTHORIZATION, format!("Bearer {token}"))
    }

    fn record_rate(&self, headers: &HeaderMap) {
        let num = |k: &str| headers.get(k).and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<i64>().ok());
        if let Some(r) = num("x-ratelimit-remaining") {
            self.rate_remaining.store(r, Ordering::Relaxed);
        }
        if let Some(l) = num("x-ratelimit-limit") {
            self.rate_limit.store(l, Ordering::Relaxed);
        }
        if let Some(t) = num("x-ratelimit-reset") {
            self.rate_reset.store(t, Ordering::Relaxed);
        }
    }

    /// Sends a request, retrying secondary-rate-limit and transient server
    /// errors. Returns the response for any status < 400 (including 304).
    async fn send(&self, builder: RequestBuilder) -> AppResult<Response> {
        // e2e builds: fail at once, exactly as a refused connection would. On
        // Windows a refused localhost connect takes about 2 s (twice with the
        // retry), which made the native tests depend on timing.
        #[cfg(feature = "e2e")]
        if self.api_base == crate::e2e::OFFLINE_ENDPOINT {
            return Err(AppError::Offline);
        }
        // Non-idempotent requests (POST/PATCH) are never replayed once they may
        // have reached GitHub, so a lost response can't create duplicates.
        let method = builder.try_clone().and_then(|b| b.build().ok()).map(|r| r.method().clone());
        let idempotent = !matches!(method, Some(Method::POST) | Some(Method::PATCH));
        let mut attempt = 0;
        loop {
            let req = builder
                .try_clone()
                .ok_or_else(|| AppError::Other("request could not be retried".into()))?;
            let resp = match req.send().await {
                Ok(r) => r,
                Err(e) => {
                    // A connect failure means nothing was sent: always safe to retry once.
                    let retryable = e.is_connect() || (idempotent && e.is_timeout());
                    let err = AppError::from(e);
                    if retryable && attempt < 1 {
                        attempt += 1;
                        tokio::time::sleep(self.retry_base).await;
                        continue;
                    }
                    return Err(err);
                }
            };
            self.record_rate(resp.headers());
            let status = resp.status();
            if status.as_u16() < 400 {
                return Ok(resp);
            }

            let retry_after = resp
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok());
            let remaining = resp
                .headers()
                .get("x-ratelimit-remaining")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());

            let primary_exhausted = remaining.as_deref() == Some("0")
                && (status == StatusCode::FORBIDDEN || status == StatusCode::TOO_MANY_REQUESTS);
            if primary_exhausted {
                return Err(AppError::RateLimited { reset_at: self.reset_string() });
            }

            let secondary = (status == StatusCode::FORBIDDEN || status == StatusCode::TOO_MANY_REQUESTS)
                && retry_after.is_some();
            // Rate-limit rejections were not processed, so any method may retry;
            // server errors may have been partially processed: idempotent only.
            let transient = secondary
                || status == StatusCode::TOO_MANY_REQUESTS
                || (status.is_server_error() && idempotent);
            if transient && attempt < MAX_RETRIES {
                let wait = match retry_after {
                    // Bound waits so the UI never hangs for minutes.
                    Some(secs) => Duration::from_secs(secs.min(60)),
                    None => self.retry_base * 2u32.pow(attempt),
                };
                attempt += 1;
                tokio::time::sleep(wait).await;
                continue;
            }
            return Err(self.error_from(resp).await);
        }
    }

    fn reset_string(&self) -> String {
        let reset = self.rate_reset.load(Ordering::Relaxed);
        chrono::DateTime::from_timestamp(reset, 0)
            .map(|d| d.with_timezone(&chrono::Local).format("%H:%M").to_string())
            .unwrap_or_else(|| "a few minutes".into())
    }

    async fn error_from(&self, resp: Response) -> AppError {
        let status = resp.status();
        let body: Option<ApiErrorBody> = resp.json().await.ok();
        let mut message = body
            .as_ref()
            .and_then(|b| b.message.clone())
            .unwrap_or_else(|| status.canonical_reason().unwrap_or("error").to_string());
        if let Some(errors) = body.and_then(|b| b.errors) {
            let details: Vec<String> = errors
                .iter()
                .filter_map(|e| e.get("message").and_then(|m| m.as_str()).map(String::from)
                    .or_else(|| e.get("code").and_then(|m| m.as_str()).map(String::from)))
                .collect();
            if !details.is_empty() {
                message = format!("{message} ({})", details.join(", "));
            }
        }
        match status {
            StatusCode::UNAUTHORIZED => AppError::AuthExpired,
            StatusCode::FORBIDDEN => AppError::Forbidden(message),
            StatusCode::NOT_FOUND => AppError::NotFound(message),
            StatusCode::CONFLICT => AppError::Conflict,
            StatusCode::UNPROCESSABLE_ENTITY => AppError::Validation(format!("GitHub rejected the request: {message}")),
            StatusCode::TOO_MANY_REQUESTS => AppError::RateLimited { reset_at: self.reset_string() },
            _ => AppError::Api { status: status.as_u16(), message },
        }
    }

    async fn conditional_get<T: DeserializeOwned>(
        &self,
        url: &str,
        token: &str,
        etag: Option<&str>,
    ) -> AppResult<Conditional<T>> {
        let mut b = self.req(Method::GET, url, token);
        if let Some(e) = etag {
            b = b.header(IF_NONE_MATCH, e);
        }
        let resp = self.send(b).await?;
        if resp.status() == StatusCode::NOT_MODIFIED {
            return Ok(Conditional::NotModified);
        }
        let etag = resp.headers().get("etag").and_then(|v| v.to_str().ok()).map(String::from);
        let next = resp
            .headers()
            .get("link")
            .and_then(|v| v.to_str().ok())
            .and_then(|l| parse_next_link(l, &self.api_base));
        let value = resp.json::<T>().await?;
        Ok(Conditional::Modified { value, etag, next })
    }

    async fn get_json<T: DeserializeOwned>(&self, url: &str, token: &str) -> AppResult<T> {
        match self.conditional_get(url, token, None).await? {
            Conditional::Modified { value, .. } => Ok(value),
            Conditional::NotModified => Err(AppError::Other("unexpected 304".into())),
        }
    }

    // ---------------------------------------------------------------- users

    pub async fn get_user(&self, token: &str) -> AppResult<ApiUser> {
        self.get_json(&self.url("/user"), token).await
    }

    // ---------------------------------------------------------------- gists

    /// URL of the first page of the authenticated user's gists.
    pub fn gists_url(&self, since: Option<&str>) -> String {
        let mut u = self.url(&format!("/gists?per_page={PER_PAGE}"));
        if let Some(s) = since {
            u.push_str("&since=");
            u.push_str(&url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>());
        }
        u
    }

    pub fn starred_url(&self) -> String {
        self.url(&format!("/gists/starred?per_page={PER_PAGE}"))
    }

    /// Fetches one page of a gist listing (`url` comes from [`gists_url`],
    /// [`starred_url`] or a previous page's `next`).
    pub async fn list_page(
        &self,
        url: &str,
        token: &str,
        etag: Option<&str>,
    ) -> AppResult<Conditional<Vec<ApiGist>>> {
        if !url.starts_with(&self.api_base) {
            return Err(AppError::UnsafeUrl(url.to_string()));
        }
        self.conditional_get(url, token, etag).await
    }

    pub async fn get_gist(&self, token: &str, id: &str, etag: Option<&str>) -> AppResult<Conditional<ApiGist>> {
        self.conditional_get(&self.url(&format!("/gists/{}", enc(id))), token, etag).await
    }

    pub async fn get_revision(&self, token: &str, id: &str, sha: &str) -> AppResult<ApiGist> {
        self.get_json(&self.url(&format!("/gists/{}/{}", enc(id), enc(sha))), token).await
    }

    pub async fn create_gist(&self, token: &str, body: &CreateGistBody) -> AppResult<ApiGist> {
        let resp = self.send(self.req(Method::POST, &self.url("/gists"), token).json(body)).await?;
        Ok(resp.json().await?)
    }

    pub async fn update_gist(&self, token: &str, id: &str, body: &UpdateGistBody) -> AppResult<ApiGist> {
        let url = self.url(&format!("/gists/{}", enc(id)));
        let resp = self.send(self.req(Method::PATCH, &url, token).json(body)).await?;
        Ok(resp.json().await?)
    }

    pub async fn delete_gist(&self, token: &str, id: &str) -> AppResult<()> {
        let url = self.url(&format!("/gists/{}", enc(id)));
        self.send(self.req(Method::DELETE, &url, token)).await?;
        Ok(())
    }

    pub async fn star(&self, token: &str, id: &str, starred: bool) -> AppResult<()> {
        let url = self.url(&format!("/gists/{}/star", enc(id)));
        let m = if starred { Method::PUT } else { Method::DELETE };
        self.send(self.req(m, &url, token).body(Vec::<u8>::new())).await?;
        Ok(())
    }

    pub async fn is_starred(&self, token: &str, id: &str) -> AppResult<bool> {
        let url = self.url(&format!("/gists/{}/star", enc(id)));
        match self.send(self.req(Method::GET, &url, token)).await {
            Ok(_) => Ok(true),
            Err(AppError::NotFound(_)) => Ok(false),
            Err(e) => Err(e),
        }
    }

    pub async fn fork(&self, token: &str, id: &str) -> AppResult<ApiGist> {
        let url = self.url(&format!("/gists/{}/forks", enc(id)));
        let resp = self.send(self.req(Method::POST, &url, token).body(Vec::<u8>::new())).await?;
        Ok(resp.json().await?)
    }

    pub async fn list_forks(&self, token: &str, id: &str) -> AppResult<Vec<ApiFork>> {
        let first = self.url(&format!("/gists/{}/forks?per_page={PER_PAGE}", enc(id)));
        self.collect_pages(token, first, 10).await
    }

    // ------------------------------------------------------------- comments

    pub async fn list_comments(&self, token: &str, id: &str) -> AppResult<Vec<ApiComment>> {
        let first = self.url(&format!("/gists/{}/comments?per_page={PER_PAGE}", enc(id)));
        self.collect_pages(token, first, 30).await
    }

    pub async fn create_comment(&self, token: &str, id: &str, body: &str) -> AppResult<ApiComment> {
        let url = self.url(&format!("/gists/{}/comments", enc(id)));
        let resp = self
            .send(self.req(Method::POST, &url, token).json(&serde_json::json!({ "body": body })))
            .await?;
        Ok(resp.json().await?)
    }

    pub async fn update_comment(&self, token: &str, id: &str, comment_id: u64, body: &str) -> AppResult<ApiComment> {
        let url = self.url(&format!("/gists/{}/comments/{comment_id}", enc(id)));
        let resp = self
            .send(self.req(Method::PATCH, &url, token).json(&serde_json::json!({ "body": body })))
            .await?;
        Ok(resp.json().await?)
    }

    pub async fn delete_comment(&self, token: &str, id: &str, comment_id: u64) -> AppResult<()> {
        let url = self.url(&format!("/gists/{}/comments/{comment_id}", enc(id)));
        self.send(self.req(Method::DELETE, &url, token)).await?;
        Ok(())
    }

    async fn collect_pages<T: DeserializeOwned>(&self, token: &str, first: String, max_pages: usize) -> AppResult<Vec<T>> {
        let mut out = Vec::new();
        let mut next = Some(first);
        let mut pages = 0;
        while let Some(url) = next.take() {
            match self.conditional_get::<Vec<T>>(&url, token, None).await? {
                Conditional::Modified { value, next: n, .. } => {
                    out.extend(value);
                    next = n;
                }
                Conditional::NotModified => break,
            }
            pages += 1;
            if pages >= max_pages {
                break;
            }
        }
        Ok(out)
    }

    // ------------------------------------------------------------------ raw

    pub fn is_allowed_raw_url(&self, raw: &str) -> bool {
        is_allowed_origin(raw, &self.raw_origins)
    }

    /// Downloads the complete text of a gist file from its raw URL. No
    /// credentials are sent: raw gist URLs are capability URLs.
    pub async fn fetch_raw(&self, raw_url: &str) -> AppResult<String> {
        if !self.is_allowed_raw_url(raw_url) {
            return Err(AppError::UnsafeUrl(raw_url.to_string()));
        }
        let resp = self.send(self.http.get(raw_url).header(ACCEPT, "*/*")).await?;
        if let Some(len) = resp.content_length() {
            if len > MAX_RAW_BYTES {
                return Err(AppError::TooLarge(
                    "This file is larger than 10 MB. GitHub only provides it through git; clone the gist to get it.".into(),
                ));
            }
        }
        let bytes = resp.bytes().await?;
        if bytes.len() as u64 > MAX_RAW_BYTES {
            return Err(AppError::TooLarge("This file is larger than 10 MB.".into()));
        }
        String::from_utf8(bytes.to_vec())
            .map_err(|_| AppError::Other("This file is not valid UTF-8 text (binary content cannot be shown or copied).".into()))
    }
}

impl Default for GitHubClient {
    fn default() -> Self {
        Self::new()
    }
}

fn enc(segment: &str) -> String {
    // Gist ids and SHAs are hex, but never trust input when building paths.
    url::form_urlencoded::byte_serialize(segment.as_bytes()).collect()
}

/// Checks that `raw` parses as a URL whose origin is exactly one of `origins`.
pub fn is_allowed_origin(raw: &str, origins: &[String]) -> bool {
    let Ok(u) = url::Url::parse(raw) else { return false };
    if u.username() != "" || u.password().is_some() {
        return false;
    }
    let origin = u.origin().ascii_serialization();
    origins.iter().any(|o| o.trim_end_matches('/') == origin)
}

/// Parses an RFC 5988 `Link` header and returns the `rel="next"` URL, but only
/// if it points at the expected API origin.
pub fn parse_next_link(header: &str, api_base: &str) -> Option<String> {
    for part in header.split(',') {
        let mut segs = part.split(';');
        let url_part = segs.next()?.trim();
        let is_next = segs.any(|s| {
            let s = s.trim();
            s == "rel=\"next\"" || s == "rel=next"
        });
        if is_next {
            let u = url_part.trim_start_matches('<').trim_end_matches('>');
            if u.starts_with(api_base) {
                return Some(u.to_string());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn link_header_next_is_parsed_and_validated() {
        let h = r#"<https://api.github.com/gists?page=2>; rel="next", <https://api.github.com/gists?page=5>; rel="last""#;
        assert_eq!(parse_next_link(h, "https://api.github.com").as_deref(), Some("https://api.github.com/gists?page=2"));
        let evil = r#"<https://evil.example/gists?page=2>; rel="next""#;
        assert_eq!(parse_next_link(evil, "https://api.github.com"), None);
        let last_only = r#"<https://api.github.com/gists?page=1>; rel="prev""#;
        assert_eq!(parse_next_link(last_only, "https://api.github.com"), None);
    }

    #[test]
    fn raw_url_allowlist() {
        let o = vec![RAW_ORIGIN.to_string()];
        assert!(is_allowed_origin("https://gist.githubusercontent.com/u/abc/raw/sha/f.py", &o));
        assert!(!is_allowed_origin("http://gist.githubusercontent.com/u/abc/raw/sha/f.py", &o));
        assert!(!is_allowed_origin("https://gist.githubusercontent.com.evil.com/x", &o));
        assert!(!is_allowed_origin("https://user:pw@gist.githubusercontent.com/x", &o));
        assert!(!is_allowed_origin("file:///C:/Windows/win.ini", &o));
        assert!(!is_allowed_origin("not a url", &o));
    }

    #[test]
    fn gists_url_encodes_since() {
        let c = GitHubClient::new();
        assert_eq!(
            c.gists_url(Some("2024-01-01T00:00:00Z")),
            "https://api.github.com/gists?per_page=100&since=2024-01-01T00%3A00%3A00Z"
        );
    }
}
