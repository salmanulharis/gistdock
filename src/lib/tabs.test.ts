import { describe, expect, it } from "vitest";
import * as T from "./tabs";

const clean: T.DirtyCheck = () => false;
const ids = (s: T.TabsState) => s.tabs.map((t) => t.gistId ?? t.kind);

function open(s: T.TabsState, gist: string, mode: T.OpenMode = "preview", dirty: T.DirtyCheck = clean, previews = true) {
  return T.openGist(s, gist, mode, dirty, previews).state;
}

describe("opening gists", () => {
  it("reuses a clean preview tab and records the replaced tab for reopen", () => {
    let s = open(T.emptyTabs(), "a");
    expect(s.tabs[0].preview).toBe(true);
    s = open(s, "b");
    expect(ids(s)).toEqual(["b"]);
    expect(s.closed[0].gistId).toBe("a");
    s = T.reopenClosed(s);
    expect(ids(s).sort()).toEqual(["a", "b"]);
  });

  it("never replaces a preview tab that holds unsaved work", () => {
    let s = open(T.emptyTabs(), "a");
    const dirty: T.DirtyCheck = (t) => t.gistId === "a";
    s = open(s, "b", "preview", dirty);
    expect(ids(s)).toEqual(["a", "b"]);
    // nor one that is in edit mode
    let e = open(T.emptyTabs(), "x");
    e = T.updateTab(e, e.tabs[0].id, { editing: true });
    e = open(e, "y");
    expect(ids(e)).toEqual(["x", "y"]);
  });

  it("focuses an already open gist instead of duplicating it", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    s = open(s, "b", "permanent");
    s = open(s, "a");
    expect(ids(s)).toEqual(["a", "b"]);
    expect(s.tabs.find((t) => t.id === s.activeId)?.gistId).toBe("a");
  });

  it("opening permanently promotes an existing preview", () => {
    let s = open(T.emptyTabs(), "a");
    s = open(s, "a", "permanent");
    expect(s.tabs[0].preview).toBe(false);
  });

  it("background tabs do not steal focus; previews can be disabled", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    const active = s.activeId;
    s = open(s, "b", "background");
    expect(s.activeId).toBe(active);
    expect(s.tabs[1].preview).toBe(false);
    let p = open(T.emptyTabs(), "x", "preview", clean, false);
    p = open(p, "y", "preview", clean, false);
    expect(ids(p)).toEqual(["x", "y"]);
    expect(p.tabs.every((t) => !t.preview)).toBe(true);
  });

  it("inserts new tabs after the active one, never before pinned tabs", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    s = T.setPinned(s, s.tabs[0].id, true);
    s = open(s, "b", "permanent");
    s = T.activate(s, s.tabs[0].id); // pinned active
    s = open(s, "c", "permanent");
    expect(ids(s)).toEqual(["a", "c", "b"]);
    expect(s.tabs[0].pinned).toBe(true);
  });
});

