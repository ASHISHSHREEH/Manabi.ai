export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Black or white, whichever is easier to read on this colour. Pure black, because anything
 *  softer falls below the 4.5:1 reading minimum on mid-tones. */
export function inkOn(background: string): "#000000" | "#ffffff" {
  return contrast(background, "#000000") >= contrast(background, "#ffffff")
    ? "#000000"
    : "#ffffff";
}

export interface CustomTone {
  name: string;
  color: string;
}

/** The tone an admin made for this announcement, or null for a built-in one. */
export function customTone(a: {
  tone_name?: string | null;
  tone_color?: string | null;
}): CustomTone | null {
  return a.tone_name && a.tone_color && HEX_COLOR.test(a.tone_color)
    ? { name: a.tone_name, color: a.tone_color }
    : null;
}

export function sameTone(a: CustomTone, b: CustomTone): boolean {
  return (
    a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
    a.color.toLowerCase() === b.color.toLowerCase()
  );
}

/** Tones already used on announcements, each once, in the order given. */
export function usedTones(
  items: { tone_name?: string | null; tone_color?: string | null }[],
): CustomTone[] {
  const tones: CustomTone[] = [];
  for (const item of items) {
    const tone = customTone(item);
    if (tone && !tones.some((t) => sameTone(t, tone))) tones.push(tone);
  }
  return tones;
}
