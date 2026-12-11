"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  parseInlineMarkdown,
  parseSafeMarkdown,
  sanitizeSopUrl,
  type SopBlockNode,
  type SopInlineNode,
} from "./safe-markdown-parser";

export {
  parseInlineMarkdown,
  parseSafeMarkdown,
  sanitizeSopUrl,
  type SopBlockNode,
  type SopInlineNode,
};

export type SafeMarkdownSopProps = {
  content: string;
  emptyMessage?: string;
  className?: string;
  testId?: string;
};

function renderInlineNodes(
  nodes: readonly SopInlineNode[],
  blockedLinkTitle: string,
  keyPrefix: string,
): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <span key={key}>{node.text}</span>;
      case "code":
        return (
          <code
            key={key}
            className="rounded border border-border/70 bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground"
          >
            {node.text}
          </code>
        );
      case "strong":
        return (
          <strong key={key} className="font-semibold text-foreground">
            {renderInlineNodes(node.children, blockedLinkTitle, key)}
          </strong>
        );
      case "em":
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, blockedLinkTitle, key)}
          </em>
        );
      case "link":
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-primary underline underline-offset-4 hover:text-primary/80"
          >
            <span>{node.label}</span>
            <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
          </a>
        );
      case "blocked_link":
        return (
          <span
            key={key}
            data-blocked-link="true"
            title={blockedLinkTitle}
            className="text-muted-foreground underline decoration-dotted underline-offset-2"
          >
            {node.label}
          </span>
        );
    }
  });
}

function CopyableCodeBlock({
  code,
  language,
  index,
}: {
  code: string;
  language: string;
  index: number;
}) {
  const t = useTranslations("ops.markdown");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      }
      setCopied(true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      data-testid={`sop-code-block-${index}`}
      className="overflow-hidden rounded-lg border border-border bg-muted/40"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/70 px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground">
          {language
            ? t("codeBlockLabel", { language })
            : t("codeBlockGeneric")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-testid={`sop-code-copy-${index}`}
          onClick={() => void handleCopy()}
        >
          {copied ? (
            <>
              <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>{t("copiedCode")}</span>
            </>
          ) : (
            <>
              <Copy className="size-3" aria-hidden="true" />
              <span>{t("copyCode")}</span>
            </>
          )}
        </Button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Pure React read-only Markdown SOP viewer.
 * Never injects raw HTML strings into the DOM and strictly restricts links to `http://` and `https://`.
 */
export function SafeMarkdownSop({
  content,
  emptyMessage,
  className,
  testId = "safe-markdown-sop",
}: SafeMarkdownSopProps) {
  const t = useTranslations("ops.markdown");
  const blocks = useMemo(() => parseSafeMarkdown(content), [content]);
  const blockedTitle = t("blockedLinkTitle");

  if (blocks.length === 0) {
    return (
      <div
        data-testid="safe-markdown-empty"
        className={cn(
          "rounded-lg border border-dashed border-border bg-muted/25 px-4 py-6 text-center text-sm text-muted-foreground",
          className,
        )}
      >
        {emptyMessage ?? t("empty")}
      </div>
    );
  }

  let codeBlockIdx = 0;

  return (
    <article
      data-testid={testId}
      className={cn(
        "space-y-3 text-sm leading-relaxed text-foreground",
        className,
      )}
    >
      {blocks.map((block, idx) => {
        const key = `block-${idx}`;
        switch (block.type) {
          case "heading": {
            const inner = renderInlineNodes(block.inlines, blockedTitle, key);
            if (block.level === 1) {
              return (
                <h1
                  key={key}
                  className="border-b border-border/70 pb-1.5 text-lg font-semibold tracking-tight text-foreground"
                >
                  {inner}
                </h1>
              );
            }
            if (block.level === 2) {
              return (
                <h2
                  key={key}
                  className="pt-1 text-base font-semibold tracking-tight text-foreground"
                >
                  {inner}
                </h2>
              );
            }
            return (
              <h3
                key={key}
                className="pt-0.5 text-sm font-semibold text-foreground"
              >
                {inner}
              </h3>
            );
          }

          case "paragraph":
            return (
              <p key={key} className="text-sm leading-relaxed text-foreground/90">
                {renderInlineNodes(block.inlines, blockedTitle, key)}
              </p>
            );

          case "unordered_list":
            return (
              <ul
                key={key}
                className="list-disc space-y-1 pl-5 text-sm text-foreground/90"
              >
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`}>
                    {renderInlineNodes(
                      item,
                      blockedTitle,
                      `${key}-li-${itemIdx}`,
                    )}
                  </li>
                ))}
              </ul>
            );

          case "ordered_list":
            return (
              <ol
                key={key}
                start={block.start}
                className="list-decimal space-y-1 pl-5 text-sm text-foreground/90"
              >
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`}>
                    {renderInlineNodes(
                      item,
                      blockedTitle,
                      `${key}-li-${itemIdx}`,
                    )}
                  </li>
                ))}
              </ol>
            );

          case "code_block": {
            const currentCodeIdx = codeBlockIdx;
            codeBlockIdx += 1;
            return (
              <CopyableCodeBlock
                key={key}
                code={block.code}
                language={block.language}
                index={currentCodeIdx}
              />
            );
          }

          case "blockquote":
            return (
              <blockquote
                key={key}
                className="space-y-1 border-l-2 border-primary/50 bg-muted/30 py-1.5 pr-3 pl-3.5 text-sm text-muted-foreground"
              >
                {block.lines.map((lineNodes, lineIdx) => (
                  <p key={`${key}-q-${lineIdx}`}>
                    {renderInlineNodes(
                      lineNodes,
                      blockedTitle,
                      `${key}-q-${lineIdx}`,
                    )}
                  </p>
                ))}
              </blockquote>
            );

          case "hr":
            return <hr key={key} className="my-3 border-border" />;
        }
      })}
    </article>
  );
}
