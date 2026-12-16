// "Snowman on His First Beach Job" — make.fun image bounty entry.
//
// A brave snowman on his first day selling ice cream at a sunny beach,
// melting cheerfully into his own cart while waving hello and holding up
// a dripping cone. Drawn entirely in code — no image assets, no clock,
// no unseeded randomness, no network — so every run writes the same
// bytes. The joke reads in one glance: the seller IS the ice cream.
//
// Node 22, standard library only. Run it with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Gate (RULES.txt): /output/entry.png, whole PNG, at most 1 MiB,
// 1024 by 1024 pixels.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

// ---------------------------------------------------------------- canvas --

const W = 1024;
const H = 1024;
const img = new Uint8ClampedArray(W * H * 3);

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// Seeded generator (mulberry32). Deterministic by construction; the image
// never changes between runs.
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261216);

// Blend one pixel toward a colour (alpha 0..1).
function px(x: number, y: number, r: number, g: number, b: number, a = 1): void {
  const ix = x | 0;
  const iy = y | 0;
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const i = (iy * W + ix) * 3;
  if (a >= 1) {
    img[i] = r;
    img[i + 1] = g;
    img[i + 2] = b;
  } else {
    img[i] = lerp(img[i], r, a);
    img[i + 1] = lerp(img[i + 1], g, a);
    img[i + 2] = lerp(img[i + 2], b, a);
  }
}

type RGB = [number, number, number];

function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1): void {
  for (let y = Math.max(0, y0 | 0); y < Math.min(H, y1 | 0); y++) {
    for (let x = Math.max(0, x0 | 0); x < Math.min(W, x1 | 0); x++) {
      px(x, y, c[0], c[1], c[2], a);
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / r;
      if (dx * dx + dy * dy <= 1) px(x, y, c[0], c[1], c[2], a);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) px(x, y, c[0], c[1], c[2], a);
    }
  }
}

// Ellipse shaded from a light inner colour to a cooler edge colour, with
// the light coming from the top-left — the soft children's-book shading.
function fillEllipseShaded(
  cx: number, cy: number, rx: number, ry: number,
  inner: RGB, outer: RGB,
): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      // Light bias: top-left is brightest.
      const light = clamp(0.5 - (dx + dy) * 0.28, 0, 1);
      const t = Math.pow(d2, 0.6) * (1 - light * 0.35);
      const tt = clamp(t, 0, 1);
      px(x, y, lerp(inner[0], outer[0], tt), lerp(inner[1], outer[1], tt), lerp(inner[2], outer[2], tt));
    }
  }
}

// Scanline polygon fill.
function fillPolygon(pts: Array<[number, number]>, c: RGB, a = 1): void {
  let minY = H;
  let maxY = 0;
  for (const [, y] of pts) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  for (let y = Math.max(0, Math.ceil(minY)); y <= Math.min(H - 1, Math.floor(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(W - 1, Math.floor(xs[k + 1])); x++) {
        px(x, y, c[0], c[1], c[2], a);
      }
    }
  }
}

// A thick line drawn as a chain of discs.
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / (w * 0.4)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(lerp(x0, x1, t), lerp(y0, y1, t), w / 2, c, a);
  }
}

// A thick arc (angles in degrees, 0 = east, positive = clockwise/down).
function arcStroke(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB, a = 1): void {
  const steps = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 2));
  let px0 = cx + r * Math.cos((a0 * Math.PI) / 180);
  let py0 = cy + r * Math.sin((a0 * Math.PI) / 180);
  for (let i = 1; i <= steps; i++) {
    const ang = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
    const nx = cx + r * Math.cos(ang);
    const ny = cy + r * Math.sin(ang);
    thickLine(px0, py0, nx, ny, w, c, a);
    px0 = nx;
    py0 = ny;
  }
}

// A teardrop (circle + small triangle on top), for melting drips.
function drip(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  fillCircle(cx, cy, r, c, a);
  fillPolygon(
    [[cx - r * 0.62, cy - r * 0.4], [cx + r * 0.62, cy - r * 0.4], [cx, cy - r * 1.9]],
    c, a,
  );
}

