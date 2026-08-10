import type { Basemap, LonLat, Settlement } from '../types';
import { MapRenderer, PLAYER_COLORS, type Marker } from '../map/renderer';
import {
  Game,
  MAX_PLAYERS,
  POPULATION_TIERS,
  ROUND_OPTIONS,
  filterPool,
  type GameConfig,
} from '../game/state';
import { feedbackFor, formatDistance } from '../game/scoring';

/** A „ki kezd?” képernyőn a gombok helye, játékossorszám szerint. */
const SEATS = ['bottom', 'top', 'left', 'right'] as const;

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Hiányzó elem: #${id}`);
  return node as T;
};

const numberFormat = new Intl.NumberFormat('hu-HU');

export class App {
  private readonly settlements: Settlement[];
  private readonly renderer: MapRenderer;

  private config: GameConfig = {
    playerCount: 2,
    minPopulation: 15000,
    roundCount: 10,
    startingPlayer: 0,
  };

  private game: Game | null = null;
  private pending: LonLat | null = null;

  constructor(settlements: Settlement[], basemap: Basemap) {
    this.settlements = settlements;
    this.renderer = new MapRenderer(el<HTMLCanvasElement>('map'), basemap);

    this.buildMenu();
    this.bindMap();

    const resize = () => {
      const play = el('screen-play');
      if (play.hidden) return;
      this.renderer.resize(play.clientWidth, play.clientHeight);
    };
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
  }

  // -------------------------------------------------------------------- menü

  private buildMenu(): void {
    const counts = el('player-count');
    counts.replaceChildren(
      ...Array.from({ length: MAX_PLAYERS }, (_, i) => {
        const n = i + 1;
        const button = document.createElement('button');
        button.className = 'chip';
        button.role = 'radio';
        button.textContent = String(n);
        button.addEventListener('click', () => {
          this.config.playerCount = n;
          this.refreshMenu();
        });
        button.dataset.value = String(n);
        return button;
      }),
    );

    const tiers = el('population-tier');
    tiers.replaceChildren(
      ...POPULATION_TIERS.map((tier, index) => {
        const button = document.createElement('button');
        button.className = 'tier';
        button.role = 'radio';
        button.dataset.value = String(tier.value);

        const bars = document.createElement('span');
        bars.className = 'tier-bars';
        // Minél kisebb a küszöb, annál több és magasabb oszlop – a nagyobb halmaz jelzése.
        for (let i = 0; i <= index; i++) {
          const bar = document.createElement('i');
          bar.style.height = `${35 + i * 22}%`;
          bars.append(bar);
        }

        const text = document.createElement('span');
        text.className = 'tier-text';
        const strong = document.createElement('strong');
        strong.textContent = tier.label;
        const small = document.createElement('small');
        small.textContent = tier.hint;
        text.append(strong, small);

        const count = document.createElement('span');
        count.className = 'tier-count';
        count.textContent = `${numberFormat.format(filterPool(this.settlements, tier.value).length)} db`;

        button.append(bars, text, count);
        button.addEventListener('click', () => {
          this.config.minPopulation = tier.value;
          this.refreshMenu();
        });
        return button;
      }),
    );

    const rounds = el('round-count');
    rounds.replaceChildren(
      ...ROUND_OPTIONS.map((n) => {
        const button = document.createElement('button');
        button.className = 'chip';
        button.role = 'radio';
        button.dataset.value = String(n);
        button.textContent = `${n} kör`;
        button.addEventListener('click', () => {
          this.config.roundCount = n;
          this.refreshMenu();
        });
        return button;
      }),
    );

    el('start-button').addEventListener('click', () => this.showStartPicker());
    this.refreshMenu();
  }

  private refreshMenu(): void {
    const mark = (containerId: string, value: number) => {
      for (const node of el(containerId).children) {
        const button = node as HTMLElement;
        button.setAttribute('aria-checked', String(Number(button.dataset.value) === value));
      }
    };
    mark('player-count', this.config.playerCount);
    mark('population-tier', this.config.minPopulation);
    mark('round-count', this.config.roundCount);

    const pool = filterPool(this.settlements, this.config.minPopulation);
    const rounds = Math.min(this.config.roundCount, pool.length);
    el('pool-info').textContent =
      `${numberFormat.format(pool.length)} település közül sorsolunk ${rounds} kört.`;
    el<HTMLButtonElement>('start-button').disabled = pool.length === 0;
  }

  // ---------------------------------------------------------------- ki kezd?

