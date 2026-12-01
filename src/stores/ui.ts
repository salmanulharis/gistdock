import { create } from "zustand";

interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  resolve: (ok: boolean) => void;
}

export interface Choice {
  id: string;
  label: string;
  variant?: "default" | "destructive" | "outline" | "ghost";
}

interface ChoiceRequest {
  title: string;
  description: string;
  choices: Choice[];
  resolve: (id: string | null) => void;
}

export interface CollectionDialogState {
  mode: "create" | "edit";
  collectionId?: number;
  addGistId?: string;
  smart?: boolean;
}

interface UiStore {
  paletteOpen: boolean;
  paletteQuery: string;
  tabSwitcherOpen: boolean;
  collectionDialog: CollectionDialogState | null;
  confirm: ConfirmRequest | null;
  choice: ChoiceRequest | null;
  reconnectOpen: boolean;
  explorerOverlay: boolean;
  setPaletteOpen: (v: boolean, query?: string) => void;
  setTabSwitcherOpen: (v: boolean) => void;
  askConfirm: (r: Omit<ConfirmRequest, "resolve">) => Promise<boolean>;
  closeConfirm: (ok: boolean) => void;
  askChoice: (r: Omit<ChoiceRequest, "resolve">) => Promise<string | null>;
  closeChoice: (id: string | null) => void;
  setReconnectOpen: (v: boolean) => void;
  setExplorerOverlay: (v: boolean) => void;
}

export const useUi = create<UiStore>((set, get) => ({
  paletteOpen: false,
  paletteQuery: "",
  tabSwitcherOpen: false,
  collectionDialog: null,
  confirm: null,
  choice: null,
  reconnectOpen: false,
  explorerOverlay: false,
  setPaletteOpen: (paletteOpen, query) => set({ paletteOpen, paletteQuery: query ?? "" }),
  setTabSwitcherOpen: (tabSwitcherOpen) => set({ tabSwitcherOpen }),
  askConfirm: (r) =>
    new Promise<boolean>((resolve) => {
      get().confirm?.resolve(false);
      set({ confirm: { ...r, resolve } });
    }),
  closeConfirm: (ok) => {
    get().confirm?.resolve(ok);
    set({ confirm: null });
  },
  askChoice: (r) =>
    new Promise<string | null>((resolve) => {
      get().choice?.resolve(null);
      set({ choice: { ...r, resolve } });
    }),
  closeChoice: (id) => {
    get().choice?.resolve(id);
    set({ choice: null });
  },
  setReconnectOpen: (reconnectOpen) => set({ reconnectOpen }),
  setExplorerOverlay: (explorerOverlay) => set({ explorerOverlay }),
}));

export const confirmAction = (r: Omit<ConfirmRequest, "resolve">) => useUi.getState().askConfirm(r);
export const askChoice = (r: Omit<ChoiceRequest, "resolve">) => useUi.getState().askChoice(r);
