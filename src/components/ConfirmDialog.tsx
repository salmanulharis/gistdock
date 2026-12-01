import { useUi } from "@/stores/ui";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "./ui/dialog";
import { buttonVariants } from "./ui/button";

/** Single app-wide confirmation dialog, driven by `confirmAction()`. */
export function ConfirmDialog() {
  const req = useUi((s) => s.confirm);
  const close = useUi((s) => s.closeConfirm);
  const choice = useUi((s) => s.choice);
  const closeChoice = useUi((s) => s.closeChoice);
  return (
    <>
      <AlertDialog open={!!req} onOpenChange={(o) => !o && close(false)}>
        {req && (
          <AlertDialogContent>
            <div className="space-y-2">
              <AlertDialogTitle>{req.title}</AlertDialogTitle>
              <AlertDialogDescription>{req.description}</AlertDialogDescription>
            </div>
            <div className="flex justify-end gap-2">
              <AlertDialogCancel onClick={() => close(false)}>Cancel</AlertDialogCancel>
              <AlertDialogAction destructive={req.destructive} onClick={() => close(true)} autoFocus={!req.destructive}>
                {req.confirmLabel ?? "Confirm"}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        )}
      </AlertDialog>
      <AlertDialog open={!!choice} onOpenChange={(o) => !o && closeChoice(null)}>
        {choice && (
          <AlertDialogContent>
            <div className="space-y-2">
              <AlertDialogTitle>{choice.title}</AlertDialogTitle>
              <AlertDialogDescription>{choice.description}</AlertDialogDescription>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {choice.choices.map((c, i) => (
                <button
                  key={c.id}
                  autoFocus={i === 0}
                  onClick={() => closeChoice(c.id === "cancel" ? null : c.id)}
                  className={cn(buttonVariants({ variant: c.variant ?? "default" }))}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}
