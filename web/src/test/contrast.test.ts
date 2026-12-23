// @vitest-environment node
// Every text/background pair the components use must be readable (WCAG AA) in both themes.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../design/tokens.css", import.meta.url)), "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  const block = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)) out[m[1]!] = m[2]!;
  for (const m of block.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\)/g)) out[m[1]!] = out[m[2]!]!;
  return out;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// [text, background, minimum ratio]: 4.5 for text, 3 for large/bold UI like scoreboard numbers.
const PAIRS: [string, string, number][] = [
  ["text", "bg", 4.5], ["text", "surface", 4.5], ["text", "surface-2", 4.5],
  ["text-2", "surface", 4.5], ["text-2", "surface-2", 4.5],
  ["muted", "bg", 4.5], ["muted", "surface", 4.5], ["muted", "surface-2", 4.5],
  ["on-outfield", "outfield", 4.5], ["on-ball", "ball", 4.5],
  ["outfield", "surface", 4.5], ["outfield", "outfield-soft", 4.5], ["ball", "ball-soft", 4.5], ["ball", "surface", 4.5],
  ["willow", "willow-soft", 4.5], ["success", "success-soft", 4.5], ["warn", "warn-soft", 4.5],
  ["board-text", "board", 4.5], ["board-lit", "board", 4.5],
  ["on-stripe", "stripe-a", 4.5], ["on-stripe", "stripe-b", 4.5],
];

describe.each([
  ["light", ':root,\n[data-theme="light"]'],
  ["dark", '[data-theme="dark"]'],
])("%s theme", (_name, selector) => {
  const t = tokens(selector);
  it.each(PAIRS)("%s on %s is readable", (fg, bg, min) => {
    expect(t[fg], `missing --${fg}`).toBeDefined();
    expect(t[bg], `missing --${bg}`).toBeDefined();
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(min);
  });
});
