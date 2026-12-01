// Draft model for in-tab editing and new gists (pure; tested in draft.test.ts).
// The backend's build_update_body re-validates everything; these helpers keep
// the UI honest about what is "dirty" and build the request exactly once.
import { detectLanguage, suggestedExtension } from "./languages";
import type { EditFileInput, GistDetail } from "./types";

export interface DraftFile {
  key: string;
  originalFilename: string | null;
  filename: string;
  content: string;
  originalContent: string | null;
  deleted: boolean;
  /** Content is incomplete or binary: never sent back to GitHub. */
  locked: boolean;
}

export interface DraftData {
  kind: "edit" | "new";
  gistId: string | null;
  baseUpdatedAt: string | null;
  description: string;
  baseDescription: string;
  isPublic: boolean;
  files: DraftFile[];
  createdAt: string;
}

let keySeq = 0;
export const fileKey = () => `f${Date.now().toString(36)}${(++keySeq).toString(36)}`;
export const draftId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function newFile(filename = "", content = ""): DraftFile {
  return { key: fileKey(), originalFilename: null, filename, content, originalContent: null, deleted: false, locked: false };
}

export function draftFromDetail(d: GistDetail): DraftData {
  return {
    kind: "edit",
    gistId: d.summary.id,
    baseUpdatedAt: d.summary.updatedAt,
    description: d.summary.description,
    baseDescription: d.summary.description,
    isPublic: d.summary.public,
    createdAt: new Date().toISOString(),
    files: d.files.map((f) => ({
      key: fileKey(),
      originalFilename: f.filename,
      filename: f.filename,
      content: f.content ?? "",
      originalContent: f.content ?? "",
      deleted: false,
      locked: f.truncated || f.tooLarge || f.binary || f.content === null,
    })),
  };
}

export function newDraft(initial?: { filename: string; content: string }[]): DraftData {
  return {
    kind: "new",
    gistId: null,
    baseUpdatedAt: null,
    description: "",
    baseDescription: "",
    isPublic: false, // Secret unless the user explicitly chooses Public.
    createdAt: new Date().toISOString(),
    files: initial?.length ? initial.map((f) => newFile(f.filename, f.content)) : [newFile()],
  };
}

export function isFileDirty(f: DraftFile): boolean {
  if (f.originalFilename === null) return !f.deleted && (f.content !== "" || f.filename !== "");
  return f.deleted || f.filename !== f.originalFilename || (!f.locked && f.content !== f.originalContent);
}

export function isDraftDirty(d: DraftData): boolean {
  if (d.kind === "new") return d.description.trim() !== "" || d.files.some((f) => !f.deleted && (f.content !== "" || f.filename !== ""));
  return d.description !== d.baseDescription || d.files.some(isFileDirty);
}

export function autoName(f: DraftFile, index: number): string {
  if (f.filename.trim()) return f.filename.trim();
  return `gistfile${index + 1}.${suggestedExtension(detectLanguage("", f.content))}`;
}

export interface ValidationIssue {
  key?: string;
  message: string;
}

/** Client-side checks mirroring the backend (backend remains authoritative). */
export function validateDraft(d: DraftData): ValidationIssue | null {
  const live = d.files.filter((f) => !f.deleted);
  if (!live.length) return { message: d.kind === "edit" ? "A gist needs at least one file. Delete the gist instead." : "A gist needs at least one file." };
  const named = live.map((f, i) => ({ f, name: autoName(f, i) }));
  for (const { f, name } of named) {
    if (!f.locked && !f.content.trim()) return { key: f.key, message: `"${name}" is empty. GitHub does not allow empty files.` };
    if (/[/\\]/.test(name)) return { key: f.key, message: `"${name}" is not a valid gist filename.` };
  }
  const names = named.map((n) => n.name.toLowerCase());
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) return { message: `The filename "${dup}" is used twice.` };
  return null;
}

export function buildCreateInput(d: DraftData) {
  const live = d.files.filter((f) => !f.deleted);
  return {
    description: d.description.trim(),
    public: d.isPublic,
    files: live.map((f, i) => ({ filename: autoName(f, i), content: f.content })),
  };
}

/** Edit request: unchanged contents are sent as null; locked files are never sent. */
export function buildEditInput(d: DraftData): { description: string | null; files: EditFileInput[] } {
  const live = d.files.filter((f) => !f.deleted);
  return {
    description: d.description !== d.baseDescription ? d.description : null,
    files: [
      ...live.map((f, i) => ({
        originalFilename: f.originalFilename,
        filename: autoName(f, i),
        content: f.locked ? null : f.originalFilename !== null && f.content === f.originalContent ? null : f.content,
        deleted: false,
      })),
      ...d.files
        .filter((f) => f.deleted && f.originalFilename)
        .map((f) => ({ originalFilename: f.originalFilename, filename: f.originalFilename!, content: null, deleted: true })),
    ],
  };
}
