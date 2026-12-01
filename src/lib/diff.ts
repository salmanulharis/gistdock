// Line diff with collapsed unchanged context, used for revision history.
import { diffLines } from "diff";

export type Line = { kind: "add" | "del" | "ctx"; text: string; oldNo?: number; newNo?: number };
export type Row = Line | { kind: "gap"; count: number };

export function diffFile(oldText: string, newText: string, context = 3): { rows: Row[]; adds: number; dels: number } {
  const changes = diffLines(oldText, newText);
  const lines: Line[] = [];
  let o = 1;
  let n = 1;
  let adds = 0;
  let dels = 0;
  for (const c of changes) {
    const parts = c.value.replace(/\r\n/g, "\n").split("\n");
    if (parts[parts.length - 1] === "") parts.pop();
    for (const text of parts) {
      if (c.added) {
        lines.push({ kind: "add", text, newNo: n++ });
        adds++;
      } else if (c.removed) {
        lines.push({ kind: "del", text, oldNo: o++ });
        dels++;
      } else lines.push({ kind: "ctx", text, oldNo: o++, newNo: n++ });
    }
  }
  // Collapse long unchanged stretches.
  const rows: Row[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind !== "ctx") {
      rows.push(lines[i++]);
      continue;
    }
    let j = i;
    while (j < lines.length && lines[j].kind === "ctx") j++;
    const run = lines.slice(i, j);
    const atStart = i === 0;
    const atEnd = j === lines.length;
    const keepHead = atStart ? 0 : context;
    const keepTail = atEnd ? 0 : context;
    if (run.length > keepHead + keepTail + 1) {
      rows.push(...run.slice(0, keepHead));
      rows.push({ kind: "gap", count: run.length - keepHead - keepTail });
      rows.push(...run.slice(run.length - keepTail));
    } else rows.push(...run);
    i = j;
  }
  return { rows, adds, dels };
}

