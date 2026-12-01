import * as React from "react";
import { toast } from "sonner";
import {
  AlertTriangleIcon,
  CheckIcon,
  ClipboardPasteIcon,
  CopyIcon,
  FilePlusIcon,
  FileUpIcon,
  GlobeIcon,
  Loader2Icon,
  LockIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { api, toAppError } from "@/lib/ipc";
import { autoName, isDraftDirty, isFileDirty, newFile } from "@/lib/draft";
import { detectLanguage } from "@/lib/languages";
import type { GistSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { reportError } from "@/hooks/queries";
import { copyText } from "@/hooks/useCopy";
import { draftStatus, useDrafts } from "@/stores/drafts";
import { publishDraft, usePublishState } from "@/stores/publish";
import { useSettings } from "@/stores/settings";
import { useStatus } from "@/stores/status";
import { confirmAction } from "@/stores/ui";
import { CodeMirror } from "../CodeMirror";
import { CopyButton } from "../CopyButton";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Kbd, Tooltip } from "../ui/misc";
import { FileTabs } from "./GistViewer";
import { EditorStatusText } from "../shell/Chrome";

function timeOf(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return iso;
  }
}

/** Truthful local-persistence indicator for a draft. */
export function DraftStatusText({ draftId }: { draftId: string }) {
  const d = useDrafts((s) => s.drafts[draftId]);
  const st = draftStatus(d);
  if (st.kind === "clean") return <span className="text-[12px] text-muted-foreground">No changes</span>;
  if (st.kind === "saved")
    return (
      <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground" title="Your changes are stored on this PC and will be recovered after a restart or crash. They are not on GitHub yet.">
        <span className="size-1.5 rounded-full bg-amber-500" /> Unsaved · draft saved locally {timeOf(st.at)}
      </span>
    );
  if (st.kind === "error")
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-destructive" role="alert">
        <AlertTriangleIcon className="size-3.5" /> Not saved locally: {st.message} (retrying)
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
      <span className="size-1.5 rounded-full bg-amber-500" /> Unsaved · {st.kind === "saving" ? "saving draft locally…" : "not yet saved locally"}
    </span>
  );
}

