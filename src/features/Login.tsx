import * as React from "react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, CopyIcon, ExternalLinkIcon, FileCode2Icon, KeyRoundIcon, LogInIcon, Loader2Icon, RefreshCwIcon, ShieldCheckIcon, TerminalSquareIcon } from "lucide-react";
import { api, toAppError } from "@/lib/ipc";
import type { DeviceCodeInfo } from "@/lib/types";
import { qk, queryClient, useAppInfo, useAuth } from "@/hooks/queries";
import { useSettings } from "@/stores/settings";
import { useUi } from "@/stores/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Phase = "idle" | "starting" | "waiting" | "success" | "error";

/** GitHub device authorization flow UI. The token never reaches the webview. */
export function DeviceFlow({ onDone, compact }: { onDone?: () => void; compact?: boolean }) {
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [code, setCode] = React.useState<DeviceCodeInfo | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const alive = React.useRef(true);

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      api.authCancel().catch(() => {});
    };
  }, []);

  const start = async () => {
    setPhase("starting");
    setError(null);
    try {
      const c = await api.authStart();
      if (!alive.current) return;
      setCode(c);
      setPhase("waiting");
      // Copy the code and open GitHub in one go.
      api.copyText(c.userCode).then(() => setCopied(true)).catch(() => {});
      api.openExternal(c.verificationUri).catch(() => {});
      const account = await api.authPoll();
      if (!alive.current) return;
      setPhase("success");
      toast.success(`Signed in as ${account.login}`);
      await queryClient.invalidateQueries({ queryKey: qk.auth });
      queryClient.invalidateQueries({ queryKey: qk.gists });
      onDone?.();
    } catch (e) {
      const err = toAppError(e);
      if (err.kind === "cancelled" || !alive.current) return;
      setError(err.message);
      setPhase("error");
    }
  };

  const cancel = () => {
    api.authCancel().catch(() => {});
    setPhase("idle");
    setCode(null);
  };

  if (phase === "waiting" && code) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-[13px] text-muted-foreground">Enter this code on GitHub to authorize GistDock:</p>
        <div className="flex items-center justify-center gap-2">
          <code className="selectable rounded-lg border bg-muted px-4 py-2 font-mono text-2xl font-semibold tracking-[0.2em]">{code.userCode}</code>
          <Button
            variant="outline"
            size="icon"
            aria-label="Copy code"
            onClick={() => api.copyText(code.userCode).then(() => setCopied(true))}
          >
            {copied ? <CheckIcon className="text-emerald-500" /> : <CopyIcon />}
          </Button>
        </div>
        <Button variant="outline" onClick={() => api.openExternal(code.verificationUri)}>
          <ExternalLinkIcon /> Open {code.verificationUri.replace(/^https:\/\//, "")}
        </Button>
        <div className="flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" /> Waiting for authorization…
        </div>
        <Button variant="ghost" size="sm" onClick={cancel}>
          Cancel
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Button size="lg" className="w-full" onClick={start} disabled={phase === "starting" || phase === "success"}>
        {phase === "starting" || phase === "success" ? <Loader2Icon className="animate-spin" /> : <LogInIcon />}
        Sign in with GitHub
      </Button>
      {error && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12.5px] text-destructive">{error}</p>}
      {!compact && (
        <p className="text-center text-[12px] text-muted-foreground">
          You'll authorize GistDock on github.com. GistDock never sees your password.
        </p>
      )}
    </div>
  );
}

function ClientIdSetup() {
  const update = useSettings((s) => s.update);
  const [value, setValue] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await update({ githubClientId: value.trim() });
      queryClient.invalidateQueries({ queryKey: qk.appInfo });
    } catch (e) {
      toast.error("Invalid client ID", { description: toAppError(e).message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-[12.5px]">
        <KeyRoundIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="space-y-1">
          <p className="font-medium">One-time setup: connect a GitHub App</p>
          <p className="text-muted-foreground">
            GistDock signs in through a GitHub App you control (free, no secret needed). Register one with <em>Gists: read &amp; write</em> permission and
            device flow enabled, then paste its client ID below.
          </p>
          <button className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => api.openExternal("https://github.com/settings/apps/new")}>
            Register a GitHub App <ExternalLinkIcon className="size-3" />
          </button>
          <span className="text-muted-foreground"> · step-by-step guide in docs/GITHUB_APP_SETUP.md</span>
        </div>
      </div>
      <div className="flex gap-2">
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Client ID, e.g. Iv23liAbCdEf12345678" className="font-mono" onKeyDown={(e) => e.key === "Enter" && save()} />
        <Button onClick={save} disabled={!value.trim() || saving}>
          Save
        </Button>
      </div>
    </div>
  );
}


