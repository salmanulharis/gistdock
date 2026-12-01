// Comment helpers. GitHub gist comments are flat (not threaded): a "reply" is
// a normal comment that @mentions the author and quotes their text.
import type { Comment } from "./types";

export function quoteBody(body: string, maxLines = 4): string {
  const lines = body.replace(/\r\n/g, "\n").trim().split("\n");
  const cut = lines.slice(0, maxLines);
  if (lines.length > maxLines) cut.push("…");
  return cut.map((l) => (l.trim() ? `> ${l}` : ">")).join("\n");
}

export function buildReply(c: Pick<Comment, "body" | "user">): string {
  const login = c.user?.login;
  const quote = quoteBody(c.body);
  return `${login ? `@${login} ` : ""}\n\n${quote}\n\n`;
}

/** If the caret is inside an @mention being typed, returns its start index and partial login. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = before.match(/(^|[\s(])@([A-Za-z0-9-]{0,39})$/);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

export function insertMention(text: string, start: number, caret: number, login: string): { text: string; caret: number } {
  const insert = `@${login} `;
  const next = text.slice(0, start) + insert + text.slice(caret);
  return { text: next, caret: start + insert.length };
}

export function mentionCandidates(comments: Comment[], extra: (string | null | undefined)[], me?: string | null): string[] {
  const set = new Set<string>();
  for (const l of extra) if (l) set.add(l);
  for (const c of comments) if (c.user?.login) set.add(c.user.login);
  if (me) set.delete(me);
  return [...set];
}

export function commentUrl(gistHtmlUrl: string, commentId: number): string {
  return `${gistHtmlUrl.replace(/\/$/, "")}#gistcomment-${commentId}`;
}
