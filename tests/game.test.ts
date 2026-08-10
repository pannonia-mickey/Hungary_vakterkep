import { describe, expect, it } from 'vitest';
import { Game, filterPool, shuffle, type GameConfig } from '../src/game/state';
import { feedbackFor, formatDistance, penaltyForDistance } from '../src/game/scoring';
import { createProjection, distanceKm } from '../src/map/projection';
import type { Settlement } from '../src/types';

const settlement = (n: string, p: number, la: number, lo: number): Settlement => ({
  n,
  p,
  la,
  lo,
  m: 'Pest',
  t: 'község',
});

const POOL: Settlement[] = [
  settlement('Budapest', 1_700_000, 47.4979, 19.0402),
  settlement('Debrecen', 202_130, 47.5316, 21.6273),
  settlement('Szeged', 157_282, 46.253, 20.1414),
  settlement('Abaliget', 596, 46.13, 18.11),
  settlement('Kaszó', 83, 46.35, 17.28),
];

/** Determinisztikus álvéletlen, hogy a sorsolás tesztelhető legyen. */
const seededRng = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

const config = (over: Partial<GameConfig> = {}): GameConfig => ({
  playerCount: 2,
  minPopulation: 0,
  roundCount: 3,
  startingPlayer: 0,
  ...over,
});

describe('büntetőpont', () => {
  it('kilométerenként egy pont', () => {
    expect(penaltyForDistance(0)).toBe(0);
    expect(penaltyForDistance(1)).toBe(1);
    expect(penaltyForDistance(42.4)).toBe(42);
    expect(penaltyForDistance(42.6)).toBe(43);
  });

  it('a távolsággal monoton nő', () => {
    expect(penaltyForDistance(10)).toBeLessThan(penaltyForDistance(50));
    expect(penaltyForDistance(50)).toBeLessThan(penaltyForDistance(300));
  });

  it('érvénytelen bemenetre nullát ad', () => {
    expect(penaltyForDistance(Number.NaN)).toBe(0);
    expect(penaltyForDistance(-5)).toBe(0);
  });
});

describe('visszajelzés', () => {
  it('a határértékeken a közelebbi kategóriát adja', () => {
    expect(feedbackFor(3)).toBe('Telitalálat!');
    expect(feedbackFor(3.1)).toBe('Nagyon pontos!');
    expect(feedbackFor(15)).toBe('Nagyon pontos!');
    expect(feedbackFor(15.1)).toBe('Jó tipp.');
    expect(feedbackFor(40)).toBe('Jó tipp.');
    expect(feedbackFor(40.1)).toBe('Nagyjából a környéken.');
    expect(feedbackFor(120)).toBe('Nagyjából a környéken.');
    expect(feedbackFor(120.1)).toBe('Ez bizony mellé ment.');
  });
});

describe('távolság formázása', () => {
  it('10 km alatt egy tizedessel, vesszővel', () => {
    expect(formatDistance(0)).toBe('0,0 km');
    expect(formatDistance(3.14)).toBe('3,1 km');
    expect(formatDistance(9.96)).toBe('10,0 km');
  });

  it('10 km-től kerekítve, tized nélkül', () => {
    expect(formatDistance(10)).toBe('10 km');
    expect(formatDistance(42.4)).toBe('42 km');
    expect(formatDistance(42.6)).toBe('43 km');
  });
});

describe('távolság', () => {
  it('ismert városok távolsága nagyságrendileg helyes', () => {
    const budapest = { lon: 19.0402, lat: 47.4979 };
    const debrecen = { lon: 21.6273, lat: 47.5316 };
    // Légvonalban ~193 km.
    expect(distanceKm(budapest, debrecen)).toBeGreaterThan(185);
    expect(distanceKm(budapest, debrecen)).toBeLessThan(200);
  });

  it('önmagától nulla', () => {
    expect(distanceKm({ lon: 19, lat: 47 }, { lon: 19, lat: 47 })).toBe(0);
  });
});

