// Lazy CodeMirror language loading + a lightweight highlighter used for card
// previews (no editor instance — just a parse + token classes).
import { LanguageDescription, type LanguageSupport } from "@codemirror/language";
import { classHighlighter, highlightTree } from "@lezer/highlight";

let languageList: Promise<readonly LanguageDescription[]> | null = null;

function languages() {
  languageList ??= import("@codemirror/language-data").then((m) => m.languages);
  return languageList;
}

const NAME_ALIASES: Record<string, string> = {
  Shell: "Shell",
  TSX: "TSX",
  "Vim Script": "Vim Script",
  Batchfile: "Shell",
  Text: "",
};

const supportCache = new Map<string, Promise<LanguageSupport | null>>();

/** Resolves CodeMirror language support from the filename, falling back to the language name. */
export function loadLanguage(filename: string, language?: string | null): Promise<LanguageSupport | null> {
  const key = `${filename.toLowerCase()}|${language ?? ""}`;
  let p = supportCache.get(key);
  if (!p) {
    p = languages()
      .then(async (langs) => {
        let desc = LanguageDescription.matchFilename(langs, filename);
        if (!desc && language) {
          const name = NAME_ALIASES[language] ?? language;
          if (name) desc = LanguageDescription.matchLanguageName(langs, name, true);
        }
        return desc ? await desc.load() : null;
      })
      .catch(() => null);
    supportCache.set(key, p);
  }
  return p;
}

export type Segment = [text: string, cls: string | null];

const segCache = new Map<string, Segment[]>();
const SEG_CACHE_MAX = 400;

export function cachedSegments(key: string): Segment[] | undefined {
  return segCache.get(key);
}

/** Highlights `code` into token segments. Returns plain text on failure. */
export async function highlightSegments(code: string, filename: string, language?: string | null): Promise<Segment[]> {
  const key = `${filename}|${language}|${code}`;
  const hit = segCache.get(key);
  if (hit) return hit;
  let out: Segment[] = [[code, null]];
  try {
    const support = await loadLanguage(filename, language);
    if (support) {
      const tree = support.language.parser.parse(code);
      const segs: Segment[] = [];
      let pos = 0;
      highlightTree(tree, classHighlighter, (from, to, classes) => {
        if (from > pos) segs.push([code.slice(pos, from), null]);
        segs.push([code.slice(from, to), classes]);
        pos = to;
      });
      if (pos < code.length) segs.push([code.slice(pos), null]);
      out = segs;
    }
  } catch {
    /* fall back to plain text */
  }
  if (segCache.size >= SEG_CACHE_MAX) {
    const first = segCache.keys().next().value;
    if (first !== undefined) segCache.delete(first);
  }
  segCache.set(key, out);
  return out;
}