// ------------------------------------------------------------ tiny font --
// 5x7 bitmap font, only the glyphs the cart needs.
const GLYPHS: Record<string, string[]> = {
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};

function drawText(text: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of text) {
    const g = GLYPHS[ch] ?? GLYPHS[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (g[row][col] === '#') {
          fillRect(cx + col * scale, y + row * scale, cx + (col + 1) * scale, y + (row + 1) * scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale;
}

// --------------------------------------------------------------- palette --

const SKY_TOP: RGB = [126, 200, 232];
const SKY_HORIZON: RGB = [255, 233, 187];
const SEA_TOP: RGB = [47, 168, 160];
const SEA_BOT: RGB = [127, 212, 200];
const SAND_TOP: RGB = [243, 214, 143];
const SAND_BOT: RGB = [233, 189, 107];
const SNOW_INNER: RGB = [255, 255, 255];
const SNOW_OUTER: RGB = [214, 233, 244];
const SNOW_LINE: RGB = [178, 208, 224];
const COAL: RGB = [28, 39, 51];
const CARROT: RGB = [255, 140, 66];
const WOOD: RGB = [176, 122, 69];
const WOOD_DARK: RGB = [107, 68, 35];
const RED: RGB = [226, 87, 76];
const TEAL: RGB = [47, 168, 160];
const CREAM: RGB = [255, 243, 214];
const PUDDLE: RGB = [207, 238, 247];

// -------------------------------------------------------------- background --

function paintBackground(): void {
  for (let y = 0; y < H; y++) {
    let c: RGB;
    if (y < 400) {
      const t = y / 400;
      c = [lerp(SKY_TOP[0], SKY_HORIZON[0], t), lerp(SKY_TOP[1], SKY_HORIZON[1], t), lerp(SKY_TOP[2], SKY_HORIZON[2], t)];
    } else if (y < 505) {
      const t = (y - 400) / 105;
      c = [lerp(SEA_TOP[0], SEA_BOT[0], t), lerp(SEA_TOP[1], SEA_BOT[1], t), lerp(SEA_TOP[2], SEA_BOT[2], t)];
    } else {
      const t = (y - 505) / (H - 505);
      c = [lerp(SAND_TOP[0], SAND_BOT[0], t), lerp(SAND_TOP[1], SAND_BOT[1], t), lerp(SAND_TOP[2], SAND_BOT[2], t)];
    }
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      img[i] = c[0];
      img[i + 1] = c[1];
      img[i + 2] = c[2];
    }
  }
  // Sand speckles — seeded, so they never move between runs.
  for (let i = 0; i < 1600; i++) {
    const x = 8 + rand() * (W - 16);
    const y = 520 + rand() * (H - 540);
    const d = rand() > 0.5 ? [214, 170, 92] : [250, 226, 160];
    fillRect(x, y, x + 2, y + 2, d as RGB, 0.7);
  }
}

function drawCloud(cx: number, cy: number, s: number): void {
  const white: RGB = [255, 255, 255];
  fillEllipse(cx, cy, 64 * s, 26 * s, white, 0.95);
  fillEllipse(cx - 44 * s, cy + 8 * s, 42 * s, 20 * s, white, 0.95);
  fillEllipse(cx + 46 * s, cy + 8 * s, 44 * s, 20 * s, white, 0.95);
  fillEllipse(cx + 6 * s, cy - 16 * s, 40 * s, 20 * s, white, 0.95);
}

function drawSun(): void {
  const cx = 855;
  const cy = 105;
  const gold: RGB = [255, 217, 77];
  for (let k = 0; k < 12; k++) {
    const ang = (k * 30 * Math.PI) / 180;
    const x0 = cx + Math.cos(ang) * 78;
    const y0 = cy + Math.sin(ang) * 78;
    const x1 = cx + Math.cos(ang) * 108;
    const y1 = cy + Math.sin(ang) * 108;
    thickLine(x0, y0, x1, y1, 9, gold, 0.9);
  }
  fillCircle(cx, cy, 62, gold);
  fillCircle(cx - 14, cy - 14, 40, [255, 230, 130], 0.8);
}

function drawSea(): void {
  // White wave arcs across the sea band, low and flat.
  const white: RGB = [255, 255, 255];
  for (const [cx, cy, r] of [[200, 468, 34], [440, 482, 42], [670, 466, 38], [880, 484, 40]] as const) {
    arcStroke(cx, cy, r, 200, 340, 6, white, 0.6);
  }
  // Tiny sailboat, far off on the water.
  thickLine(830, 428, 830, 470, 5, WOOD_DARK);
  fillPolygon([[830, 432], [830, 468], [872, 468]], [255, 255, 255]);
  fillPolygon([[830, 438], [830, 468], [798, 468]], [255, 217, 77]);
  fillPolygon([[806, 470], [856, 470], [846, 484], [816, 484]], [176, 122, 69]);
}

function drawUmbrella(): void {
  // Tilted beach umbrella, top-left, behind the snowman's head:
  // a proper striped dome with a scalloped hem, on a pole to the sand.
  const cx = 140;
  const cy = 208;
  const rx = 126;
  const ry = 62;
  const pole: RGB = [140, 90, 51];
  thickLine(cx, cy, cx, 482, 9, pole);
  // Dome: coral base as a half-ellipse polygon (top half only),
  // then white bands clipped to the dome curve.
  const domeTop: Array<[number, number]> = [];
  for (let s = 0; s <= 24; s++) {
    const x = cx - rx + ((2 * rx * s) / 24);
    const dx = (x - cx) / rx;
    domeTop.push([x, cy - ry * Math.sqrt(Math.max(0, 1 - dx * dx))]);
  }
  fillPolygon([...domeTop, [cx + rx, cy], [cx - rx, cy]], [255, 127, 107]);
  const bands = 6;
  for (let k = 1; k < bands; k += 2) {
    const x0 = cx - rx + (k * 2 * rx) / bands;
    const x1 = cx - rx + ((k + 1) * 2 * rx) / bands;
    const pts: Array<[number, number]> = [];
    for (let s = 0; s <= 6; s++) {
      const x = x0 + ((x1 - x0) * s) / 6;
      const dx = (x - cx) / rx;
      const y = cy - ry * Math.sqrt(Math.max(0, 1 - dx * dx));
      pts.push([x, y]);
    }
    pts.push([x1, cy], [x0, cy]);
    fillPolygon(pts, [255, 253, 245]);
  }
  // Scalloped hem along the dome's equator.
  for (let k = 0; k < bands; k++) {
    const x = cx - rx + ((k + 0.5) * 2 * rx) / bands;
    fillCircle(x, cy + 2, 11, k % 2 === 0 ? [255, 127, 107] : [255, 253, 245]);
  }
  fillCircle(cx, cy - ry - 2, 12, [255, 217, 77]);
}

// ------------------------------------------------------------------ sand --

function drawStarfish(cx: number, cy: number, r: number): void {
  const pts: Array<[number, number]> = [];
  for (let k = 0; k < 10; k++) {
    const ang = (k * 36 - 90) * (Math.PI / 180);
    const rr = k % 2 === 0 ? r : r * 0.45;
    pts.push([cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr]);
  }
  fillPolygon(pts, [255, 178, 107]);
  fillCircle(cx, cy, r * 0.16, [232, 140, 60]);
}

function drawCrab(cx: number, cy: number): void {
  const red: RGB = [226, 87, 76];
  const dark: RGB = [178, 52, 44];
  // Legs.
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      thickLine(cx + s * 20, cy - 4 + k * 7, cx + s * 38, cy + 2 + k * 8, 5, dark);
    }
  }
  // Claws.
  fillCircle(cx - 40, cy - 12, 12, red);
  fillCircle(cx + 40, cy - 12, 12, red);
  fillCircle(cx - 46, cy - 18, 6, dark);
  fillCircle(cx + 46, cy - 18, 6, dark);
  // Body + eye stalks.
  fillEllipse(cx, cy, 28, 19, red);
  thickLine(cx - 10, cy - 16, cx - 13, cy - 32, 4, dark);
  thickLine(cx + 10, cy - 16, cx + 13, cy - 32, 4, dark);
  fillCircle(cx - 13, cy - 34, 5, COAL);
  fillCircle(cx + 13, cy - 34, 5, COAL);
}

