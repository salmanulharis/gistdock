// Language metadata: colors (GitHub Linguist palette), extension mapping and
// simple detection for new files.

export const LANGUAGE_COLORS: Record<string, string> = {
  Python: "#3572A5",
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  TSX: "#3178c6",
  JSX: "#f1e05a",
  PHP: "#4F5D95",
  Hack: "#878787",
  Dart: "#00B4AB",
  HTML: "#e34c26",
  CSS: "#663399",
  SCSS: "#c6538c",
  Less: "#1d365d",
  SQL: "#e38c00",
  PLSQL: "#dad8d8",
  JSON: "#cbcb41",
  YAML: "#cb171e",
  TOML: "#9c4221",
  XML: "#0060ac",
  Shell: "#89e051",
  PowerShell: "#012456",
  Batchfile: "#C1F12E",
  Java: "#b07219",
  Kotlin: "#A97BFF",
  C: "#555555",
  "C++": "#f34b7d",
  "C#": "#178600",
  Rust: "#dea584",
  Go: "#00ADD8",
  Ruby: "#701516",
  Swift: "#F05138",
  "Objective-C": "#438eff",
  Scala: "#c22d40",
  R: "#198CE7",
  Perl: "#0298c3",
  Lua: "#000080",
  Haskell: "#5e5086",
  Elixir: "#6e4a7e",
  Clojure: "#db5855",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Markdown: "#083fa1",
  Dockerfile: "#384d54",
  Makefile: "#427819",
  Diff: "#88dddd",
  INI: "#d1dbe0",
  GraphQL: "#e10098",
  Text: "#8b949e",
  "Vim Script": "#199f4b",
  Nginx: "#009639",
  "Jupyter Notebook": "#DA5B0B",
  CSV: "#237346",
};

export const FALLBACK_COLOR = "#8b949e";

export function languageColor(lang: string | null | undefined): string {
  if (!lang) return FALLBACK_COLOR;
  return LANGUAGE_COLORS[lang] ?? FALLBACK_COLOR;
}

const EXT_TO_LANG: Record<string, string> = {
  py: "Python",
  pyw: "Python",
  js: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  jsx: "JavaScript",
  ts: "TypeScript",
  mts: "TypeScript",
  tsx: "TSX",
  php: "PHP",
  dart: "Dart",
  html: "HTML",
  htm: "HTML",
  css: "CSS",
  scss: "SCSS",
  less: "Less",
  sql: "SQL",
  json: "JSON",
  jsonc: "JSON",
  yml: "YAML",
  yaml: "YAML",
  toml: "TOML",
  xml: "XML",
  svg: "XML",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  ps1: "PowerShell",
  psm1: "PowerShell",
  bat: "Batchfile",
  cmd: "Batchfile",
  java: "Java",
  kt: "Kotlin",
  kts: "Kotlin",
  c: "C",
  h: "C",
  cpp: "C++",
  cc: "C++",
  cxx: "C++",
  hpp: "C++",
  cs: "C#",
  rs: "Rust",
  go: "Go",
  rb: "Ruby",
  swift: "Swift",
  m: "Objective-C",
  scala: "Scala",
  r: "R",
  pl: "Perl",
  lua: "Lua",
  hs: "Haskell",
  ex: "Elixir",
  exs: "Elixir",
  clj: "Clojure",
  vue: "Vue",
  svelte: "Svelte",
  md: "Markdown",
  markdown: "Markdown",
  diff: "Diff",
  patch: "Diff",
  ini: "INI",
  cfg: "INI",
  conf: "INI",
  graphql: "GraphQL",
  gql: "GraphQL",
  txt: "Text",
  csv: "CSV",
  vim: "Vim Script",
  ipynb: "Jupyter Notebook",
};

export function extensionOf(filename: string): string {
  const lower = filename.toLowerCase();
  const i = lower.lastIndexOf(".");
  return i > 0 ? lower.slice(i + 1) : "";
}

export function languageFromFilename(filename: string): string | null {
  const lower = filename.toLowerCase();
  if (lower === "dockerfile" || lower.endsWith(".dockerfile")) return "Dockerfile";
  if (lower === "makefile") return "Makefile";
  if (lower === ".bashrc" || lower === ".zshrc" || lower === ".profile") return "Shell";
  return EXT_TO_LANG[extensionOf(filename)] ?? null;
}

