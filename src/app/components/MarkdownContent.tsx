"use client";

import React, { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  AlertCircle,
  Check,
  Copy,
  Info,
  Lightbulb,
  OctagonAlert,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface MarkdownContentProps {
  content: string;
  className?: string;
}

const ALERT_RE =
  /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n)?/i;

interface MdastNode {
  type?: string;
  value?: string;
  children?: MdastNode[];
  data?: { hProperties?: Record<string, unknown> };
}

/**
 * Parse GitHub-flavored blockquote alerts (`> [!NOTE]` 等) on the mdast tree
 * before react-markdown renders it, so the blockquote component can render
 * a semantic callout card.
 */
function remarkGithubAlerts() {
  return (tree: MdastNode) => {
    const visit = (node: MdastNode) => {
      if (
        node.type === "blockquote" &&
        Array.isArray(node.children) &&
        node.children.length > 0
      ) {
        const first = node.children[0];
        if (
          first?.type === "paragraph" &&
          Array.isArray(first.children) &&
          first.children.length > 0
        ) {
          const firstChild = first.children[0];
          if (
            firstChild?.type === "text" &&
            typeof firstChild.value === "string"
          ) {
            const match = ALERT_RE.exec(firstChild.value);
            if (match) {
              const alertType = match[1].toLowerCase();
              firstChild.value = firstChild.value.slice(match[0].length);
              if (!firstChild.value) {
                first.children.shift();
              }
              if (first.children.length === 0) {
                node.children.shift();
              }
              node.data = node.data ?? {};
              node.data.hProperties = {
                ...(node.data.hProperties ?? {}),
                "data-alert": alertType,
              };
            }
          }
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

const REMARK_PLUGINS = [remarkGfm, remarkGithubAlerts];

const ALERT_CONFIG: Record<
  string,
  {
    label: string;
    Icon: typeof Info;
  }
> = {
  note: { label: "说明", Icon: Info },
  tip: { label: "建议", Icon: Lightbulb },
  important: { label: "重要", Icon: AlertCircle },
  warning: { label: "注意", Icon: TriangleAlert },
  caution: { label: "警告", Icon: OctagonAlert },
};

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }
  if (React.isValidElement(node)) {
    return extractText(
      (node.props as { children?: React.ReactNode }).children
    );
  }
  return "";
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      toast.error("复制失败，请手动选择代码内容复制");
    }
  };

  const highlighterLanguage =
    language === "text" ? "plaintext" : language;

  return (
    <div className="my-4 max-w-full overflow-hidden rounded-lg border border-border bg-[#282c34] last:mb-0">
      <div className="flex items-center justify-between border-b border-white/10 bg-black/20 px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wide text-slate-300">
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          aria-label="复制代码"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
      </div>
      <SyntaxHighlighter
        style={oneDark}
        language={highlighterLanguage}
        PreTag="div"
        className="max-w-full text-sm"
        wrapLines={true}
        wrapLongLines={true}
        lineProps={{
          style: {
            wordBreak: "break-all",
            whiteSpace: "pre-wrap",
            overflowWrap: "break-word",
          },
        }}
        customStyle={{
          margin: 0,
          maxWidth: "100%",
          overflowX: "auto",
          background: "transparent",
          padding: "0.85rem 1rem",
          fontSize: "0.875rem",
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

export const MarkdownContent = React.memo<MarkdownContentProps>(
  ({ content, className = "" }) => {
    return (
      <div
        className={cn(
          "prose min-w-0 max-w-full overflow-hidden break-words text-sm leading-relaxed text-inherit",
          "[&_h1:first-child]:mt-0 [&_h1]:mb-2.5 [&_h1]:mt-5 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:leading-snug",
          "[&_h2:first-child]:mt-0 [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:leading-snug",
          "[&_h3:first-child]:mt-0 [&_h3]:mb-2 [&_h3]:mt-4 [&_h3]:text-base [&_h3]:font-semibold",
          "[&_h4:first-child]:mt-0 [&_h4]:mb-2 [&_h4]:mt-4 [&_h4]:text-sm [&_h4]:font-semibold",
          "[&_h5:first-child]:mt-0 [&_h5]:mb-2 [&_h5]:mt-4 [&_h5]:text-sm [&_h5]:font-semibold",
          "[&_h6:first-child]:mt-0 [&_h6]:mb-2 [&_h6]:mt-4 [&_h6]:text-sm [&_h6]:font-semibold",
          "[&_p:last-child]:mb-0 [&_p]:mb-3 [&_strong]:font-semibold",
          className
        )}
      >
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          components={{
            code({
              className: codeClassName,
              children,
            }: {
              className?: string;
              children?: React.ReactNode;
            }) {
              const match = /language-(\w+)/.exec(codeClassName || "");
              if (match) {
                return (
                  <CodeBlock
                    language={match[1]}
                    code={String(children).replace(/\n$/, "")}
                  />
                );
              }
              return (
                <code
                  className={cn(
                    "rounded bg-muted px-1 py-0.5 font-mono text-[0.9em] text-foreground",
                    codeClassName
                  )}
                >
                  {children}
                </code>
              );
            },
            pre({ children }: { children?: React.ReactNode }) {
              if (React.isValidElement(children) && children.type === CodeBlock) {
                return children;
              }
              return (
                <CodeBlock
                  language="text"
                  code={extractText(children).replace(/\n$/, "")}
                />
              );
            },
            a({
              href,
              children,
            }: {
              href?: string;
              children?: React.ReactNode;
            }) {
              return (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary no-underline hover:underline"
                >
                  {children}
                </a>
              );
            },
            blockquote({
              children,
              node,
            }: {
              children?: React.ReactNode;
              node?: { properties?: Record<string, unknown> };
            }) {
              const rawAlert =
                node?.properties?.["data-alert"] ??
                node?.properties?.["dataAlert"];
              const alertType =
                typeof rawAlert === "string" ? rawAlert.toLowerCase() : "";
              const alertMeta = ALERT_CONFIG[alertType];
              if (alertMeta) {
                const { Icon, label } = alertMeta;
                return (
                  <div
                    className="markdown-alert"
                    data-alert={alertType}
                  >
                    <div className="markdown-alert-title">
                      <Icon size={15} />
                      <span>{label}</span>
                    </div>
                    <div className="markdown-alert-body">{children}</div>
                  </div>
                );
              }
              return (
                <blockquote className="my-4 border-l-[3px] border-border bg-muted/30 py-2 pl-4 pr-3 text-muted-foreground">
                  {children}
                </blockquote>
              );
            },
            ul({ children }: { children?: React.ReactNode }) {
              return (
                <ul className="my-3 pl-6 [&>li:last-child]:mb-0 [&>li]:mb-1">
                  {children}
                </ul>
              );
            },
            ol({ children }: { children?: React.ReactNode }) {
              return (
                <ol className="my-3 pl-6 [&>li:last-child]:mb-0 [&>li]:mb-1">
                  {children}
                </ol>
              );
            },
            table({ children }: { children?: React.ReactNode }) {
              return (
                <div className="my-4 max-w-full overflow-x-auto rounded-lg border border-border">
                  <table className="w-full border-collapse text-left text-xs sm:text-sm [&_tbody_tr:hover]:bg-muted/30 [&_td]:border-t [&_td]:border-border [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:bg-muted/70 [&_th]:px-3 [&_th]:py-2 [&_th]:font-semibold [&_th]:text-foreground [&_tr]:border-border">
                    {children}
                  </table>
                </div>
              );
            },
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
    );
  }
);

MarkdownContent.displayName = "MarkdownContent";