import * as React from "react";
import { toast } from "sonner";
import {
  ActivityIcon,
  AlertCircleIcon,
  CopyIcon,
  EyeIcon,
  GitForkIcon,
  LogInIcon,
  MessageSquareIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  StarIcon,
  Trash2Icon,
  UploadIcon,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/ipc";
import type { ActivityEntry } from "@/lib/types";
import { cn, dayKey, dayLabel, formatDate } from "@/lib/utils";
import { gistTitle } from "@/lib/gist";
import { invalidateLocal, reportError, useActivity, useGistMap } from "@/hooks/queries";
import { confirmAction } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { EmptyState } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";

const KINDS: Record<string, { icon: LucideIcon; group: string }> = {
  copy: { icon: CopyIcon, group: "copies" },
  create: { icon: PlusIcon, group: "edits" },
  edit: { icon: PencilIcon, group: "edits" },
  delete: { icon: Trash2Icon, group: "edits" },
  remote_delete: { icon: Trash2Icon, group: "sync" },
  fork: { icon: GitForkIcon, group: "edits" },
  star: { icon: StarIcon, group: "edits" },
  unstar: { icon: StarIcon, group: "edits" },
  comment: { icon: MessageSquareIcon, group: "edits" },
  sync: { icon: RefreshCwIcon, group: "sync" },
  sync_error: { icon: AlertCircleIcon, group: "sync" },
  auth: { icon: LogInIcon, group: "sync" },
  restore: { icon: UploadIcon, group: "sync" },
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "copies", label: "Copies" },
  { key: "views", label: "Viewed" },
  { key: "edits", label: "Changes" },
  { key: "sync", label: "Sync" },
];

export function ActivityPage() {
  const { data, isLoading } = useActivity();
  const gistMap = useGistMap();
  const [filter, setFilter] = React.useState("all");

  const views: ActivityEntry[] = React.useMemo(
    () =>
      [...gistMap.values()]
        .filter((g) => g.lastViewedAt)
        .map((g, i) => ({ id: -1 - i, kind: "view", gistId: g.id, title: `Viewed ${gistTitle(g)}`, detail: `${g.viewCount} views`, at: g.lastViewedAt! })),
    [gistMap],
  );

  const entries = React.useMemo(() => {
    let list = filter === "views" ? views : filter === "all" ? [...(data ?? []), ...views] : (data ?? []).filter((e) => (KINDS[e.kind]?.group ?? "edits") === filter);
    list = [...list].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 500);
    const groups: { key: string; label: string; items: ActivityEntry[] }[] = [];
    for (const e of list) {
      const k = dayKey(e.at);
      const last = groups[groups.length - 1];
      if (last?.key === k) last.items.push(e);
      else groups.push({ key: k, label: dayLabel(e.at), items: [e] });
    }
    return groups;
  }, [data, views, filter]);

  const clear = async () => {
    const ok = await confirmAction({
      title: "Clear activity history?",
      description: "This removes the local activity log and usage statistics (recently viewed, copy counts). Your gists, collections and tags are not affected.",
      confirmLabel: "Clear history",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.clearActivity();
      invalidateLocal();
      toast.success("Activity history cleared");
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-4 p-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">Activity</h1>
            <p className="text-[13px] text-muted-foreground">A private, local log of what you've done. Nothing here is sent anywhere.</p>
          </div>
          <Button variant="outline" onClick={clear}>
            <Trash2Icon /> Clear history
          </Button>
        </div>
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={cn("rounded-md px-2.5 py-1 text-[12.5px]", filter === f.key ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <EmptyState icon={ActivityIcon} title="No activity yet" description="Copies, edits, syncs and more will be recorded here." />
        ) : (
          entries.map((g) => (
            <section key={g.key}>
              <h2 className="sticky top-0 z-10 bg-background/95 py-1.5 text-[12px] font-semibold text-muted-foreground backdrop-blur">{g.label}</h2>
              <ol className="relative ml-3 border-l">
                {g.items.map((e) => {
                  const k = e.kind === "view" ? { icon: EyeIcon } : (KINDS[e.kind] ?? { icon: ActivityIcon });
                  const Icon = k.icon;
                  const exists = e.gistId ? gistMap.has(e.gistId) : false;
                  return (
                    <li key={`${e.kind}-${e.id}`} className="relative pb-2 pl-6">
                      <span
                        className={cn(
                          "absolute top-1.5 -left-[11px] flex size-[21px] items-center justify-center rounded-full border bg-background",
                          e.kind === "sync_error" && "border-destructive/40 text-destructive",
                        )}
                      >
                        <Icon className="size-3" />
                      </span>
                      <button
                        disabled={!exists}
                        onClick={(ev) => e.gistId && useWorkspace.getState().openGist(e.gistId, ev.ctrlKey ? "background" : "preview")}
                        className={cn("flex w-full items-baseline gap-3 rounded-md px-2 py-1 text-left", exists && "hover:bg-accent")}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px]">{e.title}</span>
                          {e.detail && <span className="block truncate text-[12px] text-muted-foreground">{e.detail}</span>}
                        </span>
                        <time className="shrink-0 text-[12px] text-muted-foreground" title={formatDate(e.at, true)}>
                          {new Date(e.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                        </time>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