const GH_CLI_KEY = ["ghCli"] as const;

function useGhCli() {
  return useQuery({ queryKey: GH_CLI_KEY, queryFn: api.ghCliStatus, staleTime: 0, gcTime: 0, retry: false });
}

function CommandHint({ cmd }: { cmd: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted px-1.5 py-0.5 align-middle">
      <code className="selectable truncate font-mono text-[12px]">{cmd}</code>
      <button
        type="button"
        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
        aria-label={`Copy command ${cmd}`}
        onClick={() =>
          api
            .copyText(cmd)
            .then(() => setCopied(true))
            .catch(() => {})
        }
      >
        {copied ? <CheckIcon className="size-3 text-emerald-500" /> : <CopyIcon className="size-3" />}
      </button>
    </span>
  );
}

/**
 * Sign-in through an existing GitHub CLI login. The token is read and kept by
 * the Rust backend; the webview only sees account names.
 */
export function GhCliConnect({ preferLogin, onDone, compact }: { preferLogin?: string; onDone?: () => void; compact?: boolean }) {
  const { data: status, isFetching, refetch, isLoading } = useGhCli();
  const usable = React.useMemo(() => (status?.accounts ?? []).filter((a) => a.ok), [status]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const fallback = usable.find((a) => a.login.toLowerCase() === preferLogin?.toLowerCase()) ?? usable.find((a) => a.active) ?? usable[0];
  const chosen = usable.find((a) => a.login === selected) ?? fallback;

  const connect = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const account = await api.authConnectGhCli(chosen.login);
      toast.success(`Signed in as ${account.login}`, { description: "Connected with GitHub CLI" });
      await queryClient.invalidateQueries({ queryKey: qk.auth });
      queryClient.invalidateQueries({ queryKey: qk.gists });
      onDone?.();
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const checkAgain = (
    <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
      <RefreshCwIcon className={isFetching ? "animate-spin" : undefined} /> Check again
    </Button>
  );

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground" role="status">
        <Loader2Icon className="size-3.5 animate-spin" /> Looking for GitHub CLI…
      </div>
    );
  }

  if (!status?.installed) {
    return (
      <div className="space-y-2 text-[12.5px]" data-testid="gh-cli-missing">
        <div className="flex items-start gap-2">
          <TerminalSquareIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Use GitHub CLI instead?</span> GitHub CLI wasn't found. Install it, run <CommandHint cmd="gh auth login" /> in a
            terminal, then check again. GistDock never installs software or signs in for you.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => api.openExternal("https://cli.github.com/").catch(() => {})}>
            <ExternalLinkIcon /> Get GitHub CLI
          </Button>
          {checkAgain}
        </div>
      </div>
    );
  }

  if (usable.length === 0) {
    const broken = status.accounts.filter((a) => !a.ok);
    return (
      <div className="space-y-2 text-[12.5px]" data-testid="gh-cli-signed-out">
        <div className="flex items-start gap-2">
          <TerminalSquareIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="space-y-1 text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">GitHub CLI {status.version ?? ""}</span>{" "}
              {broken.length > 0
                ? `has ${broken.length === 1 ? "a login" : "logins"} for ${broken.map((a) => a.login).join(", ")} that no longer work${broken.length === 1 ? "s" : ""}.`
                : "is installed but not signed in to github.com."}{" "}
              Run <CommandHint cmd="gh auth login" /> in a terminal, then check again.
            </p>
            {status.error && <p className="text-destructive">{status.error}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1">{checkAgain}</div>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="gh-cli-ready">
      {usable.length > 1 && (
        <div role="radiogroup" aria-label="GitHub CLI account" className="space-y-1">
          {usable.map((a) => (
            <label
              key={a.login}
              className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-[13px] has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <input type="radio" name="gh-account" className="accent-primary" checked={chosen?.login === a.login} onChange={() => setSelected(a.login)} />
              <span className="font-medium">@{a.login}</span>
              {a.active && <span className="rounded bg-muted px-1.5 text-[12px] text-muted-foreground">active in gh</span>}
              {!a.hasGistScope && <span className="ml-auto text-[12px] text-amber-600 dark:text-amber-400">no gist scope</span>}
            </label>
          ))}
        </div>
      )}
      {usable.length === 1 && chosen && (
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-[13px]">
          <TerminalSquareIcon className="size-4 text-muted-foreground" />
          <span>
            GitHub CLI is signed in as <span className="font-medium">@{chosen.login}</span>
          </span>
        </div>
      )}
      {chosen && !chosen.hasGistScope && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
          This login can't edit gists yet (missing the <em>gist</em> scope). Run <CommandHint cmd={`gh auth refresh -h github.com -s gist -u ${chosen.login}`} /> first, or
          connect anyway for read-only use.
        </p>
      )}
      <Button size="lg" className="w-full" onClick={connect} disabled={busy || !chosen}>
        {busy ? <Loader2Icon className="animate-spin" /> : <TerminalSquareIcon />}
        Connect with GitHub CLI
      </Button>
      {error && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12.5px] text-destructive">{error}</p>}
      {!compact && (
        <p className="text-center text-[12px] text-muted-foreground">
          Uses your existing <code className="font-mono">gh</code> login. GistDock keeps the token in memory only and never changes your GitHub CLI setup.
        </p>
      )}
      <div className="flex justify-center">{checkAgain}</div>
    </div>
  );
}

