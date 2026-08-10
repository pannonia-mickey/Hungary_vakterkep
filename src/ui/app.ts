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
import { formatDistance } from '../game/scoring';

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
    this.renderPanels(active.id, {
      label: 'Kész',
      disabled: !this.pending,
      onClick: () => this.confirmGuess(),
    });
    this.renderer.setOptions({
      pendingMarker: this.pending
        ? { point: this.pending, color: PLAYER_COLORS[active.id] }
        : null,
      markers: [],
      solution: null,
    });
  }

  /**
   * A sarkokba rendezett elemek: kör-számláló balra fent, állások jobbra fent,
   * a keresett település balra lent, az akciógomb pedig mindig jobbra lent —
   * a térkép közepe így szabadon marad.
   */
  private renderPanels(
    activeId: number | null,
    action?: { label: string; disabled?: boolean; onClick: () => void },
  ): void {
    const game = this.game;
    if (!game) return;
    const panels = el('panels');
    panels.replaceChildren();

    const active = activeId === null ? null : game.players[activeId];
    const accent = active ? PLAYER_COLORS[active.id] : '#6b7a66';

    const turn = document.createElement('div');
    turn.className = 'turn-badge';
    turn.style.setProperty('--player-color', accent);
    turn.textContent = `${game.currentRoundIndex + 1}. / ${game.totalRounds}. kör`;
    panels.append(turn);

    if (game.players.length > 1) {
      const scores = document.createElement('div');
      scores.className = 'score-stack';
      for (const player of game.players) {
        const chip = document.createElement('span');
        chip.className = `hud-chip${player.id === activeId ? ' is-active' : ''}`;
        chip.style.setProperty('--player-color', PLAYER_COLORS[player.id]);
        chip.textContent = `${player.id + 1}: ${player.penalty}`;
        chip.title = `${player.name}: ${player.penalty} büntetőpont`;
        scores.append(chip);
      }
      panels.append(scores);
    }

    if (active) {
      const bar = document.createElement('div');
      bar.className = 'action-bar';
      bar.style.setProperty('--player-color', accent);

      const prompt = document.createElement('div');
      prompt.className = 'panel-prompt';
      const name = document.createElement('strong');
      name.textContent = game.currentRound.target.n;
      const hint = document.createElement('small');
      hint.textContent = this.pending
        ? 'Igazíts, vagy nyomd meg a Kész gombot.'
        : 'Koppints a térképre!';
      prompt.append(name, hint);
      bar.append(prompt);
      panels.append(bar);
    }

    if (action) {
      const button = document.createElement('button');
      button.className = 'corner-action';
      button.style.setProperty('--player-color', accent);
      button.textContent = action.label;
      button.disabled = !!action.disabled;
      button.addEventListener('click', action.onClick);
      panels.append(button);
    }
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
      label: formatDistance(guess.distanceKm),
    }));
    const isLast = game.currentRoundIndex + 1 >= game.totalRounds;
    this.renderPanels(null, {
      label: isLast ? 'Végeredmény' : 'Következő település',
      onClick: () => {
        const phase = game.advance();
        if (phase === 'finished') this.showFinal();
        else this.beginTurn(true);
      },
    });
    this.renderer.setOptions({ markers, solution, pendingMarker: null });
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
    title: string;
    subtitle?: string;
    rows?: { color: string; name: string; detail: string; points: string; highlight: boolean }[];
    actionLabel: string;
    onAction: () => void;
  }): void {
    const overlay = el('overlay');
    overlay.className = 'overlay';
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
