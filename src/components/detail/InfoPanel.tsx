import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, CopyIcon, ExternalLinkIcon, GitForkIcon, PlusIcon, XIcon } from "lucide-react";
import { api } from "@/lib/ipc";
import type { GistDetail, GistSummary } from "@/lib/types";
import { formatBytes, formatDate, relativeTime } from "@/lib/utils";
import { fileLanguage } from "@/lib/gist";
import { invalidateLocal, qk, reportError, useCollections, useTags } from "@/hooks/queries";
import { copyText } from "@/hooks/useCopy";
import { useUi } from "@/stores/ui";
import { Avatar, EmptyState, ErrorState, LanguageLabel, VisibilityBadge } from "../common";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Skeleton } from "../ui/misc";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] items-start gap-3 py-1.5 text-[13px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function CopyField({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <code className="selectable min-w-0 flex-1 truncate rounded-md border bg-muted/50 px-2 py-1 font-mono text-[12px]" title={value}>
        {value}
      </code>
      <Button variant="outline" size="icon-sm" aria-label={`Copy ${label}`} onClick={() => copyText(value, undefined, `Copied ${label}`)}>
        <CopyIcon />
      </Button>
    </div>
  );
}

export function TagEditor({ gist }: { gist: GistSummary }) {
  const [input, setInput] = React.useState("");
  const { data: allTags } = useTags();
  const save = async (tags: string[]) => {
    try {
      await api.setTags(gist.id, tags);
      invalidateLocal();
    } catch (e) {
      reportError(e);
    }
  };
  const add = (t: string) => {
    const tag = t.trim().replace(/^#/, "");
    if (!tag || gist.tags.some((x) => x.toLowerCase() === tag.toLowerCase())) return;
    save([...gist.tags, tag]);
    setInput("");
  };
  const suggestions = (allTags ?? [])
    .map((t) => t.tag)
    .filter((t) => !gist.tags.includes(t) && (!input || t.toLowerCase().includes(input.toLowerCase())))
    .slice(0, 8);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {gist.tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[12px] text-primary">
            #{t}
            <button aria-label={`Remove tag ${t}`} onClick={() => save(gist.tags.filter((x) => x !== t))} className="opacity-60 hover:opacity-100">
              <XIcon className="size-3" />
            </button>
          </span>
        ))}
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(input);
            } else if (e.key === "Backspace" && !input && gist.tags.length) {
              save(gist.tags.slice(0, -1));
            }
          }}
          placeholder={gist.tags.length ? "Add tag…" : "Add a tag (Enter)"}
          className="h-7 w-36 text-[12px]"
        />
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {suggestions.map((t) => (
            <button key={t} onClick={() => add(t)} className="rounded border border-dashed px-1.5 text-[12px] text-muted-foreground hover:border-primary hover:text-primary">
              + {t}
            </button>
          ))}
        </div>
      )}
      <p className="text-[12px] text-muted-foreground">Tags are stored locally on this PC and never change the gist on GitHub.</p>
    </div>
  );
}

