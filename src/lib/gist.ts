// Gist presentation helpers plus local filtering / sorting / smart-collection
// evaluation. Pure functions — unit tested in gist.test.ts.
import type { Collection, GistSummary, SmartFilter } from "./types";
import { extensionOf, languageFromFilename } from "./languages";

export function gistTitle(g: Pick<GistSummary, "description" | "files">): string {
  const d = g.description?.trim();
  if (d) return d;
  return g.files[0]?.filename || "Untitled gist";
}

export function fileLanguage(f: { filename: string; language: string | null }): string | null {
  return f.language ?? languageFromFilename(f.filename);
}

/** The language that covers most bytes of the gist. */
export function primaryLanguage(g: Pick<GistSummary, "files">): string | null {
  const bytes = new Map<string, number>();
  for (const f of g.files) {
    const l = fileLanguage(f);
    if (!l) continue;
    bytes.set(l, (bytes.get(l) ?? 0) + Math.max(1, f.size));
  }
  let best: string | null = null;
  let max = -1;
  for (const [l, b] of bytes) {
    if (b > max) {
      best = l;
      max = b;
    }
  }
  return best;
}

export function gistLanguages(g: Pick<GistSummary, "files">): string[] {
  return [...new Set(g.files.map(fileLanguage).filter((l): l is string => !!l))];
}

export type DateRange = "any" | "7d" | "30d" | "90d" | "365d";
export type SortKey = "updated" | "created" | "alpha" | "accessed" | "copied";

export interface Filters {
  query: string;
  visibility: "all" | "public" | "secret";
  starredOnly: boolean;
  languages: string[];
  tags: string[];
  minFiles: number | null;
  /** Collection ids (any of). Smart collections are evaluated by their rules. */
  collections: number[];
  updated: DateRange;
  created: DateRange;
  sort: SortKey;
  sortDir: "desc" | "asc";
}

export const DEFAULT_FILTERS: Filters = {
  query: "",
  visibility: "all",
  starredOnly: false,
  languages: [],
  tags: [],
  minFiles: null,
  collections: [],
  updated: "any",
  created: "any",
  sort: "updated",
  sortDir: "desc",
};

export function activeFilterCount(f: Filters): number {
  return (
    (f.visibility !== "all" ? 1 : 0) +
    (f.starredOnly ? 1 : 0) +
    (f.languages.length ? 1 : 0) +
    (f.tags.length ? 1 : 0) +
    (f.minFiles ? 1 : 0) +
    (f.collections?.length ? 1 : 0) +
    (f.updated !== "any" ? 1 : 0) +
    (f.created !== "any" ? 1 : 0)
  );
}

const RANGE_DAYS: Record<DateRange, number> = { any: 0, "7d": 7, "30d": 30, "90d": 90, "365d": 365 };

function withinDays(iso: string, days: number, now: number): boolean {
  if (!days) return true;
  const t = Date.parse(iso);
  return !Number.isNaN(t) && now - t <= days * 86400000;
}

export interface ParsedQuery {
  terms: string[];
  /** The free text (without qualifiers), used for full-text content search. */
  text: string;
  lang: string[];
  tag: string[];
  ext: string[];
  file: string[];
  is: string[];
}