function Or() {
  return (
    <div className="flex items-center gap-3 text-[12px] uppercase tracking-wide text-muted-foreground" aria-hidden>
      <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** Both sign-in methods; GitHub CLI first when it has a usable login. */
function SignInOptions({ compact, preferLogin, onDone }: { compact?: boolean; preferLogin?: string; onDone?: () => void }) {
  const { data: info, isLoading } = useAppInfo();
  const clientId = useSettings((s) => s.settings.githubClientId);
  const configured = !!info?.clientIdSource || !!clientId;
  const { data: gh } = useGhCli();
  const ghReady = !!gh?.accounts.some((a) => a.ok);
  const [showAppSetup, setShowAppSetup] = React.useState(false);

  const app = isLoading ? null : configured ? (
    <DeviceFlow compact={compact} onDone={onDone} />
  ) : ghReady && !showAppSetup ? (
    <div className="text-center">
      <Button variant="link" size="sm" onClick={() => setShowAppSetup(true)}>
        Sign in with a GitHub App instead
      </Button>
    </div>
  ) : (
    <ClientIdSetup />
  );
  const cli = <GhCliConnect compact={compact} preferLogin={preferLogin} onDone={onDone} />;

  return ghReady ? (
    <div className="space-y-5">
      {cli}
      <Or />
      {app}
    </div>
  ) : (
    <div className="space-y-5">
      {app}
      <Or />
      {cli}
    </div>
  );
}

export function LoginScreen() {
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-background p-6">
      <div className="w-full max-w-md space-y-7">
        <div className="space-y-3 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-foreground text-background shadow-lg">
            <FileCode2Icon className="size-7" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Welcome to GistDock</h1>
            <p className="mt-1 text-[13.5px] text-muted-foreground">Your GitHub Gists as a fast, searchable personal code library.</p>
          </div>
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <SignInOptions />
        </div>
        <ul className="space-y-2 text-[12.5px] text-muted-foreground">
          <li className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4 shrink-0 text-emerald-500" /> Tokens never reach files or the interface: Windows Credential Manager (GitHub App) or memory
            only (GitHub CLI).
          </li>
          <li className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4 shrink-0 text-emerald-500" /> No telemetry, no third-party servers.
          </li>
        </ul>
      </div>
    </div>
  );
}

export function ReconnectDialog() {
  const open = useUi((s) => s.reconnectOpen);
  const { data: auth } = useAuth();
  const close = () => useUi.getState().setReconnectOpen(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reconnect to GitHub</DialogTitle>
          <DialogDescription>
            {auth?.source === "gh_cli" ? "Connect with GitHub CLI again" : "Authorize GistDock again"}. Your settings, collections, drafts and cached gists are kept.
          </DialogDescription>
        </DialogHeader>
        {auth?.problem && <p className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[12.5px] text-amber-800 dark:text-amber-300">{auth.problem}</p>}
        {open && <SignInOptions compact preferLogin={auth?.account?.login} onDone={close} />}
      </DialogContent>
    </Dialog>
  );
}