function CollectionToggles({ gist }: { gist: GistSummary }) {
  const { data } = useCollections();
  const manual = (data ?? []).filter((c) => !c.smartFilter);
  const toggle = async (id: number) => {
    try {
      await api.setCollectionMembership(id, [gist.id], !gist.collectionIds.includes(id));
      invalidateLocal();
    } catch (e) {
      reportError(e);
    }
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {manual.map((c) => {
        const on = gist.collectionIds.includes(c.id);
        return (
          <button
            key={c.id}
            onClick={() => toggle(c.id)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[12px] transition-colors ${on ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"}`}
          >
            {on ? <CheckIcon className="size-3" /> : <PlusIcon className="size-3" />}
            {c.name}
          </button>
        );
      })}
      <button
        onClick={() => useUi.setState({ collectionDialog: { mode: "create", addGistId: gist.id } })}
        className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-[12px] text-muted-foreground hover:text-foreground"
      >
        <PlusIcon className="size-3" /> New collection
      </button>
    </div>
  );
}

export function ForksPanel({ gist }: { gist: GistSummary }) {
  const q = useQuery({ queryKey: qk.forks(gist.id), queryFn: () => api.listForks(gist.id), staleTime: 5 * 60_000 });
  if (q.isLoading)
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <EmptyState icon={GitForkIcon} title="No forks" description="Nobody has forked this gist yet." />;
  return (
    <ul className="mx-auto max-w-3xl divide-y p-4">
      {q.data.map((f) => (
        <li key={f.id} className="flex items-center gap-3 py-2 text-[13px]">
          <Avatar src={f.owner?.avatarUrl} login={f.owner?.login} size={24} />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{f.owner?.login ?? "unknown"}</div>
            <div className="text-[12px] text-muted-foreground">
              Forked {relativeTime(f.createdAt)} · updated {relativeTime(f.updatedAt)}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => api.openExternal(f.htmlUrl).catch(reportError)}>
            <ExternalLinkIcon /> Open
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function InfoPanel({ detail }: { detail: GistDetail }) {
  const g = detail.summary;
  const embed = `<script src="${g.htmlUrl}.js"></script>`;
  const totalSize = detail.files.reduce((a, f) => a + f.size, 0);
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 p-5">
        <section>
          <h4 className="mb-1 text-[12px] font-semibold text-muted-foreground">Organize (local)</h4>
          <dl>
            <Row label="Tags">
              <TagEditor gist={g} />
            </Row>
            <Row label="Collections">
              <CollectionToggles gist={g} />
            </Row>
          </dl>
        </section>

        <section>
          <h4 className="mb-1 text-[12px] font-semibold text-muted-foreground">Sharing</h4>
          <dl>
            <Row label="Visibility">
              <div className="space-y-1">
                <VisibilityBadge isPublic={g.public} />
                <p className="text-[12px] text-muted-foreground">
                  {g.public
                    ? "Listed on your profile and discoverable by anyone."
                    : "Unlisted: not shown on your profile or in search, but anyone who has the link can view it. Secret gists are not private."}
                </p>
              </div>
            </Row>
            <Row label="Gist URL">
              <CopyField value={g.htmlUrl} label="gist URL" />
            </Row>
            <Row label="Embed">
              <CopyField value={embed} label="embed code" />
            </Row>
            <Row label="Clone (HTTPS)">
              <CopyField value={`${g.htmlUrl}.git`} label="clone URL" />
            </Row>
          </dl>
        </section>

        <section>
          <h4 className="mb-1 text-[12px] font-semibold text-muted-foreground">Details</h4>
          <dl>
            <Row label="Owner">
              <span className="inline-flex items-center gap-2">
                <Avatar src={g.owner?.avatarUrl} login={g.owner?.login} size={18} />
                {g.owner?.login ?? "—"}
                {g.isMine && <span className="text-[12px] text-muted-foreground">(you)</span>}
              </span>
            </Row>
            <Row label="ID">
              <code className="selectable font-mono text-[12px]">{g.id}</code>
            </Row>
            <Row label="Created">{formatDate(g.createdAt, true)}</Row>
            <Row label="Last updated">
              {formatDate(g.updatedAt, true)} <span className="text-muted-foreground">({relativeTime(g.updatedAt)})</span>
            </Row>
            <Row label="Comments">{g.comments}</Row>
            <Row label="Forks">{detail.forksCount}</Row>
            {detail.forkOf && (
              <Row label="Forked from">
                <button className="text-primary hover:underline" onClick={() => detail.forkOf?.htmlUrl && api.openExternal(detail.forkOf.htmlUrl).catch(reportError)}>
                  {detail.forkOf.owner?.login ?? "unknown"}/{detail.forkOf.id.slice(0, 8)}
                </button>
              </Row>
            )}
            <Row label="Revisions">{detail.history.length}</Row>
            <Row label="Files">
              <ul className="space-y-1">
                {detail.files.map((f) => (
                  <li key={f.filename} className="flex items-center gap-3 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate font-mono">{f.filename}</span>
                    <LanguageLabel language={fileLanguage(f)} />
                    <span className="w-16 text-right text-muted-foreground">{formatBytes(f.size)}</span>
                  </li>
                ))}
                <li className="pt-1 text-[12px] text-muted-foreground">Total {formatBytes(totalSize)}</li>
              </ul>
            </Row>
          </dl>
        </section>

        <section>
          <h4 className="mb-1 text-[12px] font-semibold text-muted-foreground">Your usage (local)</h4>
          <dl>
            <Row label="Viewed">
              {g.viewCount} times{g.lastViewedAt && <span className="text-muted-foreground"> · last {relativeTime(g.lastViewedAt)}</span>}
            </Row>
            <Row label="Copied">
              {g.copyCount} times{g.lastCopiedAt && <span className="text-muted-foreground"> · last {relativeTime(g.lastCopiedAt)}</span>}
            </Row>
          </dl>
        </section>
      </div>
    </div>
  );
}
