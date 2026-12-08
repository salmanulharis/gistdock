// Types mirroring the Rust IPC models (serde camelCase).

export interface Owner {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
}

export interface FileMeta {
  filename: string;
  language: string | null;
  size: number;
  rawUrl: string | null;
  mimeType: string | null;
}

export interface GistSummary {
  id: string;
  description: string;
  public: boolean;
  createdAt: string;
  updatedAt: string;
  comments: number;
  htmlUrl: string;
  owner: Owner | null;
  files: FileMeta[];
  truncated: boolean;
  isMine: boolean;
  isStarred: boolean;
  favorite: boolean;
  pinnedAt: string | null;
  tags: string[];
  collectionIds: number[];
  viewCount: number;
  copyCount: number;
  lastViewedAt: string | null;
  lastCopiedAt: string | null;
  preview: string | null;
  contentCached: boolean;
}

export interface GistFile extends FileMeta {
  content: string | null;
  truncated: boolean;
  tooLarge: boolean;
  /** Binary content: never shown, copied or edited as text. */
  binary: boolean;
}

export interface HistoryEntry {
  version: string;
  committedAt: string | null;
  user: Owner | null;
  additions: number;
  deletions: number;
  total: number;
}

export interface GistDetail {
  summary: GistSummary;
  files: GistFile[];
  history: HistoryEntry[];
  forkOf: { id: string; htmlUrl: string | null; owner: Owner | null } | null;
  forksCount: number;
  offline: boolean;
  /** Cached contents are older than the latest listing (offline / signed out). */
  stale: boolean;
}

export interface RevisionDetail {
  version: string;
  files: GistFile[];
}