export function GistEditor({
  draftId,
  summary,
  onExit,
  active,
}: {
  draftId: string;
  summary?: GistSummary;
  onExit: () => void;
  active: boolean;
}) {
  const draft = useDrafts((s) => s.drafts[draftId]);
  const update = useDrafts((s) => s.update);
  const conflict = usePublishState((s) => !!s.conflict[draftId]);
  const deleted = usePublishState((s) => !!s.deleted[draftId]);
  const codeSize = useSettings((s) => s.settings.codeFontSize);
  const wrap = useSettings((s) => s.settings.wordWrap);
  const setEditorStatus = useStatus((s) => s.setEditor);
  const [activeKey, setActiveKey] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => () => setEditorStatus(null), [setEditorStatus]);

  if (!draft) return <p className="p-6 text-[13px] text-muted-foreground">This draft is no longer available.</p>;
  const isNew = draft.kind === "new";
  const live = draft.files.filter((f) => !f.deleted || f.originalFilename);
  const file = draft.files.find((f) => f.key === activeKey && !f.deleted) ?? draft.files.find((f) => !f.deleted) ?? draft.files[0];
  const dirty = isDraftDirty(draft);
  const lang = file ? detectLanguage(file.filename, file.content) : null;
  const readOnly = draft.publishing || saving;

  const patchFile = (key: string, p: Partial<(typeof draft.files)[number]>) =>
    update(draftId, (d) => ({ ...d, files: d.files.map((f) => (f.key === key ? { ...f, ...p } : f)) }));

  const addFile = (filename = "", content = "") => {
    const f = newFile(filename, content);
    update(draftId, (d) => ({ ...d, files: [...d.files, f] }));
    setActiveKey(f.key);
  };

  const removeFile = (key: string) => {
    const f = draft.files.find((x) => x.key === key);
    if (!f) return;
    if (draft.files.filter((x) => !x.deleted && x.key !== key).length === 0) {
      toast.error("A gist needs at least one file", { description: isNew ? undefined : "To remove everything, delete the gist instead." });
      return;
    }
    update(draftId, (d) => ({
      ...d,
      files: f.originalFilename ? d.files.map((x) => (x.key === key ? { ...x, deleted: true } : x)) : d.files.filter((x) => x.key !== key),
    }));
    if (activeKey === key) setActiveKey(null);
  };

  const paste = async () => {
    try {
      const text = await api.readClipboard();
      if (!text) return toast.info("The clipboard is empty");
      if (file && !file.locked && !file.content) patchFile(file.key, { content: text });
      else addFile("", text);
    } catch (e) {
      reportError(e, "Could not read the clipboard");
    }
  };

  const importFiles = async () => {
    try {
      const r = await api.importFiles();
      if (r.skipped.length) toast.warning("Some files were skipped", { description: r.skipped.join(", ") });
      if (!r.files.length) return;
      const added = r.files.map((f) => newFile(f.filename, f.content));
      update(draftId, (d) => {
        const blank = d.kind === "new" && d.files.length === 1 && !d.files[0].content && !d.files[0].filename;
        return { ...d, files: [...(blank ? [] : d.files), ...added] };
      });
      setActiveKey(added[0].key);
    } catch (e) {
      reportError(e, "Import failed");
    }
  };

  const save = async (opts: { force?: boolean; asNew?: boolean } = {}) => {
    setSaving(true);
    try {
      const r = await publishDraft(draftId, opts);
      if (r.status === "invalid" && r.key) setActiveKey(r.key);
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    if (dirty) {
      const ok = await confirmAction({
        title: "Discard your changes?",
        description: "Your unsaved edits will be permanently deleted from this PC.",
        confirmLabel: "Discard changes",
        destructive: true,
      });
      if (!ok) return;
    }
    try {
      await useDrafts.getState().remove(draftId);
      usePublishState.getState().set(draftId, "conflict", false);
      usePublishState.getState().set(draftId, "deleted", false);
      onExit();
    } catch (e) {
      toast.error("Couldn't delete the draft", { description: toAppError(e).message });
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      e.stopPropagation();
      if (!readOnly && (dirty || isNew)) void save();
    }
  };

  const dirtyKeys = new Set(draft.files.filter(isFileDirty).map((f) => f.key));
  const fileDirty = file ? isFileDirty(file) : false;

  return (
    <div className="relative flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
      {/* description + actions */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-7 py-2.5">
        <Input
          value={draft.description}
          onChange={(e) => update(draftId, (d) => ({ ...d, description: e.target.value }))}
          placeholder={isNew ? "Describe this gist…" : "Gist description…"}
          className="h-8 min-w-[16rem] flex-1 text-[13px]"
          disabled={readOnly}
          aria-label="Description"
          autoFocus={isNew && active}
        />
        <DraftStatusText draftId={draftId} />
        <Button variant="ghost" size="sm" onClick={discard} disabled={readOnly}>
          {dirty ? "Discard…" : isNew ? "Close" : "Done"}
        </Button>
        <Tooltip content={isNew ? "Create on GitHub" : "Save to GitHub"} shortcut="Ctrl+S">
          <Button size="sm" onClick={() => save()} disabled={readOnly || (!isNew && !dirty)}>
            {readOnly ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
            {isNew ? (draft.isPublic ? "Create public gist" : "Create secret gist") : "Save to GitHub"}
          </Button>
        </Tooltip>
      </div>

      <div className="mx-7 flex h-[38px] shrink-0 items-stretch border-b">
      <FileTabs
        className="flex-1"
        files={live.map((f, i) => ({ key: f.key, label: f.filename || autoName(f, i), language: detectLanguage(f.filename, f.content), deleted: f.deleted }))}
        active={file?.key ?? ""}
        dirty={dirtyKeys}
        onChange={(k) => {
          const f = draft.files.find((x) => x.key === k);
          if (f?.deleted) patchFile(k, { deleted: false });
          setActiveKey(k);
        }}
        trailing={
          <div className="ml-1 flex shrink-0 items-center gap-0.5 self-center">
            <Tooltip content="Add file">
              <Button variant="ghost" size="icon-xs" aria-label="Add file" onClick={() => addFile()} disabled={readOnly}>
                <FilePlusIcon />
              </Button>
            </Tooltip>
            <Tooltip content="Import files…">
              <Button variant="ghost" size="icon-xs" aria-label="Import files" onClick={importFiles} disabled={readOnly}>
                <FileUpIcon />
              </Button>
            </Tooltip>
            <Tooltip content="Paste from clipboard">
              <Button variant="ghost" size="icon-xs" aria-label="Paste from clipboard" onClick={paste} disabled={readOnly}>
                <ClipboardPasteIcon />
              </Button>
            </Tooltip>
          </div>
        }
      />
      </div>

      {file && (
        <div className="flex h-11 shrink-0 items-center gap-2 px-7">
          <Input
            value={file.filename}
            onChange={(e) => patchFile(file.key, { filename: e.target.value })}
            placeholder={autoName({ ...file, filename: "" }, draft.files.indexOf(file))}
            className="h-7 max-w-xs font-mono text-[12px]"
            aria-label="Filename"
            disabled={file.locked || readOnly}
          />
          <span className="text-[12px] text-muted-foreground">{lang ?? "Plain text"}</span>
          {file.originalFilename && file.filename !== file.originalFilename && (
            <span className="text-[12px] text-muted-foreground">renamed from {file.originalFilename}</span>
          )}
          <div className="ml-auto flex items-center gap-1">
            {summary && !isNew && file.originalFilename && (
              <CopyButton gist={summary} filename={file.originalFilename} labelText="Copy saved" />
            )}
            {fileDirty && !file.locked && (
              <Tooltip content="Copies your unsaved edits exactly as typed. This text is not on GitHub.">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-500/40 text-amber-700 dark:text-amber-400"
                  onClick={() => copyText(file.content, undefined, "Copied unsaved draft — not on GitHub")}
                >
                  <CopyIcon className="size-3.5" /> Copy draft
                </Button>
              </Tooltip>
            )}
            {file.deleted ? (
              <Button variant="ghost" size="sm" onClick={() => patchFile(file.key, { deleted: false })}>
                <Undo2Icon /> Restore
              </Button>
            ) : (
              <Tooltip content="Remove file">
                <Button variant="ghost" size="icon-xs" aria-label="Remove file" onClick={() => removeFile(file.key)} disabled={readOnly}>
                  <Trash2Icon />
                </Button>
              </Tooltip>
            )}
          </div>
        </div>
      )}
      {file?.locked && (
        <div className="mx-7 mb-2 flex items-center gap-2 rounded-md bg-warning/10 px-3 py-1.5 text-[12.5px]">
          <AlertTriangleIcon className="size-3.5" /> This file can't be edited here (too large or binary). It will be kept unchanged.
        </div>
      )}

      <div className="min-h-0 flex-1 border-t bg-code" style={{ ["--code-size" as string]: `${codeSize}px` }}>
        {file && (
          <CodeMirror
            key={file.key}
            stateKey={`e:${draftId}:${file.key}`}
            value={file.content}
            filename={file.filename || "file.txt"}
            language={lang}
            editable={!file.locked && !readOnly}
            wrap={wrap}
            onChange={(v) => patchFile(file.key, { content: v })}
            autoFocus={active && !isNew}
            onCursor={(c) => active && setEditorStatus({ ...c, language: lang })}
          />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3 border-t px-7 py-2">
        {isNew ? (
          <>
            <div className="flex rounded-md border p-0.5" role="radiogroup" aria-label="Visibility">
              <button
                role="radio"
                aria-checked={!draft.isPublic}
                onClick={() => update(draftId, (d) => ({ ...d, isPublic: false }))}
                className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium", !draft.isPublic ? "bg-amber-500/12 text-amber-700 dark:text-amber-400" : "text-muted-foreground")}
              >
                <LockIcon className="size-3.5" /> Secret
              </button>
              <button
                role="radio"
                aria-checked={draft.isPublic}
                onClick={() => update(draftId, (d) => ({ ...d, isPublic: true }))}
                className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium", draft.isPublic ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}
              >
                <GlobeIcon className="size-3.5" /> Public
              </button>
            </div>
            <p className="text-[12px] text-muted-foreground">
              {draft.isPublic ? "Public gists are listed on your profile and searchable by anyone." : "Secret gists are unlisted, not private: anyone with the link can see them."}
            </p>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
            {draft.isPublic ? <GlobeIcon className="size-3.5" /> : <LockIcon className="size-3.5" />}
            {draft.isPublic ? "Public" : "Secret"} gist — visibility can't be changed here.
          </span>
        )}
        <EditorStatusText className="ml-auto" />
        <span className="hidden items-center gap-1 text-[12px] text-muted-foreground md:inline-flex">
          <Kbd keys="Ctrl+S" /> save to GitHub
        </span>
      </div>

      {(conflict || deleted) && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/70 backdrop-blur-[2px]">
          <div className="w-[min(480px,90%)] space-y-3 rounded-lg border bg-popover p-5 shadow-xl" role="alertdialog" aria-labelledby="pub-title">
            <div id="pub-title" className="flex items-center gap-2 font-semibold">
              <AlertTriangleIcon className="size-4 text-amber-500" />
              {conflict ? "This gist changed on GitHub" : "This gist no longer exists on GitHub"}
            </div>
            <p className="text-[13px] text-muted-foreground">
              {conflict
                ? "It was updated after you started editing. Applying your changes overwrites the files you edited; files you didn't touch keep their newer remote content."
                : "It was deleted (or you lost access). Your edits are still safe in this draft."}
            </p>
            <div className="flex flex-col gap-2">
              {conflict ? (
                <>
                  <Button variant="destructive" onClick={() => save({ force: true })}>
                    Apply my changes on top of the latest version
                  </Button>
                  <Button variant="outline" onClick={discard}>
                    Discard my edits and load the latest version
                  </Button>
                  <Button variant="ghost" onClick={() => usePublishState.getState().set(draftId, "conflict", false)}>
                    Keep editing
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={() => save({ asNew: true })}>Save as a new secret gist</Button>
                  <Button variant="outline" onClick={discard}>
                    Discard my edits
                  </Button>
                  <Button variant="ghost" onClick={() => usePublishState.getState().set(draftId, "deleted", false)}>
                    Keep editing
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
