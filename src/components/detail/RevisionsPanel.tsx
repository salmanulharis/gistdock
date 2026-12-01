import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon, ChevronRightIcon, CopyIcon, GitCommitHorizontalIcon, HistoryIcon } from "lucide-react";
import { api } from "@/lib/ipc";
import type { GistDetail, GistFile } from "@/lib/types";
import { cn, formatDate, relativeTime } from "@/lib/utils";
import { qk } from "@/hooks/queries";
import { diffFile } from "@/lib/diff";
import { copyText } from "@/hooks/useCopy";
import { Avatar, EmptyState, ErrorState } from "../common";
import { Button } from "../ui/button";
import { Skeleton, Tooltip } from "../ui/misc";

function FileDiff({ name, oldFile, newFile }: { name: string; oldFile?: GistFile; newFile?: GistFile }) {
  const status = !oldFile ? "added" : !newFile ? "deleted" : "modified";
  const { rows, adds, dels } = React.useMemo(
    () => diffFile(oldFile?.content ?? "", newFile?.content ?? ""),
    [oldFile?.content, newFile?.content],
  );
  if (status === "modified" && adds === 0 && dels === 0) return null;
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-[12px]">
        <span className="truncate font-mono font-medium">{name}</span>
        <span
          className={cn(
            "rounded px-1.5 text-[12px] font-medium",
            status === "added" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
            status === "deleted" && "bg-red-500/15 text-red-700 dark:text-red-400",
            status === "modified" && "bg-muted text-muted-foreground",
          )}
        >
          {status}
        </span>
        <span className="ml-auto font-mono text-emerald-600 dark:text-emerald-400">+{adds}</span>
        <span className="font-mono text-red-600 dark:text-red-400">−{dels}</span>
        {newFile?.content && (
          <Tooltip content="Copy this version of the file">
            <Button variant="ghost" size="icon-xs" onClick={() => copyText(newFile.content!, undefined, `Copied ${name} (this revision)`)}>
              <CopyIcon />
            </Button>
          </Tooltip>
        )}
      </div>
      <div className="selectable max-h-[28rem] overflow-auto bg-code font-mono text-[12px] leading-[1.6]">
        <table className="w-full border-collapse">
          <tbody>
            {rows.map((r, i) =>
              r.kind === "gap" ? (
                <tr key={i} className="bg-muted/40 text-muted-foreground">
                  <td colSpan={3} className="px-3 py-0.5 text-[12px]">
                    ⋯ {r.count} unchanged line{r.count === 1 ? "" : "s"}
                  </td>
                </tr>
              ) : (
                <tr key={i} className={cn(r.kind === "add" && "tok-inserted", r.kind === "del" && "tok-deleted")}>
                  <td className="w-10 px-2 text-right text-muted-foreground/70 select-none">{r.oldNo ?? ""}</td>
                  <td className="w-10 px-2 text-right text-muted-foreground/70 select-none">{r.newNo ?? ""}</td>
                  <td className="px-2 whitespace-pre">
                    <span className="select-none opacity-60">{r.kind === "add" ? "+ " : r.kind === "del" ? "− " : "  "}</span>
                    {r.text}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RevisionDiff({ gistId, sha, prevSha }: { gistId: string; sha: string; prevSha: string | null }) {
  const cur = useQuery({ queryKey: qk.revision(gistId, sha), queryFn: () => api.getRevision(gistId, sha), staleTime: Infinity });
  const prev = useQuery({
    queryKey: qk.revision(gistId, prevSha ?? ""),
    queryFn: () => api.getRevision(gistId, prevSha!),
    enabled: !!prevSha,
    staleTime: Infinity,
  });
  if (cur.isLoading || (prevSha && prev.isLoading)) return <Skeleton className="h-32 w-full" />;
  if (cur.isError) return <ErrorState error={cur.error} onRetry={() => cur.refetch()} className="py-4" />;
  if (prev.isError) return <ErrorState error={prev.error} onRetry={() => prev.refetch()} className="py-4" />;
  const newFiles = new Map(cur.data!.files.map((f) => [f.filename, f]));
  const oldFiles = new Map((prev.data?.files ?? []).map((f) => [f.filename, f]));
  const names = [...new Set([...oldFiles.keys(), ...newFiles.keys()])].sort();
  const diffs = names.map((n) => <FileDiff key={n} name={n} oldFile={oldFiles.get(n)} newFile={newFiles.get(n)} />);
  return <div className="space-y-3">{diffs}</div>;
}

export function RevisionsPanel({ detail }: { detail: GistDetail }) {
  const [open, setOpen] = React.useState<string | null>(detail.history[0]?.version ?? null);
  const h = detail.history;
  if (!h.length) {
    return <EmptyState icon={HistoryIcon} title="No revision history" description="Revision history appears once the gist has been loaded from GitHub." />;
  }
  return (
    <div className="h-full overflow-y-auto">
      <ol className="px-2 py-2">
        {h.map((rev, i) => {
          const prev = h[i + 1]?.version ?? null;
          const isOpen = open === rev.version;
          return (
            <li key={rev.version} className="border-b last:border-b-0">
              <button
                onClick={() => setOpen(isOpen ? null : rev.version)}
                aria-expanded={isOpen}
                className="flex w-full items-start gap-2 rounded-[5px] px-2 py-2 text-left text-[13px] hover:bg-accent"
              >
                {isOpen ? <ChevronDownIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">Revision {h.length - i}</span>
                    {i === 0 && <span className="text-[12px] text-primary">latest</span>}
                    <span className="ml-auto font-mono text-[12px] text-emerald-700 dark:text-emerald-400">+{rev.additions}</span>
                    <span className="font-mono text-[12px] text-red-700 dark:text-red-400">−{rev.deletions}</span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    <Avatar src={rev.user?.avatarUrl} login={rev.user?.login} size={14} />
                    <span title={formatDate(rev.committedAt, true)}>{relativeTime(rev.committedAt)}</span>
                    <span aria-hidden>·</span>
                    <code className="inline-flex items-center gap-1">
                      <GitCommitHorizontalIcon className="size-3" />
                      {rev.version.slice(0, 7)}
                    </code>
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="px-2 pb-3">
                  <RevisionDiff gistId={detail.summary.id} sha={rev.version} prevSha={prev} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