function drawBeachBall(cx: number, cy: number, r: number): void {
  const cols: RGB[] = [[226, 87, 76], [255, 217, 77], [47, 168, 160], [255, 255, 255], [255, 140, 66], [127, 212, 200]];
  for (let k = 0; k < 6; k++) {
    const a0 = (k * 60 * Math.PI) / 180;
    const a1 = ((k + 1) * 60 * Math.PI) / 180;
    const pts: Array<[number, number]> = [[cx, cy]];
    for (let s = 0; s <= 8; s++) {
      const ang = a0 + ((a1 - a0) * s) / 8;
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }
    fillPolygon(pts, cols[k]);
  }
  fillCircle(cx, cy, r * 0.2, [255, 255, 255]);
  fillEllipse(cx - r * 0.4, cy - r * 0.45, r * 0.28, r * 0.16, [255, 255, 255], 0.6);
}

// -------------------------------------------------------------- ice cream --

function drawCone(cx: number, topY: number, w: number, h: number): void {
  // Waffle cone, point down.
  fillPolygon([[cx - w / 2, topY], [cx + w / 2, topY], [cx, topY + h]], [232, 185, 106]);
  thickLine(cx - w * 0.22, topY + 6, cx - w * 0.08, topY + h - 8, 3, [190, 140, 70], 0.8);
  thickLine(cx + w * 0.22, topY + 6, cx + w * 0.08, topY + h - 8, 3, [190, 140, 70], 0.8);
  thickLine(cx - w * 0.32, topY + h * 0.4, cx + w * 0.32, topY + h * 0.4, 3, [190, 140, 70], 0.7);
}

