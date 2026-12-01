import { describe, expect, it } from "vitest";
import * as G from "./gist";
import {
  activeFilterCount,
  applyFilters,
  collectionMembers,
  DEFAULT_FILTERS,
  gistTitle,
  languageStats,
  matchesSmart,
  parseQuery,
  pinnedFirst,
  primaryLanguage,
  sortGists,
} from "./gist";
import type { Collection, GistSummary } from "./types";

const NOW = Date.parse("2025-06-01T00:00:00Z");

function g(p: Partial<GistSummary> & { id: string }): GistSummary {
  return {
    description: "",
    public: false,
    createdAt: "2025-01-01T00:00:00Z",
    updatedAt: "2025-05-01T00:00:00Z",
    comments: 0,
    htmlUrl: `https://gist.github.com/o/${p.id}`,
    owner: { login: "octo", avatarUrl: "", htmlUrl: "" },
    files: [{ filename: "a.txt", language: "Text", size: 10, rawUrl: null, mimeType: null }],
    truncated: false,
    isMine: true,
    isStarred: false,
    favorite: false,
    pinnedAt: null,
    tags: [],
    collectionIds: [],
    viewCount: 0,
    copyCount: 0,
    lastViewedAt: null,
    lastCopiedAt: null,
    preview: null,
    contentCached: false,
    ...p,
  };
}

const py = g({
  id: "py",
  description: "Retry decorator",
  files: [{ filename: "retry.py", language: "Python", size: 900, rawUrl: null, mimeType: null }],
  tags: ["utils"],
  updatedAt: "2025-05-30T00:00:00Z",
  copyCount: 5,
});
const wp = g({
  id: "wp",
  description: "WordPress: disable emojis",
  public: true,
  files: [
    { filename: "functions.php", language: "PHP", size: 400, rawUrl: null, mimeType: null },
    { filename: "README.md", language: "Markdown", size: 100, rawUrl: null, mimeType: null },
  ],
  tags: ["wp"],
  isStarred: true,
  updatedAt: "2024-01-01T00:00:00Z",
  createdAt: "2023-01-01T00:00:00Z",
});
const sql = g({
  id: "sql",
  description: "",
  files: [{ filename: "orphans.sql", language: "SQL", size: 50, rawUrl: null, mimeType: null }],
  favorite: true,
  lastViewedAt: "2025-05-31T00:00:00Z",
});
const all = [py, wp, sql];

describe("presentation", () => {
  it("titles fall back to the first filename", () => {
    expect(gistTitle(py)).toBe("Retry decorator");
    expect(gistTitle(sql)).toBe("orphans.sql");
    expect(gistTitle(g({ id: "x", files: [] }))).toBe("Untitled gist");
  });
  it("primary language is weighted by size", () => {
    expect(primaryLanguage(wp)).toBe("PHP");
  });
  it("language stats count primary languages", () => {
    expect(languageStats(all).map((s) => s.language)).toEqual(expect.arrayContaining(["Python", "PHP", "SQL"]));
  });
});

describe("query parsing", () => {
  it("separates qualifiers from free text", () => {
    const q = parseQuery('lang:python tag:#utils is:secret ext:.py file:retry "exact phrase" foo');
    expect(q.lang).toEqual(["python"]);
    expect(q.tag).toEqual(["utils"]);
    expect(q.is).toEqual(["secret"]);
    expect(q.ext).toEqual(["py"]);
    expect(q.file).toEqual(["retry"]);
    expect(q.text).toBe("exact phrase foo");
  });
});

describe("filtering", () => {
  const f = (patch: Partial<typeof DEFAULT_FILTERS>) => applyFilters(all, { ...DEFAULT_FILTERS, ...patch }, undefined, undefined, NOW).map((x) => x.id);
  it("free text matches description, filenames, tags and languages", () => {
    expect(f({ query: "emoji" })).toEqual(["wp"]);
    expect(f({ query: "orphans" })).toEqual(["sql"]);
    expect(f({ query: "#utils" })).toEqual(["py"]);
    expect(f({ query: "php" })).toEqual(["wp"]);
  });
  it("all terms must match (AND)", () => {
    expect(f({ query: "wordpress python" })).toEqual([]);
  });
  it("qualifiers", () => {
    expect(f({ query: "lang:sql" })).toEqual(["sql"]);
    expect(f({ query: "is:public" })).toEqual(["wp"]);
    expect(f({ query: "is:fav" })).toEqual(["sql"]);
    expect(f({ query: "ext:md" })).toEqual(["wp"]);
  });
  it("content hits extend free-text matches", () => {
    const r = applyFilters(all, { ...DEFAULT_FILTERS, query: "wp_postmeta" }, new Set(["sql"]), undefined, NOW);
    expect(r.map((x) => x.id)).toEqual(["sql"]);
  });
  it("structured filters", () => {
    expect(f({ visibility: "secret" })).toEqual(["py", "sql"]);
    expect(f({ starredOnly: true })).toEqual(["wp"]);
    expect(f({ languages: ["Python", "SQL"] })).toEqual(["py", "sql"]);
    expect(f({ minFiles: 2 })).toEqual(["wp"]);
    expect(f({ updated: "7d" })).toEqual(["py"]);
    expect(f({ tags: ["wp"] })).toEqual(["wp"]);
  });
  it("counts active filters", () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, visibility: "public", languages: ["Go"] })).toBe(2);
  });
});

