import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS } from "./gist";
import { buildCreateInput, buildEditInput, draftFromDetail, isDraftDirty, newDraft, newFile, validateDraft } from "./draft";
import { groupRows } from "./explorer";
import { DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, LIST_KEYS, findConflicts } from "./shortcuts";
import { migrateSettings } from "@/stores/settings";
import { migrateScopes, type ScopeState } from "@/stores/explorer";
import type { GistDetail, GistSummary } from "./types";

function detail(files: { name: string; content: string | null; truncated?: boolean }[]): GistDetail {
  return {
    summary: { id: "g", description: "desc", public: true, updatedAt: "2025-01-01T00:00:00Z" } as GistSummary,
    files: files.map((f) => ({
      filename: f.name,
      language: null,
      size: 1,
      rawUrl: null,
      mimeType: null,
      content: f.content,
      truncated: !!f.truncated,
      tooLarge: false,
      binary: false,
    })),
    history: [],
    forkOf: null,
    forksCount: 0,
    offline: false,
    stale: false,
  };
}

describe("drafts", () => {
  it("a fresh edit draft is clean; any change makes it dirty", () => {
    const d = draftFromDetail(detail([{ name: "a.py", content: "x\r\n" }]));
    expect(isDraftDirty(d)).toBe(false);
    expect(isDraftDirty({ ...d, description: "new" })).toBe(true);
    expect(isDraftDirty({ ...d, files: d.files.map((f) => ({ ...f, content: "y" })) })).toBe(true);
    expect(isDraftDirty({ ...d, files: d.files.map((f) => ({ ...f, deleted: true })) })).toBe(true);
    expect(isDraftDirty({ ...d, files: [...d.files, newFile("b.md", "#")] })).toBe(true);
  });

  it("new drafts default to Secret", () => {
    expect(newDraft().isPublic).toBe(false);
    expect(buildCreateInput(newDraft([{ filename: "", content: "SELECT 1" }])).public).toBe(false);
  });

  it("edit input sends only changes and never sends locked (truncated) files", () => {
    const d = draftFromDetail(detail([{ name: "a.py", content: "1" }, { name: "big.log", content: "partial", truncated: true }, { name: "c.txt", content: "c" }]));
    expect(d.files[1].locked).toBe(true);
    const edited = {
      ...d,
      files: d.files.map((f) => (f.filename === "a.py" ? { ...f, content: "2" } : f.filename === "c.txt" ? { ...f, deleted: true } : f)),
    };
    const input = buildEditInput(edited);
    expect(input.description).toBeNull();
    expect(input.files).toEqual([
      { originalFilename: "a.py", filename: "a.py", content: "2", deleted: false },
      { originalFilename: "big.log", filename: "big.log", content: null, deleted: false },
      { originalFilename: "c.txt", filename: "c.txt", content: null, deleted: true },
    ]);
  });

  it("validates empty files, duplicates and slashes", () => {
    expect(validateDraft(newDraft())?.message).toMatch(/empty/);
    const dup = { ...newDraft(), files: [newFile("a.txt", "1"), newFile("A.txt", "2")] };
    expect(validateDraft(dup)?.message).toMatch(/twice/);
    expect(validateDraft({ ...newDraft(), files: [newFile("x/y.txt", "1")] })?.message).toMatch(/valid/);
    expect(validateDraft({ ...newDraft(), files: [newFile("", "print(1)")] })).toBeNull();
  });
});