function drawScoop(cx: number, cy: number, r: number, c: RGB): void {
  fillCircle(cx, cy, r, c);
  fillCircle(cx - r * 0.3, cy - r * 0.35, r * 0.45, [255, 255, 255], 0.35);
  // Melting drip sliding off the scoop.
  drip(cx + r * 0.55, cy + r * 0.75, r * 0.2, c);
}

// ------------------------------------------------------------------ cart --

function drawCart(): void {
  // Striped awning, lifted clear of the counter.
  const awnTop: Array<[number, number]> = [[28, 716], [318, 716], [330, 758], [16, 758]];
  fillPolygon(awnTop, [255, 253, 245]);
  for (let k = 0; k < 6; k += 2) {
    const x0 = 28 + k * 48.4;
    const x1 = 28 + (k + 1) * 48.4;
    const yTop = 716;
    const yBot = 758;
    const bx0 = 16 + k * 52.3;
    const bx1 = 16 + (k + 1) * 52.3;
    fillPolygon([[x0, yTop], [x1, yTop], [bx1, yBot], [bx0, yBot]], RED);
  }
  for (let k = 0; k < 6; k++) {
    const x = 16 + ((k + 0.5) * 314) / 6;
    fillCircle(x, 760, 10, k % 2 === 0 ? RED : [255, 253, 245]);
  }
  // Awning poles.
  thickLine(52, 758, 52, 800, 6, WOOD_DARK);
  thickLine(296, 758, 296, 800, 6, WOOD_DARK);
  // Cones standing on the counter, in front of the awning hem.
  drawCone(96, 768, 26, 32);
  drawScoop(96, 760, 15, [255, 179, 200]);
  drawCone(150, 768, 26, 32);
  drawScoop(150, 760, 15, [168, 230, 201]);
  drawCone(204, 768, 26, 32);
  drawScoop(204, 760, 15, [255, 217, 130]);
  // Wooden body.
  fillRect(45, 800, 300, 910, WOOD);
  fillRect(45, 800, 300, 810, [140, 94, 52]);
  thickLine(45, 845, 300, 845, 4, [140, 94, 52], 0.8);
  thickLine(45, 880, 300, 880, 4, [140, 94, 52], 0.8);
  // Front panel with the shop name.
  fillRect(62, 818, 283, 872, CREAM);
  const label = 'ICE CREAM';
  drawText(label, 172 - textWidth(label, 2) / 2, 830, 2, [107, 68, 35]);
  // Wheels + axle.
  thickLine(88, 908, 262, 908, 8, WOOD_DARK);
  fillCircle(88, 924, 25, WOOD_DARK);
  fillCircle(88, 924, 12, [232, 185, 106]);
  fillCircle(262, 924, 25, WOOD_DARK);
  fillCircle(262, 924, 12, [232, 185, 106]);
  // Hanging "DAY 1" sign between the wheels.
  thickLine(148, 910, 148, 942, 4, WOOD_DARK);
  thickLine(222, 910, 222, 942, 4, WOOD_DARK);
  fillRect(128, 942, 242, 988, [138, 90, 51]);
  fillRect(134, 948, 236, 982, CREAM);
  const sign = 'DAY 1';
  drawText(sign, 185 - textWidth(sign, 3) / 2, 955, 3, [107, 68, 35]);
}