describe("sorting", () => {
  it("by updated, created, alpha, copied, accessed", () => {
    expect(sortGists(all, "updated").map((x) => x.id)).toEqual(["py", "sql", "wp"]);
    expect(sortGists(all, "created", "asc")[0].id).toBe("wp");
    expect(sortGists(all, "alpha").map((x) => x.id)).toEqual(["sql", "py", "wp"]);
    expect(sortGists(all, "copied")[0].id).toBe("py");
    expect(sortGists(all, "accessed")[0].id).toBe("sql");
  });
  it("pins favorites first without reordering the rest", () => {
    expect(pinnedFirst([py, wp, sql]).map((x) => x.id)).toEqual(["sql", "py", "wp"]);
  });
});

describe("smart collections", () => {
  it("evaluate rules", () => {
    expect(matchesSmart(wp, { languages: ["php"], tags: [] }, NOW)).toBe(true);
    expect(matchesSmart(py, { languages: [], tags: [], visibility: "public" }, NOW)).toBe(false);
    expect(matchesSmart(py, { languages: [], tags: [], updatedWithinDays: 7 }, NOW)).toBe(true);
    expect(matchesSmart(py, { languages: [], tags: [], query: "retry" }, NOW)).toBe(true);
  });
  it("manual vs smart membership", () => {
    const manual: Collection = { id: 1, name: "M", color: "blue", icon: null, smartFilter: null, createdAt: "", gistCount: 1 };
    const withMember = [{ ...py, collectionIds: [1] }, wp];
    expect(collectionMembers(manual, withMember).map((x) => x.id)).toEqual(["py"]);
    const smart: Collection = { ...manual, id: 2, smartFilter: { languages: [], tags: [], starred: true } };
    expect(collectionMembers(smart, all).map((x) => x.id)).toEqual(["wp"]);
  });
});

describe("Library display", () => {
  const f = (filename: string, size = 10) => ({ filename, language: null, size, rawUrl: null, mimeType: null });
  it("hides .txt / .md in titles unless asked, never other extensions", () => {
    expect(G.displayTitle({ description: "", files: [f("Implementation-fix prompt.txt")] })).toBe("Implementation-fix prompt");
    expect(G.displayTitle({ description: "", files: [f("README.MD")] })).toBe("README");
    expect(G.displayTitle({ description: "", files: [f("notes.md")] }, true)).toBe("notes.md");
    expect(G.displayTitle({ description: "", files: [f("query.sql")] })).toBe("query.sql");
    expect(G.displayTitle({ description: "A described gist", files: [f("a.txt")] })).toBe("A described gist");
    expect(G.displayTitle({ description: "", files: [f(".md")] })).toBe(".md");
  });

  const ex = (preview: string, filename = "Prompt.txt", description = "") => G.excerptOf({ description, files: [f(filename)], preview });
  it("excerpt skips headings, separators, fences, labels and title repeats", () => {
    expect(ex("# Prompt\n\n---\nYou are a senior reviewer. Read the code.")).toBe("You are a senior reviewer. Read the code.");
    expect(ex("PROMPT\n=====\n\n```\ncode here\n```\nReal sentence here.", "prompt.txt")).toBe("Real sentence here.");
    expect(ex("Step 1:\n- **Bold** item with [a link](http://x) and `code`")).toBe("Bold item with a link and code");
    expect(ex("> Quoted *emphasis* text")).toBe("Quoted emphasis text");
    expect(ex("| a | b |\n|---|---|\n")).toBe("| a | b |");
    expect(ex("\n\n   \n")).toBeNull();
    expect(G.excerptOf({ description: "", files: [f("a.txt")], preview: null })).toBeNull();
    expect(ex("x".repeat(400))!.length).toBe(240);
  });
});
