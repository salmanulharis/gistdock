// Typed wrappers around Tauri commands. The webview never sees tokens:
// every GitHub request is performed by the Rust backend.
import { invoke } from "@tauri-apps/api/core";
import type {
  Account,
  ActivityEntry,
  AppErrorShape,
  AppInfo,
  AuthStatus,
  GhCliStatus,
  CacheStats,
  Collection,
  Comment,
  ContentHit,
  CopyMode,
  CopyResult,
  DeviceCodeInfo,
  DraftRecord,
  DraftSaved,
  EditFileInput,
  IndexStats,
  OllamaStatus,
  TitleInfo,
  SearchOptions,
  ForkInfo,
  GistDetail,
  GistSummary,
  ImportResult,
  RevisionDetail,
  Settings,
  SmartFilter,
  SyncInfo,
  TagCount,
} from "./types";

export class AppError extends Error {
  kind: string;
  constructor(kind: string, message: string) {
    super(message);
    this.kind = kind;
  }
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e && typeof e === "object" && "kind" in e && "message" in e) {
    const s = e as AppErrorShape;
    return new AppError(s.kind, s.message);
  }
  return new AppError("other", e instanceof Error ? e.message : String(e));
}

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toAppError(e);
  }
}

export const api = {
  // app
  appInfo: () => call<AppInfo>("app_info"),
  appReady: () => call<void>("app_ready"),
  showMainWindow: () => call<void>("show_main_window"),
  hideQuickWindow: () => call<void>("hide_quick_window"),
  openExternal: (url: string) => call<void>("open_external", { url }),

  // auth
  authStatus: () => call<AuthStatus>("auth_status"),
  authStart: () => call<DeviceCodeInfo>("auth_start"),
  authPoll: () => call<Account>("auth_poll"),
  authCancel: () => call<void>("auth_cancel"),
  authLogout: () => call<void>("auth_logout"),
  ghCliStatus: () => call<GhCliStatus>("gh_cli_status"),
  authConnectGhCli: (login: string) => call<Account>("auth_connect_gh_cli", { login }),

  // gists
  listGists: () => call<GistSummary[]>("list_gists"),
  getGist: (id: string, force = false) => call<GistDetail>("get_gist", { id, force }),
  getRevision: (id: string, sha: string) => call<RevisionDetail>("get_revision", { id, sha }),
  createGist: (input: { description: string; public: boolean; files: { filename: string; content: string }[] }) =>
    call<GistDetail>("create_gist", { input }),
  updateGist: (
    id: string,
    input: { description: string | null; files: EditFileInput[]; baseUpdatedAt: string; force: boolean },
  ) => call<GistDetail>("update_gist", { id, input }),
  deleteGist: (id: string) => call<void>("delete_gist", { id }),
  starGist: (id: string, starred: boolean) => call<void>("star_gist", { id, starred }),
  forkGist: (id: string) => call<string>("fork_gist", { id }),
  listForks: (id: string) => call<ForkInfo[]>("list_forks", { id }),

  // comments
  listComments: (id: string) => call<Comment[]>("list_comments", { id }),
  createComment: (id: string, body: string) => call<Comment>("create_comment", { id, body }),
  updateComment: (id: string, commentId: number, body: string) =>
    call<Comment>("update_comment", { id, commentId, body }),
  deleteComment: (id: string, commentId: number) => call<void>("delete_comment", { id, commentId }),

  // comment titles (local metadata; generated on this PC only)
  commentTitles: (gistId: string, comments: { id: number; body: string }[]) =>
    call<TitleInfo[]>("comment_titles", { gistId, comments }),
  cancelCommentTitles: (gistId: string) => call<void>("cancel_comment_titles", { gistId }),
  regenerateCommentTitle: (gistId: string, commentId: number, body: string) =>
    call<TitleInfo>("regenerate_comment_title", { gistId, commentId, body }),
  setCommentTitle: (gistId: string, commentId: number, body: string, title: string | null) =>
    call<TitleInfo>("set_comment_title", { gistId, commentId, body, title }),
  ollamaStatus: () => call<OllamaStatus>("ollama_status"),

  // copy
  copyGist: (id: string, mode: CopyMode, filename?: string | null) =>
    call<CopyResult>("copy_gist", { id, mode, filename: filename ?? null }),
  copyText: (text: string, gistId?: string | null) => call<void>("copy_text", { text, gistId: gistId ?? null }),
  readClipboard: () => call<string>("read_clipboard"),

  // search & local metadata
  searchContent: (query: string, options?: SearchOptions) =>
    call<ContentHit[]>("search_content", { query, options: options ?? null }),
  indexStats: () => call<IndexStats>("index_stats"),
  cacheAllContents: () => call<number>("cache_all_contents"),

  // workspace & drafts (account scoped; save_draft resolves only after commit)
  getWorkspace: () => call<string | null>("get_workspace"),
  saveWorkspace: (json: string) => call<void>("save_workspace", { json }),
  saveDraft: (d: { id: string; gistId: string | null; baseUpdatedAt: string | null; payload: string; revision: number }) =>
    call<DraftSaved>("save_draft", d),
  listDrafts: () => call<DraftRecord[]>("list_drafts"),
  deleteDraft: (id: string, maxRevision?: number) => call<boolean>("delete_draft", { id, maxRevision: maxRevision ?? null }),
  deleteAllDrafts: () => call<number>("delete_all_drafts"),
  draftCounts: () => call<{ mine: number; otherAccounts: number }>("draft_counts"),
  ackQuit: (ok: boolean) => call<void>("ack_quit", { ok }),
  forceQuit: () => call<void>("force_quit"),
  recordView: (id: string) => call<void>("record_view", { id }),
  setFavorite: (id: string, favorite: boolean) => call<void>("set_favorite", { id, favorite }),
  setTags: (id: string, tags: string[]) => call<string[]>("set_tags", { id, tags }),
  listTags: () => call<TagCount[]>("list_tags"),
  listCollections: () => call<Collection[]>("list_collections"),
  createCollection: (input: CollectionInput) => call<number>("create_collection", { input }),
  updateCollection: (id: number, input: CollectionInput) => call<void>("update_collection", { id, input }),
  deleteCollection: (id: number) => call<void>("delete_collection", { id }),
  setCollectionMembership: (collectionId: number, gistIds: string[], member: boolean) =>
    call<void>("set_collection_membership", { collectionId, gistIds, member }),
  listActivity: (limit?: number) => call<ActivityEntry[]>("list_activity", { limit: limit ?? null }),
  clearActivity: () => call<void>("clear_activity"),

  // sync
  syncNow: (full = false) => call<SyncInfo>("sync_now", { full }),
  syncStatus: () => call<SyncInfo>("sync_status"),

  // settings
  getSettings: () => call<Partial<Settings>>("get_settings"),
  updateSettings: (patch: Partial<Settings>) => call<Partial<Settings>>("update_settings", { patch }),

  // storage
  cacheStats: () => call<CacheStats>("cache_stats"),
  clearCache: () => call<void>("clear_cache"),
  exportMetadata: () => call<string | null>("export_metadata"),
  importMetadata: (restoreSettings: boolean) => call<boolean>("import_metadata", { restoreSettings }),

  // files
  importFiles: () => call<ImportResult>("import_files"),
  downloadGistFiles: (id: string) => call<string | null>("download_gist_files", { id }),
  exportGist: (id: string, format: "json" | "markdown") => call<string | null>("export_gist", { id, format }),
};

export interface CollectionInput {
  name: string;
  color: string;
  icon: string | null;
  smartFilter: SmartFilter | null;
}
