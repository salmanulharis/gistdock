import * as React from "react";
import { Dialog as D, AlertDialog as AD } from "radix-ui";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

const overlayCls =
  "fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0";
const contentCls =
  "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border bg-popover p-5 text-popover-foreground shadow-xl duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-[0.98] data-[state=open]:zoom-in-[0.98]";

export function DialogContent({
  className,
  children,
  hideClose,
  ...props
}: React.ComponentProps<typeof D.Content> & { hideClose?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className={overlayCls} />
      <D.Content className={cn(contentCls, "sm:max-w-lg", className)} {...props}>
        {children}
        {!hideClose && (
          <D.Close className="absolute top-3.5 right-3.5 rounded-sm p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-accent hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring outline-none">
            <XIcon className="size-4" />
            <span className="sr-only">Close</span>
          </D.Close>
        )}
      </D.Content>
    </D.Portal>
  );
}

export function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 pr-6", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: React.ComponentProps<typeof D.Title>) {
  return <D.Title className={cn("text-base font-semibold leading-none", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: React.ComponentProps<typeof D.Description>) {
  return <D.Description className={cn("text-[13px] text-muted-foreground", className)} {...props} />;
}

// ---------------------------------------------------------- alert dialog

export const AlertDialog = AD.Root;

export function AlertDialogContent({ className, ...props }: React.ComponentProps<typeof AD.Content>) {
  return (
    <AD.Portal>
      <AD.Overlay className={overlayCls} />
      <AD.Content className={cn(contentCls, "sm:max-w-md", className)} {...props} />
    </AD.Portal>
  );
}

export const AlertDialogTitle = ({ className, ...props }: React.ComponentProps<typeof AD.Title>) => (
  <AD.Title className={cn("text-base font-semibold", className)} {...props} />
);
export const AlertDialogDescription = ({ className, ...props }: React.ComponentProps<typeof AD.Description>) => (
  <AD.Description className={cn("text-[13px] text-muted-foreground", className)} {...props} />
);
export const AlertDialogAction = ({
  className,
  destructive,
  ...props
}: React.ComponentProps<typeof AD.Action> & { destructive?: boolean }) => (
  <AD.Action className={cn(buttonVariants({ variant: destructive ? "destructive" : "default" }), className)} {...props} />
);
export const AlertDialogCancel = ({ className, ...props }: React.ComponentProps<typeof AD.Cancel>) => (
  <AD.Cancel className={cn(buttonVariants({ variant: "outline" }), className)} {...props} />
);