describe("closing, pinning, moving", () => {
  const three = () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    s = open(s, "b", "permanent");
    s = open(s, "c", "permanent");
    return s;
  };

  it("activates the right neighbor, else the left (like Chrome)", () => {
    let s = three();
    s = T.activate(s, s.tabs[1].id);
    s = T.closeTabs(s, [s.tabs[1].id]);
    expect(s.tabs.find((t) => t.id === s.activeId)?.gistId).toBe("c");
    s = T.closeTabs(s, [s.activeId!]);
    expect(s.tabs.find((t) => t.id === s.activeId)?.gistId).toBe("a");
  });

  it("bulk close skips pinned and dirty tabs", () => {
    let s = three();
    s = T.setPinned(s, s.tabs.find((t) => t.gistId === "a")!.id, true);
    const dirty: T.DirtyCheck = (t) => t.gistId === "b";
    const { close, kept } = T.bulkCloseIds(s, "others", s.tabs.find((t) => t.gistId === "c")!.id, dirty);
    expect(close).toEqual([]);
    expect(kept.length).toBe(1);
    const saved = T.bulkCloseIds(s, "saved", null, dirty);
    expect(saved.close.map((id) => s.tabs.find((t) => t.id === id)?.gistId)).toEqual(["c"]);
    const right = T.bulkCloseIds(s, "right", s.tabs[0].id, clean);
    expect(right.close.length).toBe(2);
  });

  it("keeps pinned and unpinned groups separate when moving", () => {
    let s = three();
    s = T.setPinned(s, s.tabs[2].id, true); // c pinned -> first
    expect(ids(s)).toEqual(["c", "a", "b"]);
    s = T.moveTab(s, s.tabs.find((t) => t.gistId === "b")!.id, 0);
    expect(ids(s)).toEqual(["c", "b", "a"]);
    s = T.moveTab(s, s.tabs[0].id, 10);
    expect(ids(s)).toEqual(["c", "b", "a"]);
  });

  it("cycles and jumps by index", () => {
    let s = three();
    s = T.activateIndex(s, 0);
    s = T.cycle(s, -1);
    expect(s.tabs.find((t) => t.id === s.activeId)?.gistId).toBe("c");
    s = T.activateIndex(s, -1);
    expect(s.tabs.find((t) => t.id === s.activeId)?.gistId).toBe("c");
  });

  it("reopen focuses an already open gist rather than duplicating", () => {
    let s = three();
    const a = s.tabs[0].id;
    s = T.closeTabs(s, [a]);
    s = open(s, "a", "permanent");
    s = T.reopenClosed(s);
    expect(ids(s).filter((x) => x === "a").length).toBe(1);
  });
});

describe("back/forward history", () => {
  it("walks visited tabs and files, skipping closed tabs", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    const a = s.activeId!;
    s = T.recordFile(s, a, "x.py");
    s = open(s, "b", "permanent");
    s = open(s, "c", "permanent");
    expect(T.canGoBack(s)).toBe(true);
    s = T.closeTabs(s, [s.tabs.find((t) => t.gistId === "b")!.id]);
    let r = T.go(s, -1);
    expect(r.state.tabs.find((t) => t.id === r.state.activeId)?.gistId).toBe("a");
    expect(r.entry?.file).toBe("x.py");
    r = T.go(r.state, 1);
    expect(r.state.tabs.find((t) => t.id === r.state.activeId)?.gistId).toBe("c");
  });
});

describe("review regressions", () => {
  it("history keeps pointing at the same entry after closing an earlier tab", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    s = open(s, "b", "permanent");
    s = open(s, "c", "permanent");
    s = T.go(s, -1).state; // at b
    const bId = s.activeId;
    s = T.closeTabs(s, [s.tabs.find((t) => t.gistId === "a")!.id]);
    expect(s.activeId).toBe(bId);
    expect(s.history[s.histIndex].tabId).toBe(bId);
    s = T.go(s, 1).state;
    expect(s.tabs.find((t) => t.id === s.activeId)?.gistId).toBe("c");
  });

  it("reopen does not duplicate singletons, search tabs or draft tabs", () => {
    let s = T.openSingleton(T.emptyTabs(), "settings").state;
    s = T.closeTabs(s, [s.activeId!]);
    s = T.openSingleton(s, "settings").state;
    s = T.reopenClosed(s);
    expect(s.tabs.filter((t) => t.kind === "settings").length).toBe(1);
    let d = T.openTab(T.emptyTabs(), T.makeTab("new", { draftId: "d1", editing: true })).state;
    d = T.closeTabs(d, [d.activeId!]);
    d = T.openTab(d, T.makeTab("new", { draftId: "d1", editing: true })).state;
    d = T.reopenClosed(d);
    expect(d.tabs.filter((t) => t.draftId === "d1").length).toBe(1);
  });
});

