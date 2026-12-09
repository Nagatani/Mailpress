/**
 * Zero-dependency image generator for Mailpress:
 * - SVG favicon (`/favicon.svg`)
 * - Real 180x180 PNG Apple Touch Icon (`/apple-touch-icon.png`)
 * - Real 1200x630 PNG OGP card (`/og.png` and `/og/:slug.png`)
 *
 * Uses the Web standard `CompressionStream("deflate")` (zlib) to encode
 * spec-compliant RGB PNGs without any external packages.
 */

type Rgb = readonly [number, number, number];

const ACCENT_PALETTE: readonly Rgb[] = [
  [15, 98, 254],   // Cobalt Blue (default)
  [13, 148, 136],  // Teal
  [79, 70, 229],   // Indigo
  [217, 119, 6],   // Amber
  [225, 29, 72],   // Rose
  [22, 163, 74],   // Emerald
  [124, 58, 237],  // Violet
  [2, 132, 199],   // Sky
];

// Precomputed CRC32 table for PNG chunk checksums
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

async function deflateZlib(input: Uint8Array): Promise<Uint8Array> {
  const compressedStream = new Response(input).body!.pipeThrough(
    new CompressionStream("deflate"),
  );
  const buffer = await new Response(compressedStream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function encodeRgbPng(
  width: number,
  height: number,
  pixels: Uint8Array,
): Promise<Uint8Array> {
  const rowBytes = width * 3;
  const raw = new Uint8Array(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const rawOffset = y * (1 + rowBytes);
    raw[rawOffset] = 0; // Filter type 0 (None)
    raw.set(
      pixels.subarray(y * rowBytes, (y + 1) * rowBytes),
      rawOffset + 1,
    );
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // Bit depth: 8
  ihdr[9] = 2; // Color type: RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = await deflateZlib(raw);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makeChunk("IHDR", ihdr);
  const idatChunk = makeChunk("IDAT", compressed);
  const iendChunk = makeChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let offset = 0;
  out.set(signature, offset);
  offset += signature.length;
  out.set(ihdrChunk, offset);
  offset += ihdrChunk.length;
  out.set(idatChunk, offset);
  offset += idatChunk.length;
  out.set(iendChunk, offset);
  return out;
}

class RgbCanvas {
  readonly pixels: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    bg: Rgb,
  ) {
    this.pixels = new Uint8Array(width * height * 3);
    for (let i = 0; i < this.pixels.length; i += 3) {
      this.pixels[i] = bg[0];
      this.pixels[i + 1] = bg[1];
      this.pixels[i + 2] = bg[2];
    }
  }

  blendPixel(x: number, y: number, color: Rgb, alpha: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height || alpha <= 0) {
      return;
    }
    const idx = (y * this.width + x) * 3;
    const a = alpha >= 1 ? 1 : alpha;
    const inv = 1 - a;
    this.pixels[idx] = Math.round(color[0] * a + this.pixels[idx]! * inv);
    this.pixels[idx + 1] = Math.round(color[1] * a + this.pixels[idx + 1]! * inv);
    this.pixels[idx + 2] = Math.round(color[2] * a + this.pixels[idx + 2]! * inv);
  }

  fillRect(x: number, y: number, w: number, h: number, color: Rgb): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.width + px) * 3;
        this.pixels[idx] = color[0];
        this.pixels[idx + 1] = color[1];
        this.pixels[idx + 2] = color[2];
      }
    }
  }

  fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: Rgb,
  ): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width - 1, Math.ceil(x + w));
    const y1 = Math.min(this.height - 1, Math.ceil(y + h));
    const rad = Math.min(r, w / 2, h / 2);
    const left = x + rad;
    const right = x + w - rad;
    const top = y + rad;
    const bottom = y + h - rad;

    for (let py = y0; py <= y1; py++) {
      const inVertBand = py >= top && py <= bottom;
      const cy = py < top ? top : bottom;
      const rowOffset = py * this.width;
      for (let px = x0; px <= x1; px++) {
        if (inVertBand || (px >= left && px <= right)) {
          const idx = (rowOffset + px) * 3;
          this.pixels[idx] = color[0];
          this.pixels[idx + 1] = color[1];
          this.pixels[idx + 2] = color[2];
          continue;
        }
        const cx = px < left ? left : right;
        const dist = Math.hypot(px - cx, py - cy);
        if (dist <= rad - 0.5) {
          const idx = (rowOffset + px) * 3;
          this.pixels[idx] = color[0];
          this.pixels[idx + 1] = color[1];
          this.pixels[idx + 2] = color[2];
        } else if (dist < rad + 0.5) {
          this.blendPixel(px, py, color, rad + 0.5 - dist);
        }
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, color: Rgb): void {
    const x0 = Math.max(0, Math.floor(cx - r - 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + r + 1));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + r + 1));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dist = Math.hypot(px - cx, py - cy);
        if (dist <= r - 0.5) {
          this.blendPixel(px, py, color, 1);
        } else if (dist < r + 0.5) {
          this.blendPixel(px, py, color, r + 0.5 - dist);
        }
      }
    }
  }

  drawSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thickness: number,
    color: Rgb,
  ): void {
    const half = thickness / 2;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(x0, x1) + half + 1));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(y0, y1) + half + 1));

    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const t =
          lenSq === 0
            ? 0
            : Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq));
        const projX = x0 + t * dx;
        const projY = y0 + t * dy;
        const dist = Math.hypot(px - projX, py - projY);
        if (dist <= half - 0.5) {
          this.blendPixel(px, py, color, 1);
        } else if (dist < half + 0.5) {
          this.blendPixel(px, py, color, half + 0.5 - dist);
        }
      }
    }
  }
}

