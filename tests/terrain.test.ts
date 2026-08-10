import { describe, expect, it } from 'vitest';
import { decodeTerrain, shadeTerrain } from '../src/map/terrain';
import type { BBox, TerrainGrid } from '../src/types';

const BBOX: BBox = { minLon: 15.9, maxLon: 23.1, minLat: 45.6, maxLat: 48.7 };

const toBase64 = (bytes: number[]): string =>
  btoa(String.fromCharCode(...bytes.map((b) => Math.max(0, Math.min(255, Math.round(b))))));

/** Rács a megadott bájtokból; a magasságtartomány 0–255 méter, azaz 1 bájt = 1 m. */
const grid = (cols: number, rows: number, bytes: number[]): TerrainGrid => ({
  cols,
  rows,
  minElev: 0,
  maxElev: 255,
  data: toBase64(bytes),
});

/** Egy cella színe (árnyékolással együtt) a kész képpontsorból. */
const pixel = (pixels: Uint8ClampedArray, cols: number, col: number, row: number) => {
  const i = (row * cols + col) * 4;
  return { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2], a: pixels[i + 3] };
};
const brightness = (p: { r: number; g: number; b: number }) => p.r + p.g + p.b;

describe('domborzati rács', () => {
  it('a kvantált bájtokat méterre fejti vissza', () => {
    const flat = decodeTerrain(grid(2, 2, [0, 0, 0, 0]));
    expect([...flat]).toEqual([0, 0, 0, 0]);

    const top = decodeTerrain(grid(2, 2, [255, 255, 255, 255]));
    expect([...top]).toEqual([255, 255, 255, 255]);
  });

  it('a kvantálás lépcsőit simítja, ezért a szomszédokat átlagolja', () => {
    // Egyetlen kiugró cella 3×3-as rács közepén: a magassága szétterül a
    // szomszédokra. A szélen kevesebb szomszéd van, azokra az átlag is arányos.
    const values = decodeTerrain(grid(3, 3, [0, 0, 0, 0, 90, 0, 0, 0, 0]));
    expect(values[4]).toBeCloseTo(10, 5); // közép: 90 / 9
    expect(values[1]).toBeCloseTo(15, 5); // oldalközép: 90 / 6
    expect(values[0]).toBeCloseTo(22.5, 5); // sarok: 90 / 4
  });

  it('hibás hosszúságú adatot elutasít', () => {
    expect(() => decodeTerrain(grid(4, 4, [1, 2, 3]))).toThrow(/domborzati rács/);
  });
});

describe('domborzatárnyékolás', () => {
  it('a magassággal sötétebb, barnább színt ad', () => {
    const cols = 8;
    const rows = 3;
    const low = new Array(cols * rows).fill(0);
    const high = new Array(cols * rows).fill(255);

    const plain = pixel(shadeTerrain(grid(cols, rows, low), BBOX), cols, 4, 1);
    const peak = pixel(shadeTerrain(grid(cols, rows, high), BBOX), cols, 4, 1);

    expect(plain.g).toBeGreaterThan(plain.r); // alföld: zöldes
    expect(peak.r).toBeGreaterThan(peak.b); // hegyvidék: barnás
    expect(brightness(peak)).toBeLessThan(brightness(plain));
    expect(plain.a).toBe(255);
  });

  it('északnyugat felől világít: a nap felé néző lejtő világosabb', () => {
    const cols = 5;
    const rows = 5;
    // Egyenletesen délkelet felé emelkedő lejtő – a teteje néz északnyugatnak.
    const slope: number[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) slope.push((col + row) * 20);
    }
    const rising = shadeTerrain(grid(cols, rows, slope), BBOX);
    // Ugyanaz a lejtő tükrözve: északnyugat felé emelkedik, tehát árnyékos.
    const falling = shadeTerrain(
      grid(cols, rows, [...slope].reverse()),
      BBOX,
    );

    const a = pixel(rising, cols, 2, 2);
    const b = pixel(falling, cols, 2, 2);
    expect(brightness(a)).toBeGreaterThan(brightness(b));
  });

  it('a sík terepen nincs árnyékolási különbség', () => {
    const cols = 6;
    const rows = 4;
    const pixels = shadeTerrain(grid(cols, rows, new Array(cols * rows).fill(40)), BBOX);
    expect(pixel(pixels, cols, 1, 1)).toEqual(pixel(pixels, cols, 4, 2));
  });
});
