import * as React from "react";
import { DropdownMenu as DM, ContextMenu as CM } from "radix-ui";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const contentCls =
  "z-50 min-w-[11rem] overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/0.12)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto";
const itemCls =
  "relative flex min-h-8 cursor-default items-center gap-2.5 rounded-[5px] px-2 py-1 text-[13px] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:data-[highlighted]:bg-destructive/10 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground data-[variant=destructive]:[&_svg]:!text-destructive";
const labelCls = "px-2 pt-1.5 pb-1 text-[12px] font-semibold text-muted-foreground";
const sepCls = "-mx-1 my-1 h-px bg-border";
const shortcutCls = "ml-auto pl-4 text-[12px] tracking-wide text-muted-foreground";

// ------------------------------------------------------------ dropdown

export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;
export const DropdownMenuGroup = DM.Group;
export const DropdownMenuSub = DM.Sub;

export function DropdownMenuContent({ className, sideOffset = 4, ...props }: React.ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content sideOffset={sideOffset} className={cn(contentCls, className)} {...props} />
    </DM.Portal>
  );
}

export function DropdownMenuItem({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof DM.Item> & { variant?: "destructive" }) {
  return <DM.Item data-variant={variant} className={cn(itemCls, className)} {...props} />;
}

export function DropdownMenuCheckboxItem({ className, children, ...props }: React.ComponentProps<typeof DM.CheckboxItem>) {
  return (
    <DM.CheckboxItem className={cn(itemCls, "pl-7", className)} {...props}>
      <span className="absolute left-2 flex size-3.5 items-center justify-center">
        <DM.ItemIndicator>
          <CheckIcon className="size-3.5" />
        </DM.ItemIndicator>
      </span>
      {children}
    </DM.CheckboxItem>
  );
}

export const DropdownMenuRadioGroup = DM.RadioGroup;
export function DropdownMenuRadioItem({ className, children, ...props }: React.ComponentProps<typeof DM.RadioItem>) {
  return (
    <DM.RadioItem className={cn(itemCls, "pl-7", className)} {...props}>
      <span className="absolute left-2 flex size-3.5 items-center justify-center">
        <DM.ItemIndicator>
          <span className="size-1.5 rounded-full bg-foreground" />
        </DM.ItemIndicator>
      </span>
      {children}
    </DM.RadioItem>
  );
}

export const DropdownMenuLabel = ({ className, ...props }: React.ComponentProps<typeof DM.Label>) => (
  <DM.Label className={cn(labelCls, className)} {...props} />
);
export const DropdownMenuSeparator = ({ className, ...props }: React.ComponentProps<typeof DM.Separator>) => (
  <DM.Separator className={cn(sepCls, className)} {...props} />
);
export const MenuShortcut = ({ className, ...props }: React.ComponentProps<"span">) => (
  <span className={cn(shortcutCls, className)} {...props} />
);

export function DropdownMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof DM.SubTrigger>) {
  return (
    <DM.SubTrigger className={cn(itemCls, "data-[state=open]:bg-accent", className)} {...props}>
      {children}
      <ChevronRightIcon className="ml-auto size-3.5" />
    </DM.SubTrigger>
  );
}

export function DropdownMenuSubContent({ className, ...props }: React.ComponentProps<typeof DM.SubContent>) {
  return (
    <DM.Portal>
      <DM.SubContent className={cn(contentCls, className)} {...props} />
    </DM.Portal>
  );
}

// ------------------------------------------------------------- context

export const ContextMenu = CM.Root;
export const ContextMenuTrigger = CM.Trigger;
export const ContextMenuSub = CM.Sub;

export function ContextMenuContent({ className, ...props }: React.ComponentProps<typeof CM.Content>) {
  return (
    <CM.Portal>
      <CM.Content className={cn(contentCls, className)} {...props} />
    </CM.Portal>
  );
}

export function ContextMenuItem({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof CM.Item> & { variant?: "destructive" }) {
  return <CM.Item data-variant={variant} className={cn(itemCls, className)} {...props} />;
}

export const ContextMenuLabel = ({ className, ...props }: React.ComponentProps<typeof CM.Label>) => (
  <CM.Label className={cn(labelCls, className)} {...props} />
);
export const ContextMenuSeparator = ({ className, ...props }: React.ComponentProps<typeof CM.Separator>) => (
  <CM.Separator className={cn(sepCls, className)} {...props} />
);

export function ContextMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof CM.SubTrigger>) {
  return (
    <CM.SubTrigger className={cn(itemCls, "data-[state=open]:bg-accent", className)} {...props}>
      {children}
      <ChevronRightIcon className="ml-auto size-3.5" />
    </CM.SubTrigger>
  );
}

export function ContextMenuSubContent({ className, ...props }: React.ComponentProps<typeof CM.SubContent>) {
  return (
    <CM.Portal>
      <CM.SubContent className={cn(contentCls, className)} {...props} />
    </CM.Portal>
  );
}
