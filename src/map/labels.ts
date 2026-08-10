/**
 * DOM-mentes elrendező a távolság-buborékoknak. Bemenetként a kívánt (átfedő
 * lehet) pozíciókat kapja, és úgy tolja el őket, hogy se egymást, se a
 * megadott akadályokat (tűk, megoldáscsillag) ne fedjék, és a vászon
 * határain belül maradjanak. Determinisztikus: azonos bemenetre azonos
 * kimenetet ad, ezért `src/map/renderer.ts` nélkül is tesztelhető.
 */

/** Középpontból és méretből álló, tengelyre illesztett téglalap. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Box, b: Box, gap: number): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gap &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 + gap
  );
}

function clamp(value: number, min: number, max: number): number {
  return min > max ? (min + max) / 2 : Math.min(Math.max(value, min), max);
}

const MAX_ATTEMPTS = 40;

/**
 * Az `preferred` dobozokat (középpontjuk a kívánt pozíció) úgy helyezi el,
 * hogy se egymást, se az `obstacles` dobozokat ne fedjék, és a `bounds`
 * téglalapon belül maradjanak. A kimenet a bemenettel azonos sorrendű.
 */
export function layoutLabels(preferred: Box[], obstacles: Box[], bounds: { width: number; height: number }, gap = 6): Box[] {
  const order = preferred.map((_, i) => i).sort((i, j) => preferred[i].y - preferred[j].y);
  const placed: Box[] = new Array(preferred.length);
  const accepted: Box[] = [];

  for (const i of order) {
    const label = preferred[i];
    const minX = label.width / 2;
    const maxX = bounds.width - label.width / 2;
    const minY = label.height / 2;
    const maxY = bounds.height - label.height / 2;
    const step = label.height / 2 + gap;

    let chosen: Box | null = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const dir = attempt === 0 ? 0 : attempt % 2 === 1 ? 1 : -1;
      const magnitude = attempt === 0 ? 0 : Math.ceil(attempt / 2);
      const candidate: Box = {
        x: clamp(label.x, minX, maxX),
        y: clamp(label.y + dir * magnitude * step, minY, maxY),
        width: label.width,
        height: label.height,
      };
      const blocked =
        obstacles.some((obstacle) => overlaps(candidate, obstacle, gap)) ||
        accepted.some((other) => overlaps(candidate, other, gap));
      if (!blocked) {
        chosen = candidate;
        break;
      }
    }

    const fallback: Box = {
      x: clamp(label.x, minX, maxX),
      y: clamp(label.y, minY, maxY),
      width: label.width,
      height: label.height,
    };
    const final = chosen ?? fallback;
    placed[i] = final;
    accepted.push(final);
  }

  return placed;
}
