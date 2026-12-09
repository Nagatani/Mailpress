import { Resvg } from "@cf-wasm/resvg";

const TTF_USER_AGENT =
  "Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8; de-at) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1";

function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function charWidthUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  // Half-width ASCII characters
  if (code >= 0x20 && code <= 0x7e) {
    return 0.56;
  }
  return 1.0;
}

function wrapTitleLines(
  rawText: string,
  maxUnits: number,
  maxLines: number,
): string[] {
  const normalized = rawText.replace(/\s+/g, " ").trim();
  if (!normalized) return [""];

  const chars = Array.from(normalized);
  const lines: string[] = [];
  let current = "";
  let units = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const w = charWidthUnits(ch);

    if (units + w > maxUnits && current.length > 0) {
      if (lines.length === maxLines - 1) {
        // Truncate last line cleanly with ellipsis
        let trimmed = current.trimEnd();
        while (trimmed.length > 1 && units + 1 > maxUnits) {
          const last = Array.from(trimmed).pop()!;
          trimmed = trimmed.slice(0, trimmed.length - last.length);
          units -= charWidthUnits(last);
        }
        lines.push(`${trimmed}…`);
        return lines;
      }
      lines.push(current.trimEnd());
      current = ch === " " ? "" : ch;
      units = ch === " " ? 0 : w;
    } else {
      current += ch;
      units += w;
    }
  }

  if (current.trim().length > 0) {
    lines.push(current.trimEnd());
  }

  return lines.length > 0 ? lines : [normalized];
}

async function fetchSubsetNotoSansJpTtf(
  text: string,
): Promise<Uint8Array | null> {
  const uniqueChars = Array.from(new Set(Array.from(text))).join("");
  if (!uniqueChars) return null;

  try {
    const cssUrl = `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700&text=${encodeURIComponent(uniqueChars)}`;
    const cssRes = await fetch(cssUrl, {
      headers: { "User-Agent": TTF_USER_AGENT },
    });
    if (!cssRes.ok) return null;

    const css = await cssRes.text();
    const match = css.match(/src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/);
    if (!match || !match[1]) return null;

    const fontRes = await fetch(match[1]);
    if (!fontRes.ok) return null;

    return new Uint8Array(await fontRes.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Minimalist SVG favicon depicting a Mailpress envelope.
 */
export function renderFaviconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="14" fill="#1c1e21"/>
  <rect x="12" y="18" width="40" height="28" rx="4" fill="none" stroke="#ffffff" stroke-width="4" stroke-linejoin="round"/>
  <path d="M14 21 L32 35 L50 21" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
}

/**
 * Generates a 180x180 PNG Apple Touch Icon from the SVG favicon.
 */
export function renderAppleTouchIconPng(): Uint8Array {
  const resvg = new Resvg(renderFaviconSvg(), {
    fitTo: { mode: "width", value: 180 },
    font: { loadSystemFonts: false },
  });
  return resvg.render().asPng();
}

export interface OgImageOptions {
  title: string;
  subtitle?: string;
}

/**
 * Generates a minimalist 1200x630 PNG OGP card with top & bottom lines
 * and centered Japanese/ASCII typography rendered via @cf-wasm/resvg.
 */
export async function renderOgPng(options: OgImageOptions): Promise<Uint8Array> {
  const title = options.title.trim() || "Mailpress";
  const subtitle = options.subtitle?.trim();

  const lines = wrapTitleLines(title, 18, 3);
  const fontSize = lines.length === 1 && title.length <= 14 ? 64 : 52;
  const lineHeight = Math.round(fontSize * 1.42);
  const totalTextHeight = (lines.length - 1) * lineHeight;
  const centerY = subtitle ? 295 : 315;
  const firstLineY = Math.round(centerY - totalTextHeight / 2);

  const titleSvg = lines
    .map(
      (line, idx) =>
        `  <text x="600" y="${firstLineY + idx * lineHeight}" text-anchor="middle" dominant-baseline="central" font-family="Noto Sans JP" font-size="${fontSize}" font-weight="700" fill="#1c1e21">${escapeXml(line)}</text>`,
    )
    .join("\n");

  const subtitleSvg = subtitle
    ? `\n  <text x="600" y="520" text-anchor="middle" dominant-baseline="central" font-family="Noto Sans JP" font-size="26" font-weight="700" fill="#5c6370">${escapeXml(subtitle)}</text>`
    : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#ffffff"/>
  <rect x="72" y="56" width="1056" height="4" fill="#1c1e21"/>
${titleSvg}${subtitleSvg}
  <rect x="72" y="570" width="1056" height="4" fill="#1c1e21"/>
</svg>`;

  const allText = `${lines.join("")}${subtitle ?? ""}`;
  const fontBuffer = await fetchSubsetNotoSansJpTtf(allText);

  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1200 },
    font: {
      fontBuffers: fontBuffer ? [fontBuffer] : [],
      loadSystemFonts: false,
      defaultFontFamily: "Noto Sans JP",
    },
  });

  return resvg.render().asPng();
}
