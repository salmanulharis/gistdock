import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "@/lib/ipc";
import { reportError } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { CodePreview } from "./common";

const SAFE_PROTOCOLS = /^(https?:|mailto:|#)/i;

const components: Components = {
  a: ({ href, children }) => (
    <a
      href={href}
      title={href}
      onClick={(e) => {
        e.preventDefault();
        if (href && /^https?:/i.test(href)) api.openExternal(href).catch(reportError);
      }}
      onAuxClick={(e) => e.preventDefault()}
    >
      {children}
    </a>
  ),
  img: ({ src, alt }) =>
    typeof src === "string" && /^https:\/\//i.test(src) ? (
      <img src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" />
    ) : (
      <span className="text-muted-foreground">[image: {alt}]</span>
    ),
  code: ({ className, children }) => {
    const m = /language-([\w+#-]+)/.exec(className ?? "");
    const text = String(children ?? "");
    if (m && text.includes("\n")) {
      return <CodePreview code={text.replace(/\n$/, "")} filename={`x.${m[1]}`} language={m[1]} className="!overflow-x-auto !text-[12px]" />;
    }
    return <code className={className}>{children}</code>;
  },
};

/**
 * Safe Markdown renderer: raw HTML is dropped (`skipHtml`), URLs are limited to
 * http(s)/mailto, links open in the default browser, and nothing executes.
 */
export const Markdown = React.memo(function Markdown({ source, className }: { source: string; className?: string }) {
  return (
    <div className={cn("markdown-body selectable", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={components}
        urlTransform={(url) => (SAFE_PROTOCOLS.test(url) ? url : "")}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
});
