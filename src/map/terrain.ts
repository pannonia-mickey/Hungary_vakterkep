import type { BBox, TerrainGrid } from '../types';

/**
 * A domborzat a `basemap.json`-ban 8 bitre kvantált magasságrácsként utazik
 * (base64), a bboxra feszítve. Innen két lépésben lesz kép: a magasság szerinti
 * színezés adja az alaptónust, a megvilágításból számolt árnyékolás a plasztikát.
 *
 * A modul szándékosan DOM-mentes: bemenete a rács, kimenete nyers RGBA
 * képpontsor, amit a `MapRenderer` tesz `ImageData`-ba.
 */

const DEG = Math.PI / 180;
/** Egy fok hossza méterben (közepes érték; a szélességi korrekciót külön számoljuk). */
const METERS_PER_DEG = 111_320;

/** Hipszometrikus színskála: alföld → dombság → hegyvidék. */
const RAMP: { elev: number; color: [number, number, number] }[] = [
  { elev: 80, color: [0xe9, 0xf0, 0xdc] },
  { elev: 130, color: [0xdf, 0xea, 0xc6] },
  { elev: 200, color: [0xd6, 0xe0, 0xac] },
  { elev: 300, color: [0xd7, 0xd6, 0x9a] },
  { elev: 450, color: [0xd0, 0xc0, 0x8a] },
  { elev: 600, color: [0xc3, 0xa6, 0x7a] },
  { elev: 800, color: [0xb1, 0x8d, 0x6c] },
  { elev: 1050, color: [0x9f, 0x7a, 0x62] },
];

/** Megvilágítás: északnyugatról, 45 fokos magasságból – ez a térképi szokás. */
const SUN_AZIMUTH = 315 * DEG;
const SUN_ALTITUDE = 45 * DEG;
/**
 * Magassági túlzás. Magyarország lapos: e nélkül a domborzat alig látszana,
 * viszont túl nagy értéknél a kvantálás lépcsői ütnének át.
 */
const Z_FACTOR = 3.5;
/** Az árnyékolás ebben a sávban szorozza a színt (1 = érintetlen). */
const SHADE_MIN = 0.68;
const SHADE_MAX = 1.16;

/** base64 → bájtok. Böngészőben és Node alatt is működik (`atob`). */
function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * A rács magasságai méterben. A 8 bites kvantálás ~4 méteres lépcsőket hagy,
 * ami a síkságon látható teraszokat adna az árnyékolásban, ezért egy 3×3-as
 * átlagolással elkenjük.
 */
export function decodeTerrain(grid: TerrainGrid): Float32Array {
  const bytes = decodeBase64(grid.data);
  const { cols, rows } = grid;
  if (bytes.length !== cols * rows) {
    throw new Error(`Hibás domborzati rács: ${bytes.length} bájt ${cols * rows} helyett`);
  }

  const step = (grid.maxElev - grid.minElev) / 255;
  const raw = new Float32Array(cols * rows);
  for (let i = 0; i < raw.length; i++) raw[i] = grid.minElev + bytes[i] * step;

  const smooth = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const y = row + dy;
        if (y < 0 || y >= rows) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const x = col + dx;
          if (x < 0 || x >= cols) continue;
          sum += raw[y * cols + x];
          count++;
        }
      }
      smooth[row * cols + col] = sum / count;
    }
  }
  return smooth;
}

/** A magassághoz tartozó szín a skálán, a szomszédos fokok között átmenettel. */
function colorAt(meters: number): [number, number, number] {
  if (meters <= RAMP[0].elev) return RAMP[0].color;
  for (let i = 1; i < RAMP.length; i++) {
    const hi = RAMP[i];
    if (meters > hi.elev) continue;
    const lo = RAMP[i - 1];
    const t = (meters - lo.elev) / (hi.elev - lo.elev);
    return [
      lo.color[0] + (hi.color[0] - lo.color[0]) * t,
      lo.color[1] + (hi.color[1] - lo.color[1]) * t,
      lo.color[2] + (hi.color[2] - lo.color[2]) * t,
    ];
  }
  return RAMP[RAMP.length - 1].color;
}

/**
 * A domborzat képe RGBA bájtokban, sorfolytonosan (`cols × rows`). A cellák
 * valós mérete a bboxból jön, mert a lejtés csak így számolható helyesen.
 */
export function shadeTerrain(grid: TerrainGrid, bbox: BBox): Uint8ClampedArray {
  const { cols, rows } = grid;
  const elevation = decodeTerrain(grid);

  const midLat = (bbox.minLat + bbox.maxLat) / 2;
  const cellX = ((bbox.maxLon - bbox.minLon) / cols) * METERS_PER_DEG * Math.cos(midLat * DEG);
  const cellY = ((bbox.maxLat - bbox.minLat) / rows) * METERS_PER_DEG;

  const at = (col: number, row: number): number => {
    const x = col < 0 ? 0 : col >= cols ? cols - 1 : col;
    const y = row < 0 ? 0 : row >= rows ? rows - 1 : row;
    return elevation[y * cols + x];
  };

  // A fény iránya kelet / észak / fel összetevőkre bontva.
  const lightEast = Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ALTITUDE);
  const lightNorth = Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ALTITUDE);
  const lightUp = Math.sin(SUN_ALTITUDE);

  const pixels = new Uint8ClampedArray(cols * rows * 4);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // Lejtés a szomszédos cellák különbségéből; a rács sorai dél felé nőnek.
      const dzdx = ((at(col + 1, row) - at(col - 1, row)) / (2 * cellX)) * Z_FACTOR;
      const dzdy = ((at(col, row + 1) - at(col, row - 1)) / (2 * cellY)) * Z_FACTOR;

      // Felületi normális (kelet, észak, fel) irányban, a fényvektorral skalárszorozva.
      const length = Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
      const light = (-dzdx * lightEast + dzdy * lightNorth + lightUp) / length;
      const shade = SHADE_MIN + (SHADE_MAX - SHADE_MIN) * Math.max(0, Math.min(1, light));

      const [r, g, b] = colorAt(elevation[row * cols + col]);
      const i = (row * cols + col) * 4;
      pixels[i] = r * shade;
      pixels[i + 1] = g * shade;
      pixels[i + 2] = b * shade;
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}
