import * as React from "react";
import { toast } from "sonner";
import { FolderIcon, FolderKanbanIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, SparklesIcon, Trash2Icon } from "lucide-react";
import { api, type CollectionInput } from "@/lib/ipc";
import { collectionMembers, gistLanguages, gistTitle } from "@/lib/gist";
import type { Collection, SmartFilter } from "@/lib/types";
import { cn } from "@/lib/utils";
import { invalidateLocal, reportError, useCollections, useGists, useTags } from "@/hooks/queries";
import { confirmAction, useUi } from "@/stores/ui";
import { useExplorer } from "@/stores/explorer";
import { revealExplorer } from "@/hooks/useShortcuts";
import { COLLECTION_COLORS } from "@/lib/collectionColors";
import { EmptyState, LanguageDot } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/menu";
import { Badge, Checkbox, Select, Switch } from "@/components/ui/misc";

const EXAMPLES = ["Python Utilities", "WordPress Snippets", "Flutter", "JavaScript Helpers", "SQL Queries", "Server Commands", "Personal Notes"];

export function CollectionsPage() {
  const { data: collections, isLoading } = useCollections();
  const { data: gists } = useGists();
  const open = (mode: "create", smart = false) => useUi.setState({ collectionDialog: { mode, smart } });

  const remove = async (c: Collection) => {
    const ok = await confirmAction({
      title: `Delete "${c.name}"?`,
      description: "Only the local collection is removed. The gists themselves stay untouched on GitHub.",
      confirmLabel: "Delete collection",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteCollection(c.id);
      invalidateLocal();
      toast.success("Collection deleted");
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">Collections</h1>
            <p className="text-[13px] text-muted-foreground">
              Organize gists into folders that live only on this PC. Collections never modify your gists on GitHub.
            </p>
          </div>
          <Button variant="outline" onClick={() => open("create", true)}>
            <SparklesIcon /> Smart collection
          </Button>
          <Button onClick={() => open("create")}>
            <PlusIcon /> New collection
          </Button>
        </div>

        {!isLoading && !collections?.length ? (
          <EmptyState
            icon={FolderKanbanIcon}
            title="No collections yet"
            description={`Group related snippets, e.g. ${EXAMPLES.slice(0, 4).join(", ")}. Smart collections fill themselves from rules like language or tags.`}
            action={
              <Button onClick={() => open("create")}>
                <PlusIcon /> Create a collection
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {(collections ?? []).map((c) => {
              const members = collectionMembers(c, gists ?? []);
              const langs = [...new Set(members.flatMap((g) => gistLanguages(g)))].slice(0, 5);
              return (
                <div
                  key={c.id}
                  role="button"
                  onClick={() => {
                    useExplorer.getState().setScope(`collection:${c.id}`);
                    revealExplorer();
                  }}
                  className="group flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-xs transition-colors hover:border-foreground/20"
                >
                  <div className="flex items-center gap-2">
                    <span className="flex size-8 items-center justify-center rounded-lg" style={{ backgroundColor: `${COLLECTION_COLORS[c.color] ?? COLLECTION_COLORS.blue}22` }}>
                      {c.smartFilter ? (
                        <SparklesIcon className="size-4" style={{ color: COLLECTION_COLORS[c.color] }} />
                      ) : (
                        <FolderIcon className="size-4" style={{ color: COLLECTION_COLORS[c.color] }} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold">{c.name}</div>
                      <div className="text-[12px] text-muted-foreground">
                        {members.length} gist{members.length === 1 ? "" : "s"}
                        {c.smartFilter && " · smart"}
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" onClick={(e) => e.stopPropagation()} className="opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100">
                          <MoreHorizontalIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onSelect={() => useUi.setState({ collectionDialog: { mode: "edit", collectionId: c.id } })}>
                          <PencilIcon /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(c)}>
                          <Trash2Icon /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="min-h-[2.5rem] space-y-0.5">
                    {members.slice(0, 3).map((g) => (
                      <div key={g.id} className="truncate text-[12px] text-muted-foreground">
                        {gistTitle(g)}
                      </div>
                    ))}
                    {members.length === 0 && <div className="text-[12px] text-muted-foreground italic">Empty</div>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {langs.map((l) => (
                      <LanguageDot key={l} language={l} className="size-2" />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const emptySmart: SmartFilter = { query: "", visibility: null, languages: [], tags: [], starred: null, minFiles: null, updatedWithinDays: null };

export function CollectionDialog() {
  const state = useUi((s) => s.collectionDialog);
  const { data: collections } = useCollections();
  const { data: gists } = useGists();
  const { data: tags } = useTags();
  const editing = state?.mode === "edit" ? collections?.find((c) => c.id === state.collectionId) : undefined;

  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState("blue");
  const [smart, setSmart] = React.useState(false);
  const [filter, setFilter] = React.useState<SmartFilter>(emptySmart);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!state) return;
    setName(editing?.name ?? "");
    setColor(editing?.color ?? "blue");
    setSmart(editing ? !!editing.smartFilter : !!state.smart);
    setFilter(editing?.smartFilter ?? emptySmart);
  }, [state, editing]);

  const languages = React.useMemo(() => {
    const s = new Set<string>();
    for (const g of gists ?? []) for (const l of gistLanguages(g)) s.add(l);
    return [...s].sort();
  }, [gists]);

  const preview = React.useMemo(
    () => (smart ? collectionMembers({ id: -1, name, color, icon: null, smartFilter: filter, createdAt: "", gistCount: 0 }, gists ?? []).length : null),
    [smart, filter, gists, name, color],
  );

  const close = () => useUi.setState({ collectionDialog: null });
  const save = async () => {
    const input: CollectionInput = { name: name.trim(), color, icon: null, smartFilter: smart ? filter : null };
    if (!input.name) return toast.error("Give the collection a name");
    setSaving(true);
    try {
      if (editing) {
        await api.updateCollection(editing.id, input);
        toast.success("Collection updated");
      } else {
        const id = await api.createCollection(input);
        if (state?.addGistId && !smart) await api.setCollectionMembership(id, [state.addGistId], true);
        toast.success("Collection created");
      }
      invalidateLocal();
      close();
    } catch (e) {
      reportError(e);
    } finally {
      setSaving(false);
    }
  };

  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit collection" : "New collection"}</DialogTitle>
          <DialogDescription>Collections are local metadata. They are stored on this PC and never change your gists.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="col-name">Name</Label>
            <Input
              id="col-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. WordPress Snippets"
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && !smart && save()}
            />
            {!editing && !name && (
              <div className="flex flex-wrap gap-1">
                {EXAMPLES.map((x) => (
                  <button key={x} onClick={() => setName(x)} className="rounded border border-dashed px-1.5 text-[12px] text-muted-foreground hover:text-foreground">
                    {x}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Color</Label>
            <div className="flex gap-2">
              {Object.entries(COLLECTION_COLORS).map(([k, v]) => (
                <button
                  key={k}
                  aria-label={k}
                  onClick={() => setColor(k)}
                  className={cn("size-6 rounded-full ring-offset-2 ring-offset-popover transition", color === k && "ring-2 ring-foreground/60")}
                  style={{ backgroundColor: v }}
                />
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
            <div>
              <div className="flex items-center gap-1.5 text-[13px] font-medium">
                <SparklesIcon className="size-3.5" /> Smart collection
              </div>
              <div className="text-[12px] text-muted-foreground">Automatically includes gists that match rules.</div>
            </div>
            <Switch checked={smart} onCheckedChange={setSmart} />
          </label>
          {smart && (
            <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
              <div className="space-y-1">
                <Label className="text-[12px]">Text / query</Label>
                <Input value={filter.query ?? ""} onChange={(e) => setFilter({ ...filter, query: e.target.value })} placeholder="e.g. wp_ or ext:sql" className="h-7" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[12px]">Visibility</Label>
                  <Select
                    value={filter.visibility ?? "any"}
                    onValueChange={(v) => setFilter({ ...filter, visibility: v === "any" ? null : (v as "public" | "secret") })}
                    options={[
                      { value: "any", label: "Any" },
                      { value: "public", label: "Public" },
                      { value: "secret", label: "Secret" },
                    ]}
                    className="h-7"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[12px]">Updated within</Label>
                  <Select
                    value={String(filter.updatedWithinDays ?? 0)}
                    onValueChange={(v) => setFilter({ ...filter, updatedWithinDays: Number(v) || null })}
                    options={[
                      { value: "0", label: "Any time" },
                      { value: "7", label: "7 days" },
                      { value: "30", label: "30 days" },
                      { value: "90", label: "90 days" },
                      { value: "365", label: "1 year" },
                    ]}
                    className="h-7"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[13px]">
                <Checkbox checked={!!filter.starred} onCheckedChange={(v) => setFilter({ ...filter, starred: v ? true : null })} /> Starred only
              </label>
              <label className="flex items-center gap-2 text-[13px]">
                <Checkbox checked={(filter.minFiles ?? 0) >= 2} onCheckedChange={(v) => setFilter({ ...filter, minFiles: v ? 2 : null })} /> Multi-file gists only
              </label>
              {languages.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-[12px]">Languages (any of)</Label>
                  <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                    {languages.map((l) => (
                      <button
                        key={l}
                        onClick={() => setFilter({ ...filter, languages: toggle(filter.languages, l) })}
                        className={cn(
                          "inline-flex items-center gap-1 rounded border px-1.5 text-[12px]",
                          filter.languages.includes(l) ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground",
                        )}
                      >
                        <LanguageDot language={l} className="size-2" /> {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(tags?.length ?? 0) > 0 && (
                <div className="space-y-1">
                  <Label className="text-[12px]">Tags (all of)</Label>
                  <div className="flex flex-wrap gap-1">
                    {tags!.map((t) => (
                      <button
                        key={t.tag}
                        onClick={() => setFilter({ ...filter, tags: toggle(filter.tags, t.tag) })}
                        className={cn(
                          "rounded border px-1.5 text-[12px]",
                          filter.tags.includes(t.tag) ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground",
                        )}
                      >
                        #{t.tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <Badge variant="primary">Matches {preview} gist{preview === 1 ? "" : "s"} right now</Badge>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving || !name.trim()}>
            {editing ? "Save" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