  private showStartPicker(): void {
    const slots = el('start-slots');
    slots.replaceChildren();

    for (let i = 0; i < this.config.playerCount; i++) {
      const slot = document.createElement('div');
      slot.className = `slot slot-${SEATS[i]}`;
      const button = document.createElement('button');
      button.className = 'start-button';
      button.style.background = PLAYER_COLORS[i];
      button.textContent = 'Én kezdek.';
      button.addEventListener('click', () => this.startGame(i));
      slot.append(button);
      slots.append(slot);
    }

    const hint = document.createElement('p');
    hint.className = 'start-hint';
    hint.textContent =
      this.config.playerCount === 1
        ? 'Koppints a gombra a kezdéshez.'
        : 'Aki kezdeni szeretne, koppintson a saját gombjára.';
    slots.append(hint);

    this.show('screen-start');
  }

  // ------------------------------------------------------------------- játék

  private startGame(startingPlayer: number): void {
    this.config.startingPlayer = startingPlayer;
    const pool = filterPool(this.settlements, this.config.minPopulation);
    this.game = new Game({ ...this.config }, pool);
    this.show('screen-play');

    const play = el('screen-play');
    this.renderer.resize(play.clientWidth, play.clientHeight);
    this.beginTurn(true);
  }

  private bindMap(): void {
    const canvas = el<HTMLCanvasElement>('map');
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.game || this.game.currentPhase !== 'guessing') return;
      if (!el('overlay').hidden) return;
      event.preventDefault();
      this.pending = this.renderer.pointAt(event.clientX, event.clientY);
      this.renderTurn();
    });
  }

  /** Új tippelő kör: átadási képernyő, majd a térkép. */
  private beginTurn(first = false): void {
    const game = this.game;
    if (!game) return;
    this.pending = null;
    this.renderTurn();

    if (game.players.length > 1 && !first) {
      const player = game.currentPlayer;
      this.showOverlay({
        title: `${player.name} következik`,
        subtitle: 'Add át a készüléket, majd koppints a gombra.',
        actionLabel: 'Kezdem',
        onAction: () => this.hideOverlay(),
      });
    }
  }

  private renderTurn(): void {
    const game = this.game;
    if (!game) return;

    const active = game.currentPlayer;
    this.renderPanels(active.id);
    this.renderer.setOptions({
      pendingMarker: this.pending
        ? { point: this.pending, color: PLAYER_COLORS[active.id], label: String(active.id + 1) }
        : null,
      markers: [],
      solution: null,
    });
  }

  /**
   * Egyetlen alsó állapotsáv: bal oldalt az éppen soron lévő játékos, középen a
   * keresett település, jobbra a Kész gomb, alatta az összes játékos állása.
   */
  private renderPanels(activeId: number | null): void {
    const game = this.game;
    if (!game) return;
    const panels = el('panels');
    panels.replaceChildren();

    const active = activeId === null ? null : game.players[activeId];

    const hud = document.createElement('div');
    hud.className = 'hud';
    hud.style.setProperty('--player-color', active ? PLAYER_COLORS[active.id] : '#6b7a66');

    const main = document.createElement('div');
    main.className = 'hud-main';

    const who = document.createElement('div');
    who.className = 'hud-current';
    who.textContent = active ? active.name : `${game.currentRoundIndex + 1}. kör`;

    const prompt = document.createElement('div');
    prompt.className = 'panel-prompt';
    if (active) {
      const name = document.createElement('strong');
      name.textContent = game.currentRound.target.n;
      const hint = document.createElement('small');
      hint.textContent = this.pending
        ? 'Igazíts, vagy nyomd meg a Kész gombot.'
        : 'Koppints a térképre!';
      prompt.append(name, hint);
    } else {
      const hint = document.createElement('small');
      hint.textContent = `${game.currentRoundIndex + 1}. kör / ${game.totalRounds}`;
      prompt.append(hint);
    }

    const action = document.createElement('button');
    action.className = 'panel-action';
    action.textContent = 'Kész';
    action.disabled = !active || !this.pending;
    action.addEventListener('click', () => this.confirmGuess());
    if (!active) action.style.visibility = 'hidden';

    main.append(who, prompt, action);
    hud.append(main);

    if (game.players.length > 1) {
      const scores = document.createElement('div');
      scores.className = 'hud-scores';
      for (const player of game.players) {
        const chip = document.createElement('span');
        chip.className = `hud-chip${player.id === activeId ? ' is-active' : ''}`;
        chip.style.setProperty('--player-color', PLAYER_COLORS[player.id]);
        chip.textContent = `${player.id + 1}: ${player.penalty}`;
        chip.title = `${player.name}: ${player.penalty} büntetőpont`;
        scores.append(chip);
      }
      hud.append(scores);
    }

    panels.append(hud);
  }

  private confirmGuess(): void {
    const game = this.game;
    if (!game || !this.pending) return;
    game.submitGuess(this.pending);
    this.pending = null;

    if (game.currentPhase === 'reveal') this.showReveal();
    else this.beginTurn();
  }

  // ---------------------------------------------------------------- felfedés

  private showReveal(): void {
    const game = this.game;
    if (!game) return;
    const round = game.currentRound;
    const solution: LonLat = { lon: round.target.lo, lat: round.target.la };

    const markers: Marker[] = round.guesses.map((guess) => ({
      point: guess.point,
      color: PLAYER_COLORS[guess.playerId],
      label: String(guess.playerId + 1),
    }));
    this.renderPanels(null);
    this.renderer.setOptions({ markers, solution, pendingMarker: null });

    const best = [...round.guesses].sort((a, b) => a.distanceKm - b.distanceKm)[0];
    const rows = game.players.map((player) => {
      const guess = round.guesses.find((g) => g.playerId === player.id);
      return {
        color: PLAYER_COLORS[player.id],
        name: player.name,
        detail: guess ? formatDistance(guess.distanceKm) : '–',
        points: guess ? `+${guess.penalty}` : '0',
        highlight: !!guess && !!best && guess.playerId === best.playerId,
      };
    });

    const isLast = game.currentRoundIndex + 1 >= game.totalRounds;
    this.showOverlay({
      anchor: 'bottom',
      title: round.target.n,
      subtitle: `${round.target.m} vármegye · ${numberFormat.format(round.target.p)} fő · ${
        best ? feedbackFor(best.distanceKm) : ''
      }`,
      rows,
      actionLabel: isLast ? 'Végeredmény' : 'Következő település',
      onAction: () => {
        this.hideOverlay();
        const phase = game.advance();
        if (phase === 'finished') this.showFinal();
        else this.beginTurn(true);
      },
    });
  }

  private showFinal(): void {
    const game = this.game;
    if (!game) return;
    const ranking = game.ranking();
    this.renderPanels(null);

    this.showOverlay({
      title: 'Vége a játéknak',
      subtitle:
        game.players.length > 1
          ? `Győztes: ${ranking[0].name} — a legkevesebb büntetőponttal`
          : `Összesen ${ranking[0].penalty} büntetőpont`,
      rows: ranking.map((player, index) => ({
        color: PLAYER_COLORS[player.id],
        name: `${index + 1}. ${player.name}`,
        detail: '',
        points: String(player.penalty),
        highlight: index === 0,
      })),
      actionLabel: 'Új játék',
      onAction: () => {
        this.hideOverlay();
        this.game = null;
        this.show('screen-menu');
      },
    });
  }

  // ----------------------------------------------------------------- overlay

  private showOverlay(options: {
    /** 'bottom': nem sötétít és alulra húzódik, hogy a térkép látszódjon. */
    anchor?: 'center' | 'bottom';
    title: string;
    subtitle?: string;
    rows?: { color: string; name: string; detail: string; points: string; highlight: boolean }[];
    actionLabel: string;
    onAction: () => void;
  }): void {
    const overlay = el('overlay');
    overlay.className = `overlay${options.anchor === 'bottom' ? ' overlay-bottom' : ''}`;
    const card = document.createElement('div');
    card.className = 'overlay-card';

    const title = document.createElement('h2');
    title.textContent = options.title;
    card.append(title);

    if (options.subtitle) {
      const subtitle = document.createElement('p');
      subtitle.className = 'subtitle';
      subtitle.textContent = options.subtitle;
      card.append(subtitle);
    }

    if (options.rows?.length) {
      const list = document.createElement('div');
      list.className = 'result-rows';
      for (const row of options.rows) {
        const item = document.createElement('div');
        item.className = `result-row${row.highlight ? ' rank-1' : ''}`;
        item.style.setProperty('--player-color', row.color);
        const swatch = document.createElement('i');
        const name = document.createElement('span');
        name.textContent = row.name;
        const dist = document.createElement('span');
        dist.className = 'dist';
        dist.textContent = row.detail;
        const pts = document.createElement('span');
        pts.className = 'pts';
        pts.textContent = row.points;
        item.append(swatch, name, dist, pts);
        list.append(item);
      }
      card.append(list);
    }

    const action = document.createElement('button');
    action.className = 'primary';
    action.textContent = options.actionLabel;
    action.addEventListener('click', options.onAction);
    card.append(action);

    overlay.replaceChildren(card);
    overlay.hidden = false;
  }

  private hideOverlay(): void {
    const overlay = el('overlay');
    overlay.hidden = true;
    overlay.replaceChildren();
    this.renderTurn();
  }

  private show(screenId: string): void {
    for (const id of ['screen-menu', 'screen-start', 'screen-play']) {
      el(id).hidden = id !== screenId;
    }
    if (screenId !== 'screen-play') {
      el('overlay').hidden = true;
    }
  }
}