describe("deleted gists", () => {
  it("forgetGist removes a gist from the reopen history only", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    s = open(s, "b", "permanent");
    s = T.closeTabs(s, [s.tabs[0].id]);
    s = T.closeTabs(s, [s.tabs[0].id]);
    expect(s.closed.map((t) => t.gistId)).toEqual(["b", "a"]);
    s = T.forgetGist(s, "b");
    expect(s.closed.map((t) => t.gistId)).toEqual(["a"]);
    s = T.reopenClosed(s);
    expect(ids(s)).toEqual(["a"]);
    expect(T.forgetGist(s, "zzz")).toBe(s);
  });
});

describe("persistence", () => {
  it("round-trips and sanitizes restored state", () => {
    let s = open(T.emptyTabs(), "a", "permanent");
    s = open(s, "b");
    s = T.updateTab(s, s.activeId!, { jump: { file: "f", line: 1, nonce: 1 } });
    const restored = T.deserialize(JSON.parse(JSON.stringify(T.serialize(s))));
    expect(ids(restored)).toEqual(["a", "b"]);
    expect(restored.tabs.every((t) => t.jump === undefined)).toBe(true);
    expect(restored.activeId).toBe(s.activeId);
  });

  it("drops malformed tabs, duplicate gists and extra previews", () => {
    const bad = {
      version: 1,
      activeId: "zz",
      closed: [],
      tabs: [
        { id: "1", kind: "gist", gistId: "a", preview: true, files: {} },
        { id: "2", kind: "gist", gistId: "a" },
        { id: "3", kind: "gist" },
        { id: "4", kind: "bogus" },
        { id: "5", kind: "gist", gistId: "b", preview: true, draftId: "d" },
        { id: "6", kind: "home", pinned: true },
      ],
    };
    const r = T.deserialize(bad);
    expect(r.tabs.map((t) => t.id)).toEqual(["6", "1", "5"]);
    expect(r.tabs.find((t) => t.id === "5")?.preview).toBe(false);
    expect(r.activeId).toBe("6");
    expect(T.deserialize(null).tabs).toEqual([]);
    expect(T.deserialize({ version: 2 }).tabs).toEqual([]);
  });
});