describe("explorer grouping", () => {
  const now = Date.parse("2025-06-15T12:00:00Z");
  const g = (id: string, updatedAt: string, pub = false, lang = "Python", collectionIds: number[] = []): GistSummary =>
    ({ id, updatedAt, public: pub, files: [{ filename: `${id}.py`, language: lang, size: 1, rawUrl: null, mimeType: null }], collectionIds, tags: [] }) as unknown as GistSummary;
  const gists = [g("a", "2025-06-15T09:00:00Z"), g("b", "2025-06-12T09:00:00Z", true, "SQL", [1]), g("c", "2023-01-01T00:00:00Z", true)];

  it("groups by date into ordered buckets with counts", () => {
    const rows = groupRows(gists, "date", new Set(), [], now);
    expect(rows.filter((r) => r.type === "header").map((r) => (r.type === "header" ? `${r.label}:${r.count}` : ""))).toEqual(["Today:1", "This week:1", "Older:1"]);
  });

  it("collapsed groups hide their rows but keep the header", () => {
    const rows = groupRows(gists, "visibility", new Set(["public"]), [], now);
    expect(rows.map((r) => (r.type === "header" ? r.label : r.gist.id))).toEqual(["Secret", "a", "Public"]);
  });

  it("groups by collection, including gists in none", () => {
    const rows = groupRows(gists, "collection", new Set(), [{ id: 1, name: "SQL Queries" } as never], now);
    expect(rows.filter((r) => r.type === "header").map((r) => (r.type === "header" ? r.label : ""))).toEqual(["SQL Queries", "Not in a collection"]);
  });
});

describe("shortcut preservation", () => {
  it("keeps every v1.0 default binding unchanged", () => {
    expect(DEFAULT_SHORTCUTS).toMatchObject({
      palette: "Ctrl+K",
      newGist: "Ctrl+N",
      search: "Ctrl+F",
      refresh: "Ctrl+R",
      copyCurrent: "Ctrl+Shift+C",
      toggleSidebar: "Ctrl+B",
      editCurrent: "Ctrl+E",
      favoriteCurrent: "Ctrl+D",
      toggleView: "Ctrl+Shift+L",
      openSettings: "Ctrl+,",
    });
    expect(LIST_KEYS.find((k) => k.keys === "Ctrl+Enter")?.label).toBe("Copy");
    expect(LIST_KEYS.find((k) => k.keys === "Shift+Enter")?.label).toBe("Copy as Markdown");
  });

  it("has no conflicting defaults, including fixed keys", () => {
    expect(findConflicts(DEFAULT_SHORTCUTS)).toEqual([]);
    const all = { ...DEFAULT_SHORTCUTS, ...Object.fromEntries(FIXED_SHORTCUTS.map((f, i) => [`fixed${i}`, f.keys])) };
    expect(findConflicts(all)).toEqual([]);
  });
});

describe("settings migration (v1.0 → v1.1)", () => {
  it("maps old keys without removing them", () => {
    const old = { sidebarWidth: 250, sidebarCollapsed: true, detailWidth: 600, defaultPage: "mine" } as never;
    const m = migrateSettings(old);
    expect(m.explorerWidth).toBe(250);
    expect(m.explorerCollapsed).toBe(true);
    expect(m.detailsPanelWidth).toBe(360);
    expect(m.startup).toBe("restore");
    expect((m as Record<string, unknown>).sidebarWidth).toBe(250); // old key preserved for rollback
  });
  it("does not override new keys that already exist", () => {
    expect(migrateSettings({ sidebarWidth: 250, explorerWidth: 300 } as never).explorerWidth).toBe(300);
  });
});

describe("explorer state migration (1.2.2: Library search apart from the sidebar filter)", () => {
  const old = {
    mine: { filters: { ...DEFAULT_FILTERS, query: "aud", sort: "created", languages: ["PHP"] }, group: "none", collapsed: [], scrollTop: 0 },
  } as unknown as Partial<Record<"mine", ScopeState>>;

  it("moves the shared text to the Library search and keeps the preferences", () => {
    const m = migrateScopes(old, 1).mine!;
    expect(m.libQuery).toBe("aud");
    expect(m.filters.query).toBe("");
    expect(m.filters.sort).toBe("created");
    expect(m.filters.languages).toEqual(["PHP"]);
    expect(m.group).toBe("none");
  });

  it("leaves already-migrated state alone", () => {
    const now = { mine: { ...old.mine!, filters: { ...old.mine!.filters, query: "sidebar" }, libQuery: "library" } };
    const m = migrateScopes(now, 2).mine!;
    expect(m.filters.query).toBe("sidebar");
    expect(m.libQuery).toBe("library");
  });
});
