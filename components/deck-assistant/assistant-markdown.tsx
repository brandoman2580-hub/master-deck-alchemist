"use client";

import type { ReactNode } from "react";

interface AssistantMarkdownProps {
  content: string;
  className?: string;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i++}`} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`${keyPrefix}-i-${i++}`} className="italic text-white/95">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i++}`}
          className="rounded bg-white/10 px-1 py-0.5 text-[0.85em]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(token);
    }
    last = match.index + token.length;
  }
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

function isHeadingLine(line: string): string | null {
  const trimmed = line.trim();
  const hashes = trimmed.match(/^(#{1,4})\s+(.+)$/);
  if (hashes) return hashes[2]!.trim();
  const boldOnly = trimmed.match(/^\*\*([^*]+)\*\*:?\s*$/);
  if (boldOnly) return boldOnly[1]!.trim();
  return null;
}

function isUnorderedItem(line: string): string | null {
  const m = line.trim().match(/^[-*•]\s+(.+)$/);
  return m ? m[1]! : null;
}

function isOrderedItem(line: string): { n: string; text: string } | null {
  const m = line.trim().match(/^(\d{1,2})[.)]\s+(.+)$/);
  return m ? { n: m[1]!, text: m[2]! } : null;
}

/**
 * Lightweight markdown renderer for Strategist bubbles.
 * Keeps the v1 glass look (Open Sans body) with readable spacing for
 * headings, lists, and paragraphs — no v2 chrome, no ESM markdown stack.
 */
export function AssistantMarkdown({
  content,
  className = "",
}: AssistantMarkdownProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed || /^[-*•]$/.test(trimmed) || /^\d{1,2}\.$/.test(trimmed)) {
      // Skip blanks and lone list markers left by bad upstream formatting
      i += 1;
      continue;
    }

    const heading = isHeadingLine(line);
    if (heading) {
      blocks.push(
        <h3
          key={`h-${blockKey++}`}
          className="font-open-sans font-semibold text-white text-[0.95rem] mt-3 mb-1.5 first:mt-0"
        >
          {renderInline(heading, `h${blockKey}`)}
        </h3>,
      );
      i += 1;
      continue;
    }

    if (isUnorderedItem(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const item = isUnorderedItem(lines[i] ?? "");
        if (!item) break;
        items.push(item);
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${blockKey++}`}
          className="list-disc pl-5 mb-2.5 space-y-1.5 last:mb-0"
        >
          {items.map((item, idx) => (
            <li key={`uli-${idx}`} className="leading-relaxed pl-0.5">
              {renderInline(item, `uli-${blockKey}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (isOrderedItem(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const item = isOrderedItem(lines[i] ?? "");
        if (!item) break;
        items.push(item.text);
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${blockKey++}`}
          className="list-decimal pl-5 mb-2.5 space-y-1.5 last:mb-0"
        >
          {items.map((item, idx) => (
            <li key={`oli-${idx}`} className="leading-relaxed pl-0.5">
              {renderInline(item, `oli-${blockKey}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      if (!cur.trim()) break;
      if (isHeadingLine(cur) || isUnorderedItem(cur) || isOrderedItem(cur)) break;
      paraLines.push(cur.trim());
      i += 1;
    }
    blocks.push(
      <p key={`p-${blockKey++}`} className="mb-2.5 last:mb-0 leading-relaxed">
        {renderInline(paraLines.join(" "), `p${blockKey}`)}
      </p>,
    );
  }

  return (
    <div
      className={`font-open-sans text-white text-sm leading-relaxed [text-wrap:pretty] max-w-[65ch] break-words ${className}`}
      data-testid="assistant-markdown"
    >
      {blocks}
    </div>
  );
}