describe("Library tab (v1.3 migration)", () => {
  // The real v1.2 workspace shape: a pinned gist, Home, gists, Collections, Settings.
  const v12 = {
    version: 1,
    activeId: "home1",
    closed: [
      { id: "c1", kind: "search", files: {}, search: { query: "compatibility", filters: {}, matchCase: false, wholeWord: false, collapsed: [], scrollTop: 0 } },
      { id: "c2", kind: "home", files: {} },
      { id: "c3", kind: "browse", files: {} },
    ],
    tabs: [
      { id: "p1", kind: "gist", gistId: "a", pinned: true, files: {} },
      { id: "home1", kind: "home", files: {} },
      { id: "g1", kind: "gist", gistId: "b", files: { "x.txt": { scrollTop: 120, anchor: 5, head: 9, mode: "preview" } } },
      { id: "s1", kind: "search", files: {}, search: { query: "nonce", filters: {}, matchCase: true, wholeWord: false, collapsed: ["b"], scrollTop: 300, within: "contents" } },
      { id: "s2", kind: "search", files: {}, search: { query: "docker", filters: {}, matchCase: false, wholeWord: true, collapsed: [], scrollTop: 0 } },
      { id: "br", kind: "browse", files: {} },
      { id: "d1", kind: "gist", gistId: "c", draftId: "draft-1", editing: true, files: {} },
      { id: "set", kind: "settings", files: {} },
    ],
  };

  it("Home and Browse become one pinned Library tab, first; everything else is kept", () => {
    const s = T.ensureLibrary(T.deserialize(v12));
    expect(s.tabs[0].kind).toBe("library");
    expect(s.tabs[0].pinned).toBe(true);
    expect(s.tabs.filter((t) => t.kind === "library")).toHaveLength(1);
    expect(s.tabs.map((t) => t.id).slice(1)).toEqual(["p1", "g1", "s1", "s2", "d1", "set"]);
    expect(s.activeId).toBe(s.tabs[0].id); // Home was active → the Library is
    // Search tabs keep their own query, options, folds and scroll.
    expect(s.tabs.find((t) => t.id === "s1")?.search).toEqual(v12.tabs[3].search);
    expect(s.tabs.find((t) => t.id === "s2")?.search?.query).toBe("docker");
    // Reader position and drafts untouched.
    expect(s.tabs.find((t) => t.id === "g1")?.files["x.txt"]).toEqual({ scrollTop: 120, anchor: 5, head: 9, mode: "preview" });
    expect(s.tabs.find((t) => t.id === "d1")).toMatchObject({ draftId: "draft-1", editing: true });
    // Closed Home/Browse entries are dropped; closed searches stay reopenable.
    expect(s.closed.map((t) => t.id)).toEqual(["c1"]);
  });

  it("is idempotent and keeps the active tab when it was not Home/Browse", () => {
    const base = T.deserialize({ ...v12, activeId: "g1" });
    const once = T.ensureLibrary(base);
    expect(once.activeId).toBe("g1");
    expect(T.ensureLibrary(once)).toBe(once);
    const round = T.ensureLibrary(T.deserialize(JSON.parse(JSON.stringify(T.serialize(once)))));
    expect(round.tabs.map((t) => t.id)).toEqual(once.tabs.map((t) => t.id));
  });

  it("an empty workspace gets the Library", () => {
    const s = T.ensureLibrary(T.emptyTabs());
    expect(s.tabs.map((t) => t.kind)).toEqual(["library"]);
    expect(s.activeId).toBe(s.tabs[0].id);
  });

  it("the Library cannot be closed, unpinned or moved; others cannot move before it", () => {
    let s = T.ensureLibrary(T.deserialize(v12));
    const lib = s.tabs[0].id;
    expect(T.closeTabs(s, [lib]).tabs[0].id).toBe(lib);
    expect(T.setPinned(s, lib, false)).toBe(s);
    expect(T.moveTab(s, lib, 4)).toBe(s);
    s = T.moveTab(s, "p1", 0);
    expect(s.tabs[0].id).toBe(lib);
    s = T.setPinned(s, "g1", true);
    expect(s.tabs.map((t) => t.id).slice(0, 3)).toEqual([lib, "p1", "g1"]);
    expect(T.bulkCloseIds(s, "others", "set", () => false).close).not.toContain(lib);
  });

  it("opening Home or Browse focuses the Library; Ctrl+1 is the Library", () => {
    let s = T.ensureLibrary(T.deserialize({ ...v12, activeId: "g1" }));
    const lib = s.tabs[0].id;
    expect(T.openSingleton(s, "browse").state.activeId).toBe(lib);
    expect(T.openSingleton(s, "home").state.activeId).toBe(lib);
    expect(T.openSingleton(s, "browse").state.tabs).toHaveLength(s.tabs.length);
    s = T.activateIndex(s, 0);
    expect(s.activeId).toBe(lib);
  });

  it("gists opened from the Library open at the end, in the order opened", () => {
    let s = T.ensureLibrary(T.emptyTabs());
    for (const g of ["a", "b", "c"]) {
      s = open(s, g, "permanent");
      s = T.activateIndex(s, 0); // back to the Library
    }
    expect(ids(s)).toEqual(["library", "a", "b", "c"]);
    s = T.activateIndex(s, 1);
    s = open(s, "d", "permanent"); // from a reader: right after it, as before
    expect(ids(s)).toEqual(["library", "a", "d", "b", "c"]);
  });

  it("several Search tabs reopen independently", () => {
    let s = T.ensureLibrary(T.deserialize(v12));
    s = T.closeTabs(s, ["s1"]);
    s = T.reopenClosed(s);
    expect(s.tabs.filter((t) => t.kind === "search").map((t) => t.search?.query).sort()).toEqual(["docker", "nonce"]);
  });
});