/** Parses `lang:python tag:wp is:secret ext:sql file:name free text`. */
export function parseQuery(q: string): ParsedQuery {
  const out: ParsedQuery = { terms: [], text: "", lang: [], tag: [], ext: [], file: [], is: [] };
  const tokens = q.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const free: string[] = [];
  for (const raw of tokens) {
    const m = raw.match(/^(lang|language|tag|ext|file|is):(.+)$/i);
    const val = (s: string) => s.replace(/^"|"$/g, "").toLowerCase();
    if (m) {
      const key = m[1].toLowerCase();
      const v = val(m[2]);
      if (key === "lang" || key === "language") out.lang.push(v);
      else if (key === "tag") out.tag.push(v.replace(/^#/, ""));
      else if (key === "ext") out.ext.push(v.replace(/^\./, ""));
      else if (key === "file") out.file.push(v);
      else out.is.push(v);
    } else {
      free.push(raw.replace(/^"|"$/g, ""));
    }
  }
  out.text = free.join(" ").trim();
  out.terms = free.map((t) => t.toLowerCase()).filter(Boolean);
  return out;
}

export function haystack(g: GistSummary, collectionNames?: Map<number, string>): string {
  const parts = [g.description, g.owner?.login ?? "", ...g.tags.map((t) => `#${t} ${t}`)];
  for (const f of g.files) {
    parts.push(f.filename, fileLanguage(f) ?? "", extensionOf(f.filename));
  }
  if (collectionNames) for (const id of g.collectionIds) parts.push(collectionNames.get(id) ?? "");
  return parts.join("\n").toLowerCase();
}

export function matchesParsed(
  g: GistSummary,
  pq: ParsedQuery,
  contentHits?: Set<string>,
  collectionNames?: Map<number, string>,
): boolean {
  const langs = gistLanguages(g).map((l) => l.toLowerCase());
  if (pq.lang.length && !pq.lang.every((l) => langs.some((x) => x === l || x.startsWith(l)))) return false;
  const tags = g.tags.map((t) => t.toLowerCase());
  if (pq.tag.length && !pq.tag.every((t) => tags.includes(t))) return false;
  const exts = g.files.map((f) => extensionOf(f.filename));
  if (pq.ext.length && !pq.ext.every((e) => exts.includes(e))) return false;
  if (pq.file.length && !pq.file.every((n) => g.files.some((f) => f.filename.toLowerCase().includes(n)))) return false;
  for (const flag of pq.is) {
    if (flag === "public" && !g.public) return false;
    if (flag === "secret" && g.public) return false;
    if (flag === "starred" && !g.isStarred) return false;
    if ((flag === "fav" || flag === "favorite" || flag === "pinned") && !g.favorite) return false;
    if (flag === "mine" && !g.isMine) return false;
  }
  if (!pq.terms.length) return true;
  const hay = haystack(g, collectionNames);
  if (pq.terms.every((t) => hay.includes(t))) return true;
  return !!contentHits?.has(g.id);
}

export function applyFilters(
  gists: GistSummary[],
  f: Filters,
  contentHits?: Set<string>,
  collectionNames?: Map<number, string>,
  now = Date.now(),
  collections: Collection[] = [],
): GistSummary[] {
  const pq = parseQuery(f.query);
  const wanted = (f.collections ?? []).map((id) => collections.find((c) => c.id === id)).filter((c): c is Collection => !!c);
  const langs = f.languages.map((l) => l.toLowerCase());
  const tags = f.tags.map((t) => t.toLowerCase());
  return gists.filter((g) => {
    if (f.visibility === "public" && !g.public) return false;
    if (f.visibility === "secret" && g.public) return false;
    if (f.starredOnly && !g.isStarred) return false;
    if (langs.length) {
      const gl = gistLanguages(g).map((l) => l.toLowerCase());
      if (!langs.some((l) => gl.includes(l))) return false;
    }
    if (tags.length && !tags.every((t) => g.tags.some((x) => x.toLowerCase() === t))) return false;
    if (f.minFiles && g.files.length < f.minFiles) return false;
    if (wanted.length && !wanted.some((c) => (c.smartFilter ? matchesSmart(g, c.smartFilter, now) : g.collectionIds.includes(c.id)))) return false;
    if (!withinDays(g.updatedAt, RANGE_DAYS[f.updated], now)) return false;
    if (!withinDays(g.createdAt, RANGE_DAYS[f.created], now)) return false;
    return matchesParsed(g, pq, contentHits, collectionNames);
  });
}

export function sortGists(gists: GistSummary[], key: SortKey, dir: "asc" | "desc" = "desc"): GistSummary[] {
  const sign = dir === "desc" ? -1 : 1;
  const arr = [...gists];
  const date = (s: string | null) => (s ? Date.parse(s) || 0 : 0);
  arr.sort((a, b) => {
    let c = 0;
    switch (key) {
      case "updated":
        c = date(a.updatedAt) - date(b.updatedAt);
        break;
      case "created":
        c = date(a.createdAt) - date(b.createdAt);
        break;
      case "alpha":
        // Alphabetical reads naturally ascending; flip so "desc" shows A→Z by default.
        c = -gistTitle(a).localeCompare(gistTitle(b), undefined, { sensitivity: "base", numeric: true });
        break;
      case "accessed":
        c = Math.max(date(a.lastViewedAt), date(a.lastCopiedAt)) - Math.max(date(b.lastViewedAt), date(b.lastCopiedAt));
        break;
      case "copied":
        c = a.copyCount - b.copyCount || date(a.lastCopiedAt) - date(b.lastCopiedAt);
        break;
    }
    if (c === 0) c = date(a.updatedAt) - date(b.updatedAt);
    return sign * c;
  });
  return arr;
}

/** Pinned favorites first, preserving the relative order otherwise. */
export function pinnedFirst(gists: GistSummary[]): GistSummary[] {
  const pinned = gists.filter((g) => g.favorite);
  if (!pinned.length) return gists;
  return [...pinned, ...gists.filter((g) => !g.favorite)];
}

export function matchesSmart(g: GistSummary, s: SmartFilter, now = Date.now()): boolean {
  if (s.visibility === "public" && !g.public) return false;
  if (s.visibility === "secret" && g.public) return false;
  if (s.starred && !g.isStarred) return false;
  if (s.minFiles && g.files.length < s.minFiles) return false;
  if (s.updatedWithinDays && !withinDays(g.updatedAt, s.updatedWithinDays, now)) return false;
  if (s.languages?.length) {
    const gl = gistLanguages(g).map((l) => l.toLowerCase());
    if (!s.languages.some((l) => gl.includes(l.toLowerCase()))) return false;
  }
  if (s.tags?.length && !s.tags.every((t) => g.tags.some((x) => x.toLowerCase() === t.toLowerCase()))) return false;
  if (s.query?.trim()) return matchesParsed(g, parseQuery(s.query));
  return true;
}

export function collectionMembers(c: Collection, gists: GistSummary[]): GistSummary[] {
  if (c.smartFilter) return gists.filter((g) => matchesSmart(g, c.smartFilter!));
  return gists.filter((g) => g.collectionIds.includes(c.id));
}

export interface LanguageStat {
  language: string;
  count: number;
}

export function languageStats(gists: GistSummary[]): LanguageStat[] {
  const counts = new Map<string, number>();
  for (const g of gists) {
    const l = primaryLanguage(g) ?? "Other";
    counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  return [...counts.entries()].map(([language, count]) => ({ language, count })).sort((a, b) => b.count - a.count);
}

export function canEdit(g: Pick<GistSummary, "isMine">): boolean {
  return g.isMine;
}

// ------------------------------------------------------------ library display

const HIDDEN_EXT = /\.(txt|text|md|markdown)$/i;

/** A title as shown in the Library: `.txt` / `.md` hidden unless `showExt` (display only). */
export function displayTitle(g: Pick<GistSummary, "description" | "files">, showExt = false): string {
  const t = gistTitle(g);
  if (showExt) return t;
  const stripped = t.replace(HIDDEN_EXT, "").trimEnd();
  return stripped || t;
}

function normalizeForCompare(s: string): string {
  return s.toLowerCase().replace(HIDDEN_EXT, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Inline Markdown reduced to plain words (for one-line excerpts). */
function plainInline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,:;!?]|$)/g, "$1$2")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The first line of real prose in a gist's preview, for Library rows and cards.
 * Skips blank lines, headings, separators, code fences (and their contents),
 * table rules and lines that repeat the title. Cheat sheets with no prose
 * fall back to their section headings ("Starter · Install dependencies").
 * Returns null when nothing fits.
 */
export function excerptOf(g: Pick<GistSummary, "description" | "files" | "preview">, max = 240): string | null {
  const text = g.preview;
  if (!text) return null;
  const titleKeys = new Set([normalizeForCompare(gistTitle(g)), ...g.files.map((f) => normalizeForCompare(f.filename))]);
  let inFence = false;
  const headings: string[] = [];
  const clip = (t: string) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line) continue;
    if (/^#{1,6}(\s|$)/.test(line)) {
      // Markdown heading: not an excerpt, but kept as a fallback for cheat sheets.
      const h = plainInline(line.replace(/^#+\s*/, "").replace(/\s#+$/, ""));
      if (h && !titleKeys.has(normalizeForCompare(h))) headings.push(h);
      continue;
    }
    if (/^[-=*_~#+.·•—–|:\s]{3,}$/.test(line)) continue; // separators, table rules, underlines
    if (/^<\/?[a-z][^>]*>$/i.test(line)) continue; // lone HTML tag
    let body = line
      .replace(/^>+\s*/, "")
      .replace(/^([-*+•]|\d+[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "");
    body = plainInline(body);
    if (!body || !/[\p{L}\p{N}]/u.test(body)) continue;
    if (titleKeys.has(normalizeForCompare(body))) continue;
    // A line that is only a label ("Step 1:", "NOTE:") is not an excerpt.
    if (/^[\p{L}\p{N} ]{1,24}:$/u.test(body)) continue;
    return clip(body);
  }
  return headings.length ? clip(headings.join(" · ")) : null;
}
