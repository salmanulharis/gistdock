import { create } from "zustand";

/** Editor info shown in the status bar (set by the active code view). */
export interface EditorStatus {
  line: number;
  column: number;
  language: string | null;
  eol: "CRLF" | "LF" | null;
  selection: number;
}

export const useStatus = create<{ editor: EditorStatus | null; setEditor: (e: EditorStatus | null) => void }>((set) => ({
  editor: null,
  setEditor: (editor) => set({ editor }),
}));
