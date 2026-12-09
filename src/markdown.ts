/**
 * Zero-dependency, XSS-safe Markdown-to-HTML converter.
 * Supports headings, paragraphs, unordered/ordered lists, fenced & inline code,
 * links (with strict URL protocol validation), emphasis, blockquotes, and horizontal rules.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Validates that a link URL uses a safe scheme (http, https, mailto) or a safe relative path.
 * Blocks `javascript:`, `data:`, `vbscript:`, protocol-relative `//`, and control characters.
 */
export function isSafeUrl(rawUrl: string): boolean {
  const cleaned = rawUrl.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!cleaned) return false;

  // Allow relative paths (e.g. /posts/abc) and fragment links (#section), but not //evil.com
  if (cleaned.startsWith("/") && !cleaned.startsWith("//")) {
    return true;
  }
  if (cleaned.startsWith("#")) {
    return true;
  }

  const lower = cleaned.toLowerCase();
  return (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("mailto:")
  );
}

const LANGUAGE_PATTERN = /^[a-zA-Z0-9_+-]{1,32}$/;

function applyEmphasis(escapedText: string): string {
  let out = escapedText;
  // Bold + Italic: ***text***
  out = out.replace(/\*\*\*([^*\n]+?)\*\*\*/g, "<strong><em>$1</em></strong>");
  // Bold: **text** or __text__
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(?<![a-zA-Z0-9])__([^_\n]+?)__(?![a-zA-Z0-9])/g, "<strong>$1</strong>");
  // Italic: *text* or _text_
  out = out.replace(/\*([^*\n]+?)\*/g, "<em>$1</em>");
  out = out.replace(/(?<![a-zA-Z0-9])_([^_\n]+?)_(?![a-zA-Z0-9])/g, "<em>$1</em>");
  // Strikethrough: ~~text~~
  out = out.replace(/~~([^~\n]+?)~~/g, "<del>$1</del>");
  return out;
}

function parseInline(raw: string): string {
  const tokens: string[] = [];
  const createPlaceholder = (html: string): string => {
    const idx = tokens.push(html) - 1;
    return `\u0000T${idx}\u0000`;
  };

  // 1. Extract inline code spans first so inner syntax is never parsed as Markdown or HTML
  let work = raw.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    return createPlaceholder(`<code>${escapeHtml(code)}</code>`);
  });

  // 2. Extract Markdown links [label](url) with strict URL sanitization
  work = work.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g,
    (_match, label: string, url: string, title?: string) => {
      const safeLabel = applyEmphasis(escapeHtml(label));
      const trimmedUrl = url.trim();
      if (!isSafeUrl(trimmedUrl)) {
        return createPlaceholder(safeLabel);
      }
      const isExternal = /^https?:\/\//i.test(trimmedUrl);
      const relAttr = isExternal ? ' rel="noopener noreferrer"' : "";
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
      return createPlaceholder(
        `<a href="${escapeHtml(trimmedUrl)}"${titleAttr}${relAttr}>${safeLabel}</a>`,
      );
    },
  );

  // 3. Escape all remaining raw HTML
  work = escapeHtml(work);

  // 4. Apply emphasis formatting on escaped text
  work = applyEmphasis(work);

  // 5. Restore placeholders (2 passes so inline code inside link labels is also restored)
  for (let pass = 0; pass < 2; pass++) {
    if (!work.includes("\u0000T")) break;
    work = work.replace(/\u0000T(\d+)\u0000/g, (_match, idxStr: string) => {
      return tokens[Number(idxStr)] ?? "";
    });
  }
  return work;
}

function isBlockStart(line: string): boolean {
  return (
    /^(?:```|~~~)/.test(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^(?:\*{3,}|-{3,}|_{3,})\s*$/.test(line) ||
    /^>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+\.\s+/.test(line)
  );
}

export function markdownToHtml(markdown: string): string {
  // Strip NUL bytes to prevent placeholder spoofing and normalize line endings
  const normalized = markdown
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n");

  const lines = normalized.split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    // Skip blank lines
    if (line.trim() === "") {
      i++;
      continue;
    }

    // 1. Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^(```|~~~)\s*([^\s]*)\s*$/);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1]!;
      const lang = fenceMatch[2] ?? "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const current = lines[i] ?? "";
        if (current.trim() === fenceMarker) {
          i++;
          break;
        }
        codeLines.push(current);
        i++;
      }
      const classAttr = LANGUAGE_PATTERN.test(lang)
        ? ` class="language-${lang}"`
        : "";
      blocks.push(`<pre><code${classAttr}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // 2. Headings (# to ######)
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = parseInline(headingMatch[2]!);
      blocks.push(`<h${level}>${content}</h${level}>`);
      i++;
      continue;
    }

    // 3. Horizontal rule (---, ***, ___)
    if (/^(?:\*{3,}|-{3,}|_{3,})\s*$/.test(line)) {
      blocks.push("<hr />");
      i++;
      continue;
    }

    // 4. Blockquote (> ...)
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? "")) {
        quoteLines.push((lines[i] ?? "").replace(/^>\s?/, ""));
        i++;
      }
      const innerHtml = markdownToHtml(quoteLines.join("\n"));
      blocks.push(`<blockquote>\n${innerHtml}\n</blockquote>`);
      continue;
    }

    // 5. Unordered list (-, *, +)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const itemMatch = (lines[i] ?? "").match(/^\s*[-*+]\s+(.+)$/);
        if (!itemMatch) break;
        items.push(`<li>${parseInline(itemMatch[1]!)}</li>`);
        i++;
      }
      blocks.push(`<ul>\n${items.join("\n")}\n</ul>`);
      continue;
    }

    // 6. Ordered list (1. ...)
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const itemMatch = (lines[i] ?? "").match(/^\s*\d+\.\s+(.+)$/);
        if (!itemMatch) break;
        items.push(`<li>${parseInline(itemMatch[1]!)}</li>`);
        i++;
      }
      blocks.push(`<ol>\n${items.join("\n")}\n</ol>`);
      continue;
    }

    // 7. Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? "";
      if (current.trim() === "") break;
      if (paraLines.length > 0 && isBlockStart(current)) break;
      paraLines.push(current);
      i++;
    }

    const renderedLines = paraLines.map((paraLine, idx) => {
      const hasHardBreak = /(?:\s{2}|\\)$/.test(paraLine);
      const cleanedLine = paraLine.replace(/(?:\s{2}|\\)$/, "");
      const htmlLine = parseInline(cleanedLine);
      if (idx < paraLines.length - 1 && hasHardBreak) {
        return `${htmlLine}<br />`;
      }
      return htmlLine;
    });

    blocks.push(`<p>${renderedLines.join("\n")}</p>`);
  }

  return blocks.join("\n");
}

/**
 * Produces a plain-text excerpt from Markdown content for post lists and RSS descriptions.
 */
export function extractExcerpt(markdown: string, maxLength = 160): string {
  const plain = markdown
    .replace(/\r\n?/g, "\n")
    // Remove fenced code blocks
    .replace(/(?:```|~~~)[\s\S]*?(?:```|~~~|$)/g, " ")
    // Replace links [text](url) with text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Strip inline code backticks
    .replace(/`([^`]+)`/g, "$1")
    // Strip headings, blockquotes, list markers
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, "")
    // Strip emphasis markers
    .replace(/[*_~]+/g, "")
    // Collapse whitespace
    .replace(/\s+/g, " ")
    .trim();

  if (plain.length <= maxLength) {
    return plain;
  }
  return `${plain.slice(0, maxLength).trimEnd()}…`;
}