// --------------------------------------------------------------- snowman --

function drawSnowman(): void {
  // Ground shadow + melt puddle (drawn first, everything sits in it).
  fillEllipse(512, 988, 332, 26, [180, 120, 60], 0.35);
  fillEllipse(512, 992, 352, 42, PUDDLE);
  fillEllipse(400, 984, 120, 12, [255, 255, 255], 0.55);
  fillEllipse(640, 1000, 90, 9, [255, 255, 255], 0.45);

  // Torso: one big sagging snowball, melting at the base.
  fillEllipse(512, 800, 311, 201, SNOW_LINE);
  fillEllipseShaded(512, 800, 305, 195, SNOW_INNER, SNOW_OUTER);
  // Sagging melt lobes where the base meets the puddle.
  fillEllipse(330, 930, 92, 52, SNOW_OUTER);
  fillEllipse(700, 940, 84, 46, SNOW_OUTER);
  fillEllipse(512, 958, 130, 40, SNOW_OUTER);

  // Striped vendor apron over the torso.
  fillPolygon([[384, 668], [640, 668], [688, 952], [336, 952]], TEAL);
  for (const sx of [430, 486, 542, 598]) {
    fillPolygon([[sx, 668], [sx + 22, 668], [sx + 30, 952], [sx + 8, 952]], [255, 255, 255], 0.9);
  }
  // Apron pocket with a wooden spoon.
  fillRect(468, 812, 556, 884, [31, 138, 130]);
  thickLine(520, 812, 528, 776, 7, WOOD);
  fillEllipse(530, 770, 12, 9, WOOD);

  // Head: big, face-forward, filling half the frame.
  fillCircle(512, 390, 256, SNOW_LINE);
  fillEllipseShaded(512, 390, 250, 250, SNOW_INNER, SNOW_OUTER);
  fillEllipse(430, 300, 78, 46, [255, 255, 255], 0.5);

  // Paper vendor hat, tilted, one corner flopping from the heat.
  fillPolygon([[338, 214], [648, 148], [694, 200], [384, 268]], [255, 253, 245]);
  fillPolygon([[384, 268], [694, 200], [700, 224], [390, 292]], [216, 207, 192]);
  fillPolygon([[360, 240], [668, 176], [672, 188], [364, 252]], RED, 0.9);
  fillCircle(690, 196, 14, [255, 217, 77]);

  // Face — eyes to camera, brave raised brows, wide smile.
  fillCircle(428, 360, 27, COAL);
  fillCircle(596, 360, 27, COAL);
  fillCircle(419, 350, 9, [255, 255, 255]);
  fillCircle(587, 350, 9, [255, 255, 255]);
  arcStroke(428, 330, 44, 200, 340, 10, [90, 107, 122]);
  arcStroke(596, 330, 44, 200, 340, 10, [90, 107, 122]);
  // Rosy cheeks.
  fillCircle(372, 470, 34, [255, 179, 160], 0.55);
  fillCircle(652, 470, 34, [255, 179, 160], 0.55);
  // The brave smile.
  arcStroke(512, 428, 112, 25, 155, 15, [43, 58, 74]);
  fillCircle(408, 478, 9, [43, 58, 74]);
  fillCircle(616, 478, 9, [43, 58, 74]);

  // Carrot nose, drooping down to the right with a drip at its tip.
  fillPolygon([[496, 412], [530, 414], [588, 482], [560, 496], [538, 458]], CARROT);
  thickLine(500, 420, 560, 480, 4, [214, 96, 32], 0.7);
  drip(592, 508, 10, [168, 217, 234]);

  // A bead of sweat on the forehead — he is melting, but cheerful.
  drip(628, 216, 12, [191, 227, 242]);

  // Stick arms. Left arm waves hello (hand clear of the umbrella pole);
  // right arm holds the cone.
  const stick: RGB = [138, 90, 51];
  thickLine(250, 724, 208, 592, 16, stick);
  thickLine(208, 592, 218, 472, 16, stick);
  thickLine(218, 472, 188, 442, 9, stick);
  thickLine(218, 472, 220, 426, 9, stick);
  thickLine(218, 472, 250, 440, 9, stick);
  thickLine(786, 724, 836, 806, 16, stick);
  thickLine(836, 806, 812, 862, 14, stick);
  // The cone he is selling, scoops sliding off in the sun.
  drawCone(812, 800, 56, 74);
  drawScoop(812, 786, 36, [255, 179, 200]);
  drawScoop(812, 748, 29, [168, 230, 201]);
  fillCircle(812, 712, 11, RED);
  drip(852, 828, 9, [255, 179, 200]);
  drip(776, 842, 7, [168, 230, 201]);

  // Melting drips off the torso into the puddle.
  drip(724, 902, 9, [168, 217, 234]);
  drip(742, 946, 7, [168, 217, 234]);
  drip(306, 918, 8, [168, 217, 234]);
}

