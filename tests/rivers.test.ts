import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RIVER_STYLE, riverTier } from '../src/map/rivers';
import type { Basemap, NamedLines } from '../src/types';

const river = (name: string, lines: NamedLines['lines'] = [[[19, 47]]]): NamedLines => ({ name, lines });

describe('riverTier', () => {
  it('a Dunát és a Tiszát fő folyóként ismeri fel, névváltozattól függetlenül', () => {
    expect(riverTier(river('Danube'))).toBe('fo');
    expect(riverTier(river('Donau'))).toBe('fo');
    expect(riverTier(river('Tisa'))).toBe('fo');
    expect(riverTier(river('Tisza'))).toBe('fo');
  });

  it('a névtelen, Tiszalök környéki horgonyponton áthaladó vonalláncot fő folyóként azonosítja', () => {
    const tisza = river('', [
      [
        [21.05, 47.83],
        [21.03, 47.823],
        [21.0, 47.8],
      ],
    ]);
    expect(riverTier(tisza)).toBe('fo');
  });

  it('a horgonyponttól távoli névtelen vonalláncot kicsinek sorolja be', () => {
    const berettyo = river('', [
      [
        [21.5, 47.2],
        [21.6, 47.3],
      ],
    ]);
    expect(riverTier(berettyo)).toBe('kicsi');
  });

  it('ékezetes és ékezet nélküli írásmódra ugyanazt a fokozatot adja', () => {
    expect(riverTier(river('Raab'))).toBe('nagy');
    expect(riverTier(river('Rába'))).toBe('nagy');
  });

  it('ismeretlen nevű folyót (pl. csatorna) kicsinek sorol be', () => {
    expect(riverTier(river('Ferenc Csatorna'))).toBe('kicsi');
  });
});

describe('RIVER_STYLE', () => {
  it('a fokozatok vastagsága szigorúan növekvő', () => {
    expect(RIVER_STYLE.kicsi.width).toBeLessThan(RIVER_STYLE.nagy.width);
    expect(RIVER_STYLE.nagy.width).toBeLessThan(RIVER_STYLE.fo.width);
  });
});

describe('riverTier a valódi basemap.json-on', () => {
  const path = fileURLToPath(new URL('../public/data/basemap.json', import.meta.url));
  const basemap = JSON.parse(readFileSync(path, 'utf8')) as Basemap;

  it('a Duna feature-öket fő folyóként azonosítja', () => {
    const danube = basemap.rivers.filter((r) => r.name === 'Danube' || r.name === 'Donau');
    expect(danube.length).toBeGreaterThan(0);
    for (const r of danube) expect(riverTier(r)).toBe('fo');
  });

  it('a névtelen Tisza-főágat fő folyóként azonosítja', () => {
    const tiszaFoag = basemap.rivers.find(
      (r) => r.name === '' && r.lines.some((line) => line.length > 100),
    );
    expect(tiszaFoag).toBeDefined();
    expect(riverTier(tiszaFoag!)).toBe('fo');
  });
});
