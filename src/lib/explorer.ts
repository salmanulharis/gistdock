// Explorer grouping into a flat, virtualizable row list (tested).
import { gistTitle, primaryLanguage } from "./gist";
import type { Collection, GistSummary } from "./types";

export type GroupKey = "none" | "date" | "language" | "visibility" | "collection";

export type ExplorerRow =
  | { type: "header"; key: string; label: string; count: number; collapsed: boolean }
  | { type: "gist"; gist: GistSummary };

function dateBucket(iso: string, now: number): [string, string] {
  const t = Date.parse(iso);
  const d = new Date(now);
  const startToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (t >= startToday) return ["0", "Today"];
  if (t >= startToday - 6 * 86400000) return ["1", "This week"];
  if (t >= startToday - 29 * 86400000) return ["2", "This month"];
  if (t >= startToday - 364 * 86400000) return ["3", "This year"];
  return ["4", "Older"];
}

export function groupRows(
  gists: GistSummary[],
  key: GroupKey,
  collapsed: Set<string>,
  collections: Collection[] = [],
  now = Date.now(),
): ExplorerRow[] {
  if (key === "none") return gists.map((gist) => ({ type: "gist", gist }));
  const groups = new Map<string, { label: string; sort: string; items: GistSummary[] }>();
  const add = (k: string, label: string, sort: string, g: GistSummary) => {
    let grp = groups.get(k);
    if (!grp) groups.set(k, (grp = { label, sort, items: [] }));
    grp.items.push(g);
  };
  const colName = new Map(collections.map((c) => [c.id, c.name]));
  for (const g of gists) {
    if (key === "date") {
      const [s, label] = dateBucket(g.updatedAt, now);
      add(label, label, s, g);
    } else if (key === "language") {
      const l = primaryLanguage(g) ?? "Other";
      add(l, l, l === "Other" ? "~" : l.toLowerCase(), g);
    } else if (key === "visibility") {
      add(g.public ? "public" : "secret", g.public ? "Public" : "Secret", g.public ? "1" : "0", g);
    } else {
      const ids = g.collectionIds.filter((id) => colName.has(id));
      if (!ids.length) add("none", "Not in a collection", "~", g);
      for (const id of ids) add(`c${id}`, colName.get(id)!, colName.get(id)!.toLowerCase(), g);
    }
  }
  const out: ExplorerRow[] = [];
  // Code-point order: the "~" sentinel (Other / none) must sort last.
  for (const [k, grp] of [...groups.entries()].sort((a, b) => (a[1].sort < b[1].sort ? -1 : a[1].sort > b[1].sort ? 1 : 0))) {
    const isCollapsed = collapsed.has(k);
    out.push({ type: "header", key: k, label: grp.label, count: grp.items.length, collapsed: isCollapsed });
    if (!isCollapsed) for (const gist of grp.items) out.push({ type: "gist", gist });
  }
  return out;
}

export function rowKey(r: ExplorerRow): string {
  return r.type === "header" ? `h:${r.key}` : `g:${r.gist.id}`;
}

export function rowLabel(r: ExplorerRow): string {
  return r.type === "header" ? r.label : gistTitle(r.gist);
}

/**
 * Whether a filtered row should show its content-match line. Not when the
 * title already explains the match, or when the line is just the title again
 * (many text gists start with their title), so rows never repeat the title.
 */
export function showHitLine(title: string, query: string, hitText: string | null | undefined): boolean {
  if (!hitText?.trim()) return false;
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/^[#=*\-\s]+|[#=*\-\s:.]+$/g, "").trim();
  const q = query.trim().toLowerCase();
  if (q && title.toLowerCase().includes(q)) return false;
  const t = norm(title);
  const h = norm(hitText);
  return !(h === t || (t.length > 0 && h.startsWith(t) && h.length - t.length < 4));
}