function pickAccentColor(seed?: string): Rgb {
  if (!seed) return ACCENT_PALETTE[0]!;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ACCENT_PALETTE[hash % ACCENT_PALETTE.length]!;
}

/**
 * Generates a crisp SVG favicon depicting a minimalist Mailpress envelope.
 */
export function renderFaviconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="14" fill="#0f62fe"/>
  <rect x="12" y="18" width="40" height="28" rx="4" fill="none" stroke="#ffffff" stroke-width="4" stroke-linejoin="round"/>
  <path d="M14 21 L32 35 L50 21" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
}

/**
 * Generates a 180x180 PNG Apple Touch Icon.
 */
export async function renderAppleTouchIconPng(): Promise<Uint8Array> {
  const size = 180;
  const accent: Rgb = [15, 98, 254];
  const white: Rgb = [255, 255, 255];
  const canvas = new RgbCanvas(size, size, accent);

  // Envelope outer frame
  const ex = 34;
  const ey = 50;
  const ew = 112;
  const eh = 80;
  const stroke = 10;

  canvas.fillRoundedRect(ex, ey, ew, eh, 12, white);
  canvas.fillRoundedRect(
    ex + stroke,
    ey + stroke,
    ew - stroke * 2,
    eh - stroke * 2,
    5,
    accent,
  );

  // Envelope V-flap
  canvas.drawSegment(ex + 6, ey + 8, size / 2, ey + 44, stroke, white);
  canvas.drawSegment(ex + ew - 6, ey + 8, size / 2, ey + 44, stroke, white);

  return encodeRgbPng(size, size, canvas.pixels);
}

/**
 * Generates a 1200x630 PNG OGP card.
 * When `seed` (e.g. post slug) is provided, the accent color is deterministically
 * chosen per post so each article has a distinct, cohesive card.
 */
export async function renderOgPng(seed?: string): Promise<Uint8Array> {
  const width = 1200;
  const height = 630;
  const accent = pickAccentColor(seed);
  const bg: Rgb = [244, 246, 250];
  const cardBg: Rgb = [255, 255, 255];
  const border: Rgb = [226, 232, 240];
  const ink: Rgb = [28, 30, 33];
  const subtle: Rgb = [203, 213, 225];

  const canvas = new RgbCanvas(width, height, bg);

  // Subtle decorative dot grid on outer margin
  for (let y = 24; y < height; y += 36) {
    for (let x = 24; x < width; x += 36) {
      if (x < 68 || x > width - 68 || y < 52 || y > height - 52) {
        canvas.fillCircle(x, y, 2, subtle);
      }
    }
  }

  // Main editorial card with border
  const cx = 72;
  const cy = 56;
  const cw = width - cx * 2;
  const ch = height - cy * 2;
  canvas.fillRoundedRect(cx - 2, cy - 2, cw + 4, ch + 4, 26, border);
  canvas.fillRoundedRect(cx, cy, cw, ch, 24, cardBg);

  // Top accent bar inside the card
  canvas.fillRect(cx + 36, cy + 36, cw - 72, 10, accent);

  // Centered Mailpress envelope emblem
  const ew = 260;
  const eh = 180;
  const ex = Math.round((width - ew) / 2);
  const ey = Math.round((height - eh) / 2) - 18;
  const stroke = 14;

  canvas.fillRoundedRect(ex, ey, ew, eh, 22, ink);
  canvas.fillRoundedRect(
    ex + stroke,
    ey + stroke,
    ew - stroke * 2,
    eh - stroke * 2,
    10,
    cardBg,
  );
  canvas.drawSegment(ex + 12, ey + 14, width / 2, ey + 96, stroke, ink);
  canvas.drawSegment(ex + ew - 12, ey + 14, width / 2, ey + 96, stroke, ink);

  // Accent seal dot at the envelope flap tip
  canvas.fillCircle(width / 2, ey + 96, 18, accent);

  // Minimalist typographic-style horizontal bars below the emblem
  canvas.fillRoundedRect(width / 2 - 140, ey + eh + 48, 280, 14, 7, ink);
  canvas.fillRoundedRect(width / 2 - 90, ey + eh + 78, 180, 10, 5, subtle);

  return encodeRgbPng(width, height, canvas.pixels);
}