export interface ForkInfo {
  id: string;
  htmlUrl: string;
  owner: Owner | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface Comment {
  id: number;
  body: string;
  user: Owner | null;
  createdAt: string;
  updatedAt: string;
  authorAssociation: string | null;
}

export interface Account {
  login: string;
  id: number;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
}

export interface AuthStatus {
  state: "signed_in" | "signed_out" | "expired";
  account: Account | null;
  tokenExpiresAt: number | null;
  canRefresh: boolean;
  /** How the account is connected. */
  source: "github_app" | "gh_cli";
  /** Why the session stopped working (expired state only). */
  problem: string | null;
}

/** A GitHub CLI login on github.com (never includes a token). */
export interface GhAccount {
  login: string;
  active: boolean;
  ok: boolean;
  tokenSource: string | null;
  scopes: string[];
  hasGistScope: boolean;
  problem: string | null;
}

export interface GhCliStatus {
  installed: boolean;
  version: string | null;
  accounts: GhAccount[];
  error: string | null;
}

export interface DeviceCodeInfo {
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface SmartFilter {
  query?: string | null;
  visibility?: "public" | "secret" | null;
  languages: string[];
  tags: string[];
  starred?: boolean | null;
  minFiles?: number | null;
  updatedWithinDays?: number | null;
}

export interface Collection {
  id: number;
  name: string;
  color: string;
  icon: string | null;
  smartFilter: SmartFilter | null;
  createdAt: string;
  gistCount: number;
}

export interface ActivityEntry {
  id: number;
  kind: string;
  gistId: string | null;
  title: string;
  detail: string | null;
  at: string;
}

export interface ContentHit {
  gistId: string;
  filename: string | null;
  line: number | null;
  text: string | null;
  /** 0-based character column in the full line (multi-hit search only). */
  column?: number | null;
  length?: number | null;
  /** Character offset where `text` starts in the full line. */
  textOffset?: number | null;
}

export interface SearchOptions {
  maxPerGist: number;
  matchCase: boolean;
  wholeWord: boolean;
}

export interface IndexStats {
  gists: number;
  indexed: number;
  pending: number;
  unindexableFiles: number;
}

export interface DraftRecord {
  id: string;
  gistId: string | null;
  baseUpdatedAt: string | null;
  payload: string;
  revision: number;
  updatedAt: string;
}

export interface DraftSaved {
  id: string;
  revision: number;
  savedAt: string;
  applied: boolean;
}

export interface CacheStats {
  gists: number;
  filesCached: number;
  contentBytes: number;
  dbBytes: number;
}

export interface SyncStatus {
  state: "idle" | "syncing" | "error" | "offline" | "rate_limited" | "auth";
  phase: string | null;
  done: number;
  total: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  changed: number;
  removed: number;
}

export interface RateLimitInfo {
  remaining: number;
  limit: number;
  resetEpoch: number;
}

export interface SyncInfo {
  status: SyncStatus;
  rateLimit: RateLimitInfo;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  clientIdSource: "settings" | "build" | null;
  buildClientId: boolean;
  startMinimized: boolean;
  schemaVersion: number;
  e2e: boolean;
}

export interface CopyResult {
  label: string;
  chars: number;
  lines: number;
}

export type CopyMode = "auto" | "file" | "all" | "markdown" | "markdown_all" | "gist_url" | "raw_url" | "embed";

export interface ImportResult {
  files: { filename: string; content: string }[];
  skipped: string[];
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface EditFileInput {
  originalFilename: string | null;
  filename: string;
  content: string | null;
  deleted: boolean;
}

export type Theme = "system" | "light" | "dark";
export type Accent = "blue" | "indigo" | "violet" | "green" | "teal" | "orange" | "rose" | "slate";
export type Density = "comfortable" | "compact";
export type ViewMode = "cards" | "list";

export interface Settings {
  // Backend-typed
  launchOnStartup: boolean;
  minimizeToTray: boolean;
  closeToTray: boolean;
  backgroundSync: boolean;
  syncIntervalMinutes: number;
  cacheContents: boolean;
  copyMultiFile: "ask" | "all" | "first";
  copySeparator: "comment" | "plain";
  quickAccessEnabled: boolean;
  quickAccessShortcut: string;
  notifications: boolean;
  githubClientId: string | null;
  /** 1.2.3: a one-line title above each comment (local metadata only). */
  commentTitles: boolean;
  /** "builtin" (instant rules) or "ollama" (a model already installed in Ollama on this PC). */
  commentTitleProvider: "builtin" | "ollama";
  ollamaModel: string | null;
  // UI-only (persisted verbatim by the backend)
  theme: Theme;
  accent: Accent;
  uiFontSize: number;
  codeFont: string;
  codeFontSize: number;
  editorTheme: "auto" | "light" | "dark";
  density: Density;
  defaultView: ViewMode;
  defaultPage: string;
  wordWrap: boolean;
  lineNumbers: boolean;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  detailWidth: number;
  listColumns: string[];
  shortcuts: Record<string, string>;
  showPreviews: boolean;
  /** v1.1 workspace layout */
  previewTabs: boolean;
  startup: "restore" | "home";
  explorerWidth: number;
  explorerCollapsed: boolean;
  detailsPanelWidth: number;
  detailsOpenByDefault: boolean;
  /** Raw view uses the code font instead of the proportional UI font (ASCII tables etc.). */
  readingMono: boolean;
  /** 1.2.1: how Markdown files open (plain text always opens in Raw, code in Code). */
  markdownView: "raw" | "preview";
  /** 1.2.1: soft wrap in Raw view (Code view uses `wordWrap`). */
  rawWrap: boolean;
  /** v1.3 Library + Reader */
  libraryLayout: "list" | "cards";
  libraryExcerpts: boolean;
  /** Show `.txt` / `.md` in titles (hidden by default; display only). */
  showExtensions: boolean;
  libraryColumns: boolean;
  /** Preview width: Narrow 600 · Comfortable 680 · Wide 860 (default since 1.2.1) · Full; left-aligned. */
  readingWidth: "narrow" | "comfortable" | "wide" | "full";
  readingFont: "sans" | "serif";
  /** Gist sidebar beside readers (on by default since 1.2; off: Ctrl+B opens it over the reader). */
  libraryDocked: boolean;
  libraryDockedWidth: number;
  /** One-time layout migration marker (2 = design B defaults, 3 = 1.2.1 workspace defaults). */
  uiLayout?: number;
  searchPreview: boolean;
  searchPreviewWidth: number;
}

/** A comment's title, stored on this PC only (the comment itself is never changed). */
export interface TitleInfo {
  commentId: number;
  title: string;
  source: "builtin" | "ai" | "user";
  model: string | null;
  /** A local model is writing a better title. */
  pending: boolean;
}

export interface TitleReady extends TitleInfo {
  gistId: string;
}

export interface OllamaModel {
  name: string;
  size: number;
  parameterSize: string;
  quantization: string;
}

export interface OllamaStatus {
  running: boolean;
  version: string | null;
  /** Text models stored on this PC (cloud and embedding models are left out). */
  models: OllamaModel[];
  error: string | null;
}

export interface AppErrorShape {
  kind: string;
  message: string;
}
