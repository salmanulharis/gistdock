import { describe, expect, it } from "vitest";
import { allowedInEditable, eventToShortcut, findConflicts, normalizeShortcut, resolveShortcuts, shortcutKeys } from "./shortcuts";
import { buildReply, commentUrl, insertMention, mentionAt, mentionCandidates, quoteBody } from "./comments";
import { detectLanguage, isPlainTextFile, isReadableFile, languageBadge, languageColor, languageFromFilename } from "./languages";
import { diffFile } from "./diff";
import { formatBytes, relativeTime, shortTime } from "./utils";

const ev = (key: string, code: string, mods: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {}) => ({
  key,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe("shortcuts", () => {
  it("normalizes order and aliases", () => {
    expect(normalizeShortcut("shift+ctrl+k")).toBe("Ctrl+Shift+K");
    expect(normalizeShortcut("CommandOrControl+Alt+space")).toBe("Ctrl+Alt+Space");
  });
  it("converts events using physical letter keys", () => {
    expect(eventToShortcut(ev("K", "KeyK", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+K");
    expect(eventToShortcut(ev(" ", "Space", { ctrlKey: true, altKey: true }))).toBe("Ctrl+Alt+Space");
    expect(eventToShortcut(ev("Control", "ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(eventToShortcut(ev(",", "Comma", { ctrlKey: true }))).toBe("Ctrl+,");
  });
  it("never steals editor shortcuts", () => {
    expect(allowedInEditable("Ctrl+K")).toBe(true);
    expect(allowedInEditable("Ctrl+C")).toBe(false);
    expect(allowedInEditable("Ctrl+F")).toBe(false);
    expect(allowedInEditable("K")).toBe(false);
  });
  it("resolves custom overrides and detects conflicts", () => {
    const r = resolveShortcuts({ palette: "ctrl+p" });
    expect(r.palette).toBe("Ctrl+P");
    expect(r.newGist).toBe("Ctrl+N");
    expect(findConflicts({ a: "Ctrl+K", b: "ctrl+k" })).toEqual(["Ctrl+K"]);
    expect(shortcutKeys("Ctrl+Shift+C")).toEqual(["Ctrl", "Shift", "C"]);
  });
});

describe("comments", () => {
  it("builds a reply with mention and quote (not a threaded reply)", () => {
    const r = buildReply({ body: "line1\r\nline2", user: { login: "alice", avatarUrl: "", htmlUrl: "" } });
    expect(r.startsWith("@alice ")).toBe(true);
    expect(r).toContain("> line1\n> line2");
  });
  it("truncates long quotes", () => {
    expect(quoteBody("a\nb\nc\nd\ne\nf", 2)).toBe("> a\n> b\n> …");
  });
  it("detects and inserts mentions", () => {
    expect(mentionAt("hello @al", 9)).toEqual({ start: 6, query: "al" });
    expect(mentionAt("mail me@host", 12)).toBeNull();
    expect(insertMention("hello @al", 6, 9, "alice")).toEqual({ text: "hello @alice ", caret: 13 });
  });
  it("candidates exclude me and dedupe", () => {
    const c = mentionCandidates(
      [{ id: 1, body: "", user: { login: "bob", avatarUrl: "", htmlUrl: "" }, createdAt: "", updatedAt: "", authorAssociation: null }],
      ["octo", "bob"],
      "octo",
    );
    expect(c).toEqual(["bob"]);
  });
  it("comment URLs", () => {
    expect(commentUrl("https://gist.github.com/o/x/", 5)).toBe("https://gist.github.com/o/x#gistcomment-5");
  });
});

describe("languages", () => {
  it("maps extensions and special filenames", () => {
    expect(languageFromFilename("main.dart")).toBe("Dart");
    expect(languageFromFilename("Dockerfile")).toBe("Dockerfile");
    expect(languageFromFilename("x.yml")).toBe("YAML");
    expect(languageFromFilename("noext")).toBeNull();
  });
  it("detects from content", () => {
    expect(detectLanguage("", "#!/usr/bin/env bash\necho hi")).toBe("Shell");
    expect(detectLanguage("", '{"a": 1}')).toBe("JSON");
    expect(detectLanguage("", "<?php echo 1;")).toBe("PHP");
    expect(detectLanguage("", "SELECT * FROM t;")).toBe("SQL");
  });
  it("has colors with a fallback", () => {
    expect(languageColor("Python")).toBe("#3572A5");
    expect(languageColor("Nope")).toBe("#8b949e");
  });
});

describe("diff", () => {
  it("counts changes and collapses context", () => {
    const old = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n") + "\n";
    const neu = old.replace("line 10\n", "line ten\n");
    const d = diffFile(old, neu);
    expect(d.adds).toBe(1);
    expect(d.dels).toBe(1);
    expect(d.rows.some((r) => r.kind === "gap")).toBe(true);
  });
  it("new file is all additions", () => {
    expect(diffFile("", "a\nb\n")).toMatchObject({ adds: 2, dels: 0 });
  });
});

describe("utils", () => {
  it("formats bytes and relative time", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    const now = Date.parse("2025-01-10T00:00:00Z");
    expect(relativeTime("2025-01-10T00:00:10Z", now)).toBe("just now");
    expect(relativeTime(null)).toBe("never");
  });
});

describe("v1.2 reading view + badges", () => {
  it("treats only Text / .txt / unclassified extension-less files as plain text", () => {
    expect(isPlainTextFile("notes.txt", "Text")).toBe(true);
    expect(isPlainTextFile("notes.TXT", null)).toBe(true);
    expect(isPlainTextFile("README", null)).toBe(true);
    expect(isPlainTextFile("Makefile", null)).toBe(false);
    expect(isPlainTextFile("Dockerfile", null)).toBe(false);
    expect(isPlainTextFile("query.sql", "SQL")).toBe(false);
    expect(isPlainTextFile("table.csv", "CSV")).toBe(false);
    expect(isPlainTextFile("readme.md", "Markdown")).toBe(false);
  });
  it("opens Markdown and plain text in Reading view, code in Code view", () => {
    expect(isReadableFile("prompt.md", "Markdown")).toBe(true);
    expect(isReadableFile("standup.txt", "Text")).toBe(true);
    expect(isReadableFile("plugin.php", "PHP")).toBe(false);
    expect(isReadableFile("data.json", "JSON")).toBe(false);
  });
  it("derives short language badges", () => {
    expect(languageBadge("Markdown")).toBe("MD");
    expect(languageBadge(null)).toBe("TXT");
    expect(languageBadge("YAML")).toBe("YML");
    expect(languageBadge("SQL")).toBe("SQL");
    expect(languageBadge("Python")).toBe("PY");
    expect(languageBadge("Go")).toBe("GO");
    expect(languageBadge("JavaScript")).toBe("JS");
  });
  it("formats compact row timestamps", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(shortTime("2026-12-01T11:59:30Z", now)).toBe("now");
    expect(shortTime("2026-12-01T11:15:00Z", now)).toBe("45m");
    expect(shortTime("2026-12-01T09:00:00Z", now)).toBe("3h");
    expect(shortTime("2026-11-20T09:00:00Z", now)).toBe("Nov 20");
    expect(shortTime("2025-03-02T09:00:00Z", now)).toBe("Mar 2025");
    expect(shortTime(null, now)).toBe("");
  });
});