// ------------------------------------------------------------------- png --

// CRC-32 (IEEE) over a buffer, table built once.
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(): Buffer {
  // One scanline per row: filter byte 0 + RGB triplets.
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    for (let x = 0; x < W; x++) {
      const src = (y * W + x) * 3;
      const dst = y * (1 + W * 3) + 1 + x * 3;
      raw[dst] = img[src];
      raw[dst + 1] = img[src + 1];
      raw[dst + 2] = img[src + 2];
    }
  }
  const idat = deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------ main --

function main(): void {
  paintBackground();
  drawSun();
  drawCloud(170, 110, 1.0);
  drawCloud(700, 72, 0.8);
  drawCloud(330, 214, 0.7);
  drawSea();
  drawUmbrella();
  // Sand life, behind the snowman.
  drawStarfish(928, 622, 34);
  fillEllipse(352, 968, 16, 9, [255, 243, 214], 0.9);
  fillEllipse(706, 986, 14, 8, [255, 179, 200], 0.9);
  for (const [fx, fy] of [[330, 992], [362, 972], [398, 996], [420, 972]] as const) {
    fillEllipse(fx, fy, 9, 6, [214, 170, 92], 0.6);
  }
  drawSnowman();
  drawCart();
  drawBeachBall(885, 905, 56);
  drawCrab(92, 978);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, 'entry.png');
  const png = encodePng();
  writeFileSync(outPath, png);

  // Gate self-check: read it back and verify the sealed scorer's gate.
  const back = readFileSync(outPath);
  const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!back.subarray(0, 8).equals(magic)) throw new Error('gate: not a PNG');
  const w = back.readUInt32BE(16);
  const h = back.readUInt32BE(20);
  if (w !== 1024 || h !== 1024) throw new Error(`gate: ${w}x${h}, need 1024x1024`);
  if (back.length > 1048576) throw new Error(`gate: ${back.length} bytes > 1 MiB`);
  const sha = createHash('sha256').update(back).digest('hex');
  console.log(`entry.png ${w}x${h} ${back.length} bytes sha256=${sha}`);
  console.log(`wrote ${outPath}`);
}

main();