describe('vetítés', () => {
  const bbox = { minLon: 15.9, maxLon: 23.1, minLat: 45.6, maxLat: 48.7 };

  it('oda-vissza képezve visszaadja a pontot', () => {
    const proj = createProjection(bbox, 1000, 600, 8);
    const point = { lon: 19.0402, lat: 47.4979 };
    const screen = proj.toScreen(point);
    const back = proj.toLonLat(screen.x, screen.y);
    expect(back.lon).toBeCloseTo(point.lon, 9);
    expect(back.lat).toBeCloseTo(point.lat, 9);
  });

  it('a rajzterület belefér a vászonba', () => {
    const proj = createProjection(bbox, 800, 480, 10);
    expect(proj.rect.x).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(proj.rect.x + proj.rect.width).toBeLessThanOrEqual(800 - 10 + 1e-9);
    expect(proj.rect.y + proj.rect.height).toBeLessThanOrEqual(480 - 10 + 1e-9);
  });

  it('északabbra lévő pont feljebb kerül', () => {
    const proj = createProjection(bbox, 800, 480);
    expect(proj.toScreen({ lon: 19, lat: 48 }).y).toBeLessThan(
      proj.toScreen({ lon: 19, lat: 46 }).y,
    );
  });
});

describe('településhalmaz', () => {
  it('népesség szerint szűr', () => {
    expect(filterPool(POOL, 0)).toHaveLength(5);
    expect(filterPool(POOL, 3000).map((s) => s.n)).toEqual(['Budapest', 'Debrecen', 'Szeged']);
    expect(filterPool(POOL, 5_000_000)).toHaveLength(0);
  });

  it('a keverés megtartja az elemeket', () => {
    const out = shuffle(POOL, seededRng(7));
    expect([...out].sort()).toHaveLength(POOL.length);
    expect(new Set(out.map((s) => s.n)).size).toBe(POOL.length);
  });
});

describe('játékmenet', () => {
  it('a körök különböző településekre kérdeznek', () => {
    const game = new Game(config({ roundCount: 5 }), POOL, seededRng(3));
    const names = game.rounds.map((r) => r.target.n);
    expect(new Set(names).size).toBe(names.length);
  });

  it('nem sorsol több kört, mint amennyi település van', () => {
    const game = new Game(config({ roundCount: 50 }), POOL.slice(0, 2), seededRng(3));
    expect(game.totalRounds).toBe(2);
  });

  it('minden játékos tippje után felfedésre vált', () => {
    const game = new Game(config({ playerCount: 2 }), POOL, seededRng(11));
    const target = game.currentRound.target;

    game.submitGuess({ lon: target.lo, lat: target.la });
    expect(game.currentPhase).toBe('guessing');
    game.submitGuess({ lon: target.lo + 5, lat: target.la + 3 });
    expect(game.currentPhase).toBe('reveal');

    // A pontos tipp nem kap büntetőpontot, a távoli sokat.
    expect(game.players[0].penalty).toBe(0);
    expect(game.players[1].penalty).toBeGreaterThan(300);
  });

  it('felfedés közben nem fogad el tippet', () => {
    const game = new Game(config({ playerCount: 1 }), POOL, seededRng(5));
    game.submitGuess({ lon: 19, lat: 47 });
    expect(() => game.submitGuess({ lon: 19, lat: 47 })).toThrow();
  });

  it('a kezdő játékos körönként forog', () => {
    const game = new Game(config({ playerCount: 3, startingPlayer: 1 }), POOL, seededRng(9));
    expect(game.playerOrder(0).map((p) => p.id)).toEqual([1, 2, 0]);
    expect(game.playerOrder(1).map((p) => p.id)).toEqual([2, 0, 1]);
    expect(game.playerOrder(2).map((p) => p.id)).toEqual([0, 1, 2]);
  });

  it('a megadott számú kör után véget ér', () => {
    const game = new Game(config({ playerCount: 1, roundCount: 2 }), POOL, seededRng(13));
    game.submitGuess({ lon: 19, lat: 47 });
    expect(game.advance()).toBe('guessing');
    game.submitGuess({ lon: 19, lat: 47 });
    expect(game.advance()).toBe('finished');
  });

  it('a legkevesebb büntetőpontot gyűjtő játékos nyer', () => {
    const game = new Game(config({ playerCount: 2 }), POOL, seededRng(17));
    const target = game.currentRound.target;
    game.submitGuess({ lon: target.lo + 5, lat: target.la + 3 });
    game.submitGuess({ lon: target.lo, lat: target.la });
    const ranking = game.ranking();
    expect(ranking[0].id).toBe(1);
    expect(ranking[0].penalty).toBeLessThan(ranking[1].penalty);
  });

  it('üres listára nem indul', () => {
    expect(() => new Game(config(), [], seededRng(1))).toThrow();
  });
});
