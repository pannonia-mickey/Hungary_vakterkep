import type { LonLat, Settlement } from '../types';
import { distanceKm } from '../map/projection';
import { penaltyForDistance } from './scoring';

/** A menüben választható alsó népességhatárok. */
export const POPULATION_TIERS = [
  { value: 15000, label: '15 000 fő felett', hint: 'Csak a nagyobb városok' },
  { value: 8000, label: '8 000 fő felett', hint: 'Városok és nagyközségek' },
  { value: 3000, label: '3 000 fő felett', hint: 'Nagyobb községekkel együtt' },
  { value: 0, label: 'Minden település', hint: 'A legkisebb falvak is' },
] as const;

export const ROUND_OPTIONS = [5, 10, 15] as const;
export const MAX_PLAYERS = 4;

export interface GameConfig {
  playerCount: number;
  minPopulation: number;
  roundCount: number;
  /** Ki kezd (0-alapú index) – a „Én kezdek” képernyőn dől el. */
  startingPlayer: number;
}

export interface Player {
  id: number;
  name: string;
  /** Összegyűjtött büntetőpont – a legkevesebb nyer. */
  penalty: number;
}

export interface Guess {
  playerId: number;
  point: LonLat;
  distanceKm: number;
  penalty: number;
}

export interface Round {
  target: Settlement;
  guesses: Guess[];
}

export type Phase = 'guessing' | 'reveal' | 'finished';

export type Rng = () => number;

/** Fisher–Yates keverés, hogy egy játékon belül ne ismétlődjön település. */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function filterPool(settlements: readonly Settlement[], minPopulation: number): Settlement[] {
  return settlements.filter((s) => s.p >= minPopulation);
}

export const DEFAULT_PLAYER_NAMES = ['1. játékos', '2. játékos', '3. játékos', '4. játékos'];

/**
 * Egy játszma állapota. Körönként minden játékos ugyanarra a településre tippel,
 * egymás után; a korábbi tippek csak a kör végi felfedésnél látszanak.
 */
export class Game {
  readonly config: GameConfig;
  readonly players: Player[];
  readonly rounds: Round[];

  private roundIndex = 0;
  private turnIndex = 0;
  private phase: Phase = 'guessing';

  constructor(config: GameConfig, pool: readonly Settlement[], rng: Rng = Math.random) {
    if (pool.length === 0) throw new Error('Üres településlista');
    this.config = config;
    this.players = Array.from({ length: config.playerCount }, (_, i) => ({
      id: i,
      name: DEFAULT_PLAYER_NAMES[i],
      penalty: 0,
    }));
    const picked = shuffle(pool, rng).slice(0, Math.min(config.roundCount, pool.length));
    this.rounds = picked.map((target) => ({ target, guesses: [] }));
  }

  get currentPhase(): Phase {
    return this.phase;
  }

  get currentRoundIndex(): number {
    return this.roundIndex;
  }

  get totalRounds(): number {
    return this.rounds.length;
  }

  get currentRound(): Round {
    return this.rounds[Math.min(this.roundIndex, this.rounds.length - 1)];
  }

  /**
   * A körön belüli sorrend körönként eggyel forog, hogy ne mindig ugyanaz
   * kezdjen – a kezdő játékos a menüben kiválasztott sorszámtól indul.
   */
  playerOrder(roundIndex = this.roundIndex): Player[] {
    const n = this.players.length;
    const offset = (this.config.startingPlayer + roundIndex) % n;
    return Array.from({ length: n }, (_, i) => this.players[(offset + i) % n]);
  }

  get currentPlayer(): Player {
    return this.playerOrder()[this.turnIndex];
  }

  /** Hányadik játékos jön a körön belül (1-alapú), a kijelzéshez. */
  get turnNumber(): number {
    return this.turnIndex + 1;
  }

  /**
   * Rögzíti az aktuális játékos tippjét. Ha a körben mindenki tippelt,
   * a játék „reveal” fázisba lép.
   */
  submitGuess(point: LonLat): Guess {
    if (this.phase !== 'guessing') throw new Error('Most nem lehet tippelni');
    const round = this.currentRound;
    const player = this.currentPlayer;
    const target = { lon: round.target.lo, lat: round.target.la };
    const dist = distanceKm(point, target);
    const guess: Guess = {
      playerId: player.id,
      point,
      distanceKm: dist,
      penalty: penaltyForDistance(dist),
    };
    round.guesses.push(guess);
    player.penalty += guess.penalty;

    this.turnIndex += 1;
    if (this.turnIndex >= this.players.length) {
      this.turnIndex = 0;
      this.phase = 'reveal';
    }
    return guess;
  }

  /** Felfedés után a következő körre lép, vagy lezárja a játékot. */
  advance(): Phase {
    if (this.phase !== 'reveal') return this.phase;
    if (this.roundIndex + 1 >= this.rounds.length) {
      this.phase = 'finished';
    } else {
      this.roundIndex += 1;
      this.phase = 'guessing';
    }
    return this.phase;
  }

  /** A kör tippjei a felfedéshez, a játékosok eredeti sorrendjében. */
  guessesByPlayer(roundIndex = this.roundIndex): (Guess | undefined)[] {
    const round = this.rounds[roundIndex];
    return this.players.map((p) => round?.guesses.find((g) => g.playerId === p.id));
  }

  /** Végeredmény: büntetőpont szerint növekvő, holtverseny esetén sorszám szerint. */
  ranking(): Player[] {
    return [...this.players].sort((a, b) => a.penalty - b.penalty || a.id - b.id);
  }
}
