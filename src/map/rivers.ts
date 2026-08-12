import type { NamedLines } from '../types';

/**
 * Vastagsági fokozat: `fo` a Duna és a Tisza, `nagy` a jelentősebb mellékfolyók,
 * `kicsi` minden más (csatornák, patakok, azonosítatlan töredékek). A
 * `basemap.json` folyó-neveit a Natural Earth adja, ezért vegyes nyelvűek
 * (angol/német/szlovák/román) – ez az egyetlen hely, ahol ezt fel kell oldani.
 */
export type RiverTier = 'fo' | 'nagy' | 'kicsi';

export const RIVER_STYLE: Record<RiverTier, { width: number; color: string }> = {
  fo: { width: 3.4, color: '#4f9dc6' },
  nagy: { width: 2.3, color: '#6cb0d2' },
  kicsi: { width: 1.4, color: '#96c8dd' },
};

const FO_NEVEK = new Set(['danube', 'donau', 'duna', 'tisa', 'tisza']);

const NAGY_NEVEK = new Set([
  'mur',
  'mura',
  'drau',
  'drava',
  'mures',
  'maros',
  'raab',
  'raba',
  'sava',
  'morava',
  'vah',
  'hron',
  'ipel',
  'slana',
  'hornad',
  'sebes koros',
  'crisul alb',
  'somesul cald',
  'latorytsya',
  'timis',
  'sio',
  'zagyva',
  'zala',
  'mosoni-duna',
  'soroksari duna',
]);

/**
 * A névtelen Tisza-főág felismerésére: a Natural Earth ezen a szakaszon nem
 * ad nevet a feature-nek, de a legközelebbi másik folyó (Hernád) 0,142°-ra
 * van innen, tehát ez a pont egyértelműen azonosítja.
 */
const TISZA_HORGONYPONT: [number, number] = [21.03, 47.823];
const TISZA_HORGONY_SUGAR = 0.05;

/** Ékezetek és kis/nagybetű különbség nélküli összehasonlításhoz. */
function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function nearTiszaAnchor(river: NamedLines): boolean {
  for (const line of river.lines) {
    for (const [lon, lat] of line) {
      const dLon = lon - TISZA_HORGONYPONT[0];
      const dLat = lat - TISZA_HORGONYPONT[1];
      if (Math.hypot(dLon, dLat) < TISZA_HORGONY_SUGAR) return true;
    }
  }
  return false;
}

/** Egy folyó-feature besorolása a rajzolási vastagsághoz/színhez. */
export function riverTier(river: NamedLines): RiverTier {
  const name = normalizeName(river.name);
  if (FO_NEVEK.has(name)) return 'fo';
  if (NAGY_NEVEK.has(name)) return 'nagy';
  if (name === '' && nearTiszaAnchor(river)) return 'fo';
  return 'kicsi';
}
