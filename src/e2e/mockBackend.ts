// In-memory backend for browser UI tests (VITE_E2E=1 only; never bundled in
// production). Mirrors the Tauri command surface closely enough to exercise
// tabs, explorer, search, copy, drafts and restore. Persistence goes to
// localStorage so a page reload simulates an application restart.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";

type Json = Record<string, unknown>;
const LS = "gistdock.e2e.";
const load = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(LS + k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const save = (k: string, v: unknown) => localStorage.setItem(LS + k, JSON.stringify(v));

interface FGist {
  id: string;
  description: string;
  public: boolean;
  createdAt: string;
  updatedAt: string;
  files: { filename: string; language: string; content: string }[];
  isStarred: boolean;
  favorite: boolean;
  comments: number;
}

export const TRICKY = "def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n";

/** Plain text with CRLF line endings, tabs, trailing spaces and an ASCII table. */
export const PLAIN_TXT =
  "Daily standup summary\r\n=====================\r\n\r\nYesterday:\r\n  - Reviewed the release checklist  \r\n  - Fixed the\tCSV export bug\r\n\r\n| Task        | Owner | Status |\r\n|-------------|-------|--------|\r\n| Release     | Ana   | Done   |\r\n| Migration   | Raj   | Doing  |\r\n\r\nBlockers: none.\r\n";

export const PROMPT_MD =
  "Review the following change as a senior engineer who cares about correctness first and style second.\n\n## What to check\n\n- **Correctness:** edge cases, error handling and off-by-one errors.\n- **Security:** input validation, authorization checks and injection through SQL or HTML.\n- **Maintainability:** naming, duplication and tests that exercise the change.\n\n## How to respond\n\nStart with a two-sentence summary. Group findings by severity, quote the exact line, and suggest a fix in a `diff` block.\n\n```diff\n- if (items.length > 0) {\n+ if (items?.length) {\n```\n";

export const MOCK_COMMENT = {
  id: 7001,
  body: "Works well with the 2.3 changelog.\r\n\r\n- Tip: ask it to **group fixes by area**  \r\n\t(Editor, Sync, Settings) ✓",
  user: { login: "priya-n", avatarUrl: null },
  createdAt: "2026-11-30T10:00:00Z",
  updatedAt: "2026-11-30T10:00:00Z",
  authorAssociation: "NONE",
};

/** Extra realistic fixtures, only with ?extras=1 (default fixture counts stay unchanged). */
function extraFixtures(): FGist[] {
  return [
    {
      id: "g90001",
      description: "Daily standup summary",
      public: false,
      createdAt: "2026-11-30T09:00:00Z",
      updatedAt: "2026-11-30T09:00:00Z",
      files: [{ filename: "standup-summary.txt", language: "Text", content: PLAIN_TXT }],
      isStarred: false,
      favorite: false,
      comments: 0,
    },
    {
      id: "g90002",
      description: "Code review prompt — thorough and constructive",
      public: false,
      createdAt: "2026-11-29T09:00:00Z",
      updatedAt: "2026-12-01T08:00:00Z",
      files: [{ filename: "code-review-prompt.md", language: "Markdown", content: PROMPT_MD }],
      isStarred: true,
      favorite: false,
      comments: 5,
    },
    {
      // No description: the title comes from the filename (".txt" hidden in the Library).
      id: "g90003",
      description: "",
      public: false,
      createdAt: "2026-11-20T09:00:00Z",
      updatedAt: "2026-11-28T09:00:00Z",
      files: [{ filename: "Implementation-fix prompt.txt", language: "Text", content: LONG_TXT }],
      isStarred: false,
      favorite: false,
      comments: 0,
    },
  ];
}

const LONG_TXT =
  "IMPLEMENTATION-FIX PROMPT\n=========================\n\nRead the failing test first, then the code it exercises. Explain the root cause in two sentences before changing anything.\n\n" +
  Array.from({ length: 60 }, (_, i) => `Step ${i + 1}. Make one small, reviewable change, run the affected tests, and note what you verified before moving on.`).join("\n\n") +
  "\n";

function makeFixtures(n: number): FGist[] {
  const langs: [string, string][] = [["py", "Python"], ["js", "JavaScript"], ["sql", "SQL"], ["php", "PHP"], ["md", "Markdown"]];
  const out: FGist[] = [];
  for (let i = 0; i < n; i++) {
    const [ext, lang] = langs[i % langs.length];
    const files = [{ filename: `snippet${i}.${ext}`, language: lang, content: i === 0 ? TRICKY : `// snippet ${i}\nfunction needle_${i}() {\n  return "wp_postmeta ${i}";\n}\n` }];
    if (i % 4 === 0 && i !== 0) files.push({ filename: `helper${i}.${ext}`, language: lang, content: `// helper ${i}\nconst x = ${i};\n// wp_postmeta again\n` });
    const day = String(1 + (i % 28)).padStart(2, "0");
    out.push({
      id: `g${String(i).padStart(5, "0")}`,
      description: i === 0 ? "Tricky bytes (CRLF + Unicode)" : `Fixture gist ${i} ${lang} helper`,
      public: i % 3 === 0,
      createdAt: `2024-01-${day}T10:00:00Z`,
      updatedAt: `2025-0${1 + (i % 9)}-${day}T10:00:00Z`,
      files,
      isStarred: i % 7 === 0,
      favorite: false,
      comments: i % 5,
    });
  }
  return out;
}

/** Stand-in for the Rust built-in titles (those rules are tested in Rust): the first line, up to 7 words. */
function mockTitle(body: string): string {
  const line = body.replace(/\r/g, "").split("\n").map((l) => l.replace(/[#*_`>]/g, "").trim()).find(Boolean) ?? "";
  return line.split(/\s+/).slice(0, 7).join(" ").replace(/[.!?:;,]+$/, "") || "Empty comment";
}

function summary(g: FGist, usage: Json) {
  const u = (usage[g.id] as Json) ?? {};
  return {
    id: g.id,
    description: g.description,
    public: g.public,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
    comments: g.comments,
    htmlUrl: `https://gist.github.com/octo/${g.id}`,
    owner: { login: "octo", avatarUrl: "", htmlUrl: "" },
    files: g.files.map((f) => ({ filename: f.filename, language: f.language, size: f.content.length, rawUrl: `https://gist.githubusercontent.com/octo/${g.id}/raw/x/${f.filename}`, mimeType: null })),
    truncated: false,
    isMine: true,
    isStarred: g.isStarred,
    favorite: g.favorite,
    pinnedAt: g.favorite ? "2025-01-01T00:00:00Z" : null,
    tags: [],
    collectionIds: [],
    viewCount: (u.views as number) ?? 0,
    copyCount: (u.copies as number) ?? 0,
    lastViewedAt: (u.lastViewed as string) ?? null,
    lastCopiedAt: null,
    preview: g.files[0].content.split("\n").slice(0, 8).join("\n"),
    contentCached: true,
  };
}

function detail(g: FGist, usage: Json) {
  return {
    summary: summary(g, usage),
    files: g.files.map((f) => ({ filename: f.filename, language: f.language, size: f.content.length, rawUrl: null, mimeType: null, content: f.content, truncated: false, tooLarge: false, binary: false })),
    history: [{ version: `${g.id}v1`, committedAt: g.updatedAt, user: null, additions: 1, deletions: 0, total: 1 }],
    forkOf: null,
    forksCount: 0,
    offline: false,
    stale: false,
  };
}

function findMatches(line: string, q: string, matchCase: boolean, wholeWord: boolean): [number, number][] {
  const hay = matchCase ? line : line.toLowerCase();
  const needle = matchCase ? q : q.toLowerCase();
  const out: [number, number][] = [];
  let i = hay.indexOf(needle);
  const word = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);
  while (i >= 0) {
    const ok = !wholeWord || (!word(line[i - 1]) && !word(line[i + needle.length]));
    if (ok) out.push([i, needle.length]);
    i = hay.indexOf(needle, i + Math.max(1, needle.length));
  }
  return out;
}

export function install() {
  const n = Number(new URLSearchParams(location.search).get("gists") ?? load("count", 16));
  save("count", n);
  let gists: FGist[] = load("gists", null as FGist[] | null) ?? makeFixtures(n);
  if (new URLSearchParams(location.search).has("extras")) for (const x of extraFixtures()) if (!gists.some((g) => g.id === x.id)) gists.unshift(x);
  const persistGists = () => save("gists", gists);
  persistGists();
  let settings: Json = load("settings", {});
  const usage: Json = load("usage", {});
  const w = window as unknown as Json & { __copies: Json[]; __calls: string[]; __failDraftSaves?: boolean; __conflictNext?: boolean };
  w.__copies = [];
  w.__calls = [];
  // Simulates changes made on GitHub that the next sync brings into the local cache.
  (w as Json).__remote = {
    add: (g: FGist) => {
      gists.unshift(g);
      persistGists();
    },
    remove: (id: string) => {
      gists = gists.filter((g) => g.id !== id);
      persistGists();
    },
  };

  // Auth scenarios: ?auth=signed_out starts on the welcome screen; ?gh=none|signedout|single|multi
  // selects what GitHub CLI reports (changeable at runtime via window.__gh); ?clientid=none hides
  // the configured GitHub App.
  const qs = new URLSearchParams(location.search);
  const octo = { login: "octo", id: 1, name: "Octo Tester", avatarUrl: "", htmlUrl: "" };
  let auth: Json =
    qs.get("auth") === "signed_out"
      ? { state: "signed_out", account: null, tokenExpiresAt: null, canRefresh: false, source: "github_app", problem: null }
      : qs.get("auth") === "expired_gh"
        ? {
            state: "expired",
            account: octo,
            tokenExpiresAt: null,
            canRefresh: true,
            source: "gh_cli",
            problem: "GitHub rejected the GitHub CLI token for octo (expired or revoked). Run `gh auth login` in a terminal, then reconnect.",
          }
        : { state: "signed_in", account: octo, tokenExpiresAt: null, canRefresh: true, source: "github_app", problem: null };
  (w as Json).__gh = qs.get("gh") ?? "none";
  const ghAccounts: Record<string, Json[]> = {
    none: [],
    signedout: [],
    broken: [{ login: "octo", active: true, ok: false, tokenSource: "keyring", scopes: [], hasGistScope: true, problem: "HTTP 401: Bad credentials" }],
    single: [{ login: "octo", active: true, ok: true, tokenSource: "keyring", scopes: ["gist", "repo"], hasGistScope: true, problem: null }],
    multi: [
      { login: "octo", active: true, ok: true, tokenSource: "keyring", scopes: ["gist", "repo"], hasGistScope: true, problem: null },
      { login: "work-acct", active: false, ok: true, tokenSource: "keyring", scopes: ["repo"], hasGistScope: false, problem: null },
    ],
  };

  mockWindows("main");
  mockIPC(
    (cmd, rawArgs) => {
      const args = (rawArgs ?? {}) as Json;
      w.__calls.push(cmd);
      const byId = (id: unknown) => gists.find((g) => g.id === id);
      switch (cmd) {
        case "app_info":
          return { version: "1.2.3-e2e", dataDir: "(mock)", clientIdSource: qs.get("clientid") === "none" ? null : "settings", buildClientId: false, startMinimized: false, schemaVersion: 3, e2e: true };
        case "app_ready":
        case "record_view":
        case "ack_quit":
        case "auth_cancel":
        case "open_external":
        case "hide_quick_window":
        case "show_main_window":
          return null;
        case "auth_status":
          return auth;
        case "gh_cli_status": {
          const sc = String((w as Json).__gh);
          return { installed: sc !== "none", version: sc === "none" ? null : "2.104.0", accounts: ghAccounts[sc] ?? [], error: null };
        }
        case "auth_connect_gh_cli": {
          const login = String(args.login);
          (w as Json).__ghConnected = login;
          const acct = { ...octo, login, name: null };
          auth = { state: "signed_in", account: acct, tokenExpiresAt: null, canRefresh: true, source: "gh_cli", problem: null };
          return acct;
        }
        case "delete_gist":
          gists = gists.filter((g) => g.id !== args.id);
          persistGists();
          return null;
        case "auth_logout":
          auth = { state: "signed_out", account: null, tokenExpiresAt: null, canRefresh: false, source: "github_app", problem: null };
          return null;
        case "get_settings":
          return settings;
        case "update_settings":
          settings = { ...settings, ...(args.patch as Json) };
          save("settings", settings);
          return settings;
        case "list_gists":
          return gists.map((g) => summary(g, usage));
        case "get_gist": {
          const g = byId(args.id);
          if (!g) throw { kind: "not_found", message: "Not Found" };
          return detail(g, usage);
        }
        case "list_comments":
          // One realistic comment on the extras prompt (exact-copy test: Markdown, blank line, tab, trailing spaces).
          return String(args.id ?? args.gistId) === "g90002" ? [MOCK_COMMENT] : [];
        // Comment titles: user titles persist in localStorage; with window.__titleModel set, a
        // "local model" answers ~150 ms later through the comment-title://ready event.
        case "comment_titles": {
          if (settings.commentTitles === false) return [];
          const gistId = String(args.gistId);
          const mine = load<Record<string, string>>("titles", {});
          const model = (w as Json).__titleModel as string | undefined;
          const gen = ((w as Json).__titleGen = Number((w as Json).__titleGen ?? 0) + 1);
          return (args.comments as { id: number; body: string }[]).map((c) => {
            if (mine[c.id]) return { commentId: c.id, title: mine[c.id], source: "user", model: null, pending: false };
            const ai = settings.commentTitleProvider === "ollama" && !!model;
            if (ai)
              setTimeout(() => {
                if ((w as Json).__titleGen !== gen) return; // cancelled or superseded
                void emit("comment-title://ready", { gistId, commentId: c.id, title: `Model: ${mockTitle(c.body)}`, source: "ai", model, pending: false });
              }, 150);
            return { commentId: c.id, title: mockTitle(c.body), source: "builtin", model: null, pending: ai };
          });
        }
        case "cancel_comment_titles":
          (w as Json).__titleGen = Number((w as Json).__titleGen ?? 0) + 1;
          return null;
        case "set_comment_title": {
          const mine = load<Record<string, string>>("titles", {});
          const t = String(args.title ?? "").trim().replace(/s+/g, " ").slice(0, 80);
          if (t) mine[args.commentId as number] = t;
          else delete mine[args.commentId as number];
          save("titles", mine);
          return t
            ? { commentId: args.commentId, title: t, source: "user", model: null, pending: false }
            : { commentId: args.commentId, title: mockTitle(String(args.body)), source: "builtin", model: null, pending: false };
        }
        case "regenerate_comment_title": {
          const mine = load<Record<string, string>>("titles", {});
          delete mine[args.commentId as number];
          save("titles", mine);
          return { commentId: args.commentId, title: mockTitle(String(args.body)), source: "builtin", model: null, pending: false };
        }
        case "ollama_status": {
          const model = (w as Json).__titleModel as string | undefined;
          return model
            ? { running: true, version: "0.0.0-mock", models: [{ name: model, size: 2_500_000_000, parameterSize: "4.0B", quantization: "Q4_K_M" }], error: null }
            : { running: false, version: null, models: [], error: "Ollama is not running on this PC." };
        }
        case "list_forks":
        case "list_collections":
        case "list_tags":
        case "list_activity":
          return [];
        case "get_revision":
          return { version: args.sha, files: detail(byId(String(args.id))!, usage).files };
        case "sync_status":
        case "sync_now":
          // Like the real backend: after a sync the local cache changed, tell the UI.
          if (cmd === "sync_now")
            setTimeout(() => void (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: Json) => Promise<unknown> } }).__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "data://changed", payload: null }));
          return { status: { state: "idle", phase: null, done: 0, total: 0, lastSyncedAt: new Date().toISOString(), lastError: null, changed: 0, removed: 0 }, rateLimit: { remaining: 4999, limit: 5000, resetEpoch: 0 } };
        case "index_stats":
          return { gists: gists.length, indexed: gists.length - 3, pending: 3, unindexableFiles: 0 };
        case "cache_stats":
          return { gists: gists.length, filesCached: gists.length, contentBytes: 1000, dbBytes: 4096 };
        case "set_favorite": {
          const g = byId(args.id);
          if (g) g.favorite = !!args.favorite;
          persistGists();
          return null;
        }
        case "star_gist": {
          const g = byId(args.id);
          if (g) g.isStarred = !!args.starred;
          persistGists();
          return null;
        }
        case "copy_gist": {
          const g = byId(args.id)!;
          const mode = args.mode as string;
          const file = args.filename ? g.files.find((f) => f.filename === args.filename) : undefined;
          let text = "";
          if (mode === "gist_url") text = `https://gist.github.com/octo/${g.id}`;
          else if (mode === "file" || (mode === "auto" && (file || g.files.length === 1))) text = (file ?? g.files[0]).content;
          else text = g.files.map((f) => `===== ${f.filename} =====\n${f.content}`).join("\n");
          w.__copies.push({ id: g.id, mode, filename: args.filename ?? null, text });
          return { label: "Copied", chars: text.length, lines: text.split("\n").length };
        }
        case "copy_text":
          w.__copies.push({ id: args.gistId ?? null, mode: "text", filename: null, text: args.text });
          return null;
        case "read_clipboard":
          return "pasted from clipboard\n";
        case "search_content": {
          const q = String(args.query ?? "").trim();
          if (q.length < 3) return [];
          const opts = (args.options as Json) ?? { maxPerGist: 1 };
          const per = Number(opts.maxPerGist ?? 1);
          const hits: Json[] = [];
          for (const g of gists) {
            let found = 0;
            for (const f of g.files) {
              f.content.split("\n").forEach((line, i) => {
                for (const [col, len] of findMatches(line, q, !!opts.matchCase, !!opts.wholeWord)) {
                  if (found >= per) return;
                  hits.push({ gistId: g.id, filename: f.filename, line: i + 1, text: line.trim(), column: col, length: len, textOffset: line.length - line.trimStart().length });
                  found++;
                }
              });
            }
          }
          return hits;
        }
        case "get_workspace":
          return load("workspace", null as string | null);
        case "save_workspace":
          save("workspace", args.json);
          return null;
        case "save_draft": {
          if (w.__failDraftSaves) throw { kind: "db", message: "disk full (simulated)" };
          const drafts = load<Json[]>("drafts", []);
          const i = drafts.findIndex((d) => d.id === args.id);
          const rec = { id: args.id, gistId: args.gistId, baseUpdatedAt: args.baseUpdatedAt, payload: args.payload, revision: args.revision, updatedAt: new Date().toISOString() };
          let applied = true;
          if (i >= 0) {
            if ((drafts[i].revision as number) > (args.revision as number)) applied = false;
            else drafts[i] = rec;
          } else drafts.push(rec);
          save("drafts", drafts);
          return { id: args.id, revision: args.revision, savedAt: rec.updatedAt, applied };
        }
        case "list_drafts":
          return load<Json[]>("drafts", []);
        case "delete_draft": {
          const drafts = load<Json[]>("drafts", []).filter((d) => d.id !== args.id || (args.maxRevision != null && (d.revision as number) > (args.maxRevision as number)));
          save("drafts", drafts);
          return true;
        }
        case "delete_all_drafts": {
          const n2 = load<Json[]>("drafts", []).length;
          save("drafts", []);
          return n2;
        }
        case "draft_counts":
          return { mine: load<Json[]>("drafts", []).length, otherAccounts: 0 };
        case "update_gist": {
          const g = byId(args.id)!;
          const input = args.input as Json;
          if (w.__conflictNext && !input.force) {
            w.__conflictNext = false;
            g.updatedAt = new Date().toISOString();
            persistGists();
            throw { kind: "conflict", message: "This gist was changed on GitHub since you started editing." };
          }
          if (input.description != null) g.description = input.description as string;
          for (const f of input.files as Json[]) {
            const idx = g.files.findIndex((x) => x.filename === f.originalFilename);
            if (f.deleted) g.files.splice(idx, 1);
            else if (idx >= 0) g.files[idx] = { ...g.files[idx], filename: f.filename as string, content: (f.content as string) ?? g.files[idx].content };
            else g.files.push({ filename: f.filename as string, language: "Text", content: f.content as string });
          }
          g.updatedAt = new Date(Date.now() + 1000).toISOString();
          persistGists();
          return detail(g, usage);
        }
        case "create_gist": {
          const input = args.input as Json;
          const g: FGist = {
            id: `new${Date.now()}`,
            description: input.description as string,
            public: !!input.public,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            files: (input.files as Json[]).map((f) => ({ filename: f.filename as string, language: "Text", content: f.content as string })),
            isStarred: false,
            favorite: false,
            comments: 0,
          };
          gists = [g, ...gists];
          persistGists();
          (w as Json).__created = input;
          return detail(g, usage);
        }
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
}