/** Best-effort detection from content, for files without a known extension. */
export function detectLanguageFromContent(content: string): string | null {
  const head = content.trimStart().slice(0, 500);
  if (/^#!.*\b(bash|sh|zsh)\b/.test(head)) return "Shell";
  if (/^#!.*\bpython/.test(head)) return "Python";
  if (/^#!.*\bnode\b/.test(head)) return "JavaScript";
  if (head.startsWith("<?php")) return "PHP";
  if (/^<!doctype html|^<html/i.test(head)) return "HTML";
  if (/^<\?xml/.test(head)) return "XML";
  if (/^(\{|\[)/.test(head)) {
    try {
      JSON.parse(content);
      return "JSON";
    } catch {
      /* not JSON */
    }
  }
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|WITH)\s/i.test(head)) return "SQL";
  if (/^(import|from)\s+\w+.*\n|^def\s+\w+\(/m.test(head) && /:\s*$/m.test(head)) return "Python";
  if (/^(const|let|import|export|function)\s/m.test(head)) return "JavaScript";
  if (/^---\s*$/m.test(head) || /^\w[\w-]*:\s+\S/m.test(head)) return "YAML";
  if (/^#{1,6}\s/m.test(head)) return "Markdown";
  return null;
}

export function detectLanguage(filename: string, content: string): string | null {
  return languageFromFilename(filename) ?? detectLanguageFromContent(content);
}

const LANG_TO_EXT: Record<string, string> = {
  Python: "py",
  JavaScript: "js",
  TypeScript: "ts",
  PHP: "php",
  Dart: "dart",
  HTML: "html",
  CSS: "css",
  SQL: "sql",
  JSON: "json",
  YAML: "yml",
  Shell: "sh",
  Java: "java",
  C: "c",
  "C++": "cpp",
  Rust: "rs",
  Go: "go",
  Markdown: "md",
  XML: "xml",
  PowerShell: "ps1",
};

export function suggestedExtension(lang: string | null): string {
  return (lang && LANG_TO_EXT[lang]) || "txt";
}

export function isMarkdownFile(filename: string, language?: string | null): boolean {
  return language === "Markdown" || ["md", "markdown", "mdx"].includes(extensionOf(filename));
}

export function isJsonFile(filename: string, language?: string | null): boolean {
  return language === "JSON" || ["json", "jsonc", "geojson"].includes(extensionOf(filename));
}

/**
 * Plain text, decided only by the file's language/extension (never by
 * inspecting its content): GitHub's "Text" language, .txt/.text files and
 * extension-less files GitHub could not classify. These open in Raw view.
 */
export function isPlainTextFile(filename: string, language?: string | null): boolean {
  const ext = extensionOf(filename);
  if (language === "Text") return true;
  if (["txt", "text"].includes(ext)) return true;
  return !language && ext === "" && !languageFromFilename(filename);
}

const BADGES: Record<string, string> = {
  Markdown: "MD",
  Text: "TXT",
  JavaScript: "JS",
  TypeScript: "TS",
  TSX: "TSX",
  JSX: "JSX",
  Python: "PY",
  YAML: "YML",
  Shell: "SH",
  PowerShell: "PS",
  Batchfile: "BAT",
  "C++": "C++",
  "C#": "C#",
  Ruby: "RB",
  Rust: "RS",
  Kotlin: "KT",
  Haskell: "HS",
  Elixir: "EX",
  Clojure: "CLJ",
  Dockerfile: "DKR",
  Makefile: "MK",
  "Objective-C": "OBJC",
  "Vim Script": "VIM",
  "Jupyter Notebook": "NB",
  GraphQL: "GQL",
  Svelte: "SV",
  PLSQL: "SQL",
};

/** Short (≤4 char) label for the language badge shown in rows and tabs. */
export function languageBadge(lang: string | null | undefined): string {
  if (!lang) return "TXT";
  if (BADGES[lang]) return BADGES[lang];
  const letters = lang.replace(/[^A-Za-z0-9+#]/g, "");
  return (letters.length <= 4 ? letters : letters.slice(0, 3)).toUpperCase() || "TXT";
}

/** Prose-like languages (plain text, Markdown): shown with a document icon, no language badge. */
export function isTextLanguage(language: string | null | undefined): boolean {
  return !language || /^(text|plain ?text|txt|markdown)$/i.test(language);
}
