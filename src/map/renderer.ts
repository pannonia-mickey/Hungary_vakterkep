import type { Basemap, LonLat, Ring } from '../types';
import { createProjection, type Projection } from './projection';
import { shadeTerrain } from './terrain';

/** Játékosszínek – a panelek és a tippjelölők ugyanezt használják. */
export const PLAYER_COLORS = ['#e6194b', '#1f6fe0', '#2e9e3e', '#e08c00'] as const;

export interface Marker {
  point: LonLat;
  color: string;
  label: string;
}

export interface RenderOptions {
  /** Az aktuális játékos még nem véglegesített tippje. */
  pendingMarker?: Marker | null;
  /** Felfedéskor látható tippek. */
  markers?: Marker[];
  /** A keresett település valódi helye (csak felfedéskor). */
  solution?: LonLat | null;
}

const COLORS = {
  water: '#a8d5e8',
  land: '#eef3e6',
  neighbour: '#e3e6e0',
  countyLine: '#8d9a86',
  countryLine: '#4a5a46',
  river: '#7fb8d4',
  solution: '#111827',
};

/**
 * A domborzati rácsból egyszer, indításkor készül kép. Rácsfelbontásban marad
 * (~400 × 256), a vászonra a böngésző nagyítja fel simítva.
 */
function createTerrainImage(basemap: Basemap): HTMLCanvasElement | null {
  const grid = basemap.terrain;
  if (!grid) return null;

  const canvas = document.createElement('canvas');
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const image = ctx.createImageData(grid.cols, grid.rows);
  image.data.set(shadeTerrain(grid, basemap.bbox));
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export class MapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly basemap: Basemap;
  /** A domborzat kész képe rácsfelbontásban; a vászonra nagyítva kerül. */
  private readonly terrain: HTMLCanvasElement | null;
  private projection: Projection;
  private options: RenderOptions = {};

  constructor(canvas: HTMLCanvasElement, basemap: Basemap) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Nem sikerült 2D rajzoló környezetet nyitni');
    this.canvas = canvas;
    this.ctx = ctx;
    this.basemap = basemap;
    this.terrain = createTerrainImage(basemap);
    this.projection = createProjection(basemap.bbox, 1, 1);
  }

  /** A vászon méretének követése, retina-felbontással. */
  resize(cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.projection = createProjection(this.basemap.bbox, cssWidth, cssHeight, 8);
    this.draw();
  }

  get view(): Projection {
    return this.projection;
  }

  setOptions(options: RenderOptions): void {
    this.options = options;
    this.draw();
  }

  /** Vászonkoordináta → földrajzi koordináta (koppintás visszafejtése). */
  pointAt(clientX: number, clientY: number): LonLat {
    const rect = this.canvas.getBoundingClientRect();
    return this.projection.toLonLat(clientX - rect.left, clientY - rect.top);
  }

  draw(): void {
    const { ctx, projection: proj } = this;
    ctx.clearRect(0, 0, proj.width, proj.height);

    ctx.fillStyle = COLORS.water;
    ctx.fillRect(0, 0, proj.width, proj.height);

    for (const shape of this.basemap.neighbours) {
      this.fillRings(shape.rings, COLORS.neighbour);
    }

    this.fillRings(this.basemap.country.rings, COLORS.land);
    this.drawTerrain();

    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.countyLine;
    for (const county of this.basemap.counties) {
      this.strokeRings(county.rings);
    }

    ctx.strokeStyle = COLORS.river;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const river of this.basemap.rivers) {
      for (const line of river.lines) this.strokePath(line, false);
    }

    for (const lake of this.basemap.lakes) {
      this.fillRings(lake.rings, COLORS.water);
    }

    ctx.strokeStyle = COLORS.countryLine;
    ctx.lineWidth = 2.2;
    this.strokeRings(this.basemap.country.rings);

    for (const marker of this.options.markers ?? []) {
      this.drawGuess(marker, this.options.solution ?? null);
    }
    if (this.options.solution) this.drawSolution(this.options.solution);
    if (this.options.pendingMarker) this.drawGuess(this.options.pendingMarker, null, true);
  }

  // ------------------------------------------------------------- rajzoló segédek

  /**
   * A domborzat az ország belsejére vágva. A rács a bboxot fedi, a vetület
   * pedig épp a bboxot feszíti ki a `rect` téglalapra, ezért a kész kép
   * egyszerűen ráskálázható.
   */
  private drawTerrain(): void {
    if (!this.terrain) return;
    const { ctx } = this;
    const { rect } = this.projection;

    ctx.save();
    ctx.beginPath();
    for (const ring of this.basemap.country.rings) this.addRing(ring);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrain, rect.x, rect.y, rect.width, rect.height);
    ctx.restore();
  }

  /** Egy gyűrű hozzáadása a már megnyitott útvonalhoz. */
  private addRing(ring: Ring, close = true): void {
    const { ctx, projection: proj } = this;
    ring.forEach(([lon, lat], i) => {
      const { x, y } = proj.toScreen({ lon, lat });
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (close) ctx.closePath();
  }

  private tracePath(ring: Ring, close: boolean): void {
    this.ctx.beginPath();
    this.addRing(ring, close);
  }

  private fillRings(rings: Ring[], color: string): void {
    this.ctx.fillStyle = color;
    for (const ring of rings) {
      this.tracePath(ring, true);
      this.ctx.fill();
    }
  }

  private strokeRings(rings: Ring[]): void {
    for (const ring of rings) {
      this.tracePath(ring, true);
      this.ctx.stroke();
    }
  }

  private strokePath(ring: Ring, close: boolean): void {
    this.tracePath(ring, close);
    this.ctx.stroke();
  }

  private drawGuess(marker: Marker, solution: LonLat | null, pending = false): void {
    const { ctx } = this;
    const { x, y } = this.projection.toScreen(marker.point);

    if (solution) {
      const target = this.projection.toScreen(solution);
      ctx.save();
      ctx.strokeStyle = marker.color;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, pending ? 11 : 9, 0, Math.PI * 2);
    ctx.fillStyle = marker.color;
    ctx.globalAlpha = pending ? 0.85 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(marker.label, x, y + 0.5);
    ctx.restore();
  }

  private drawSolution(point: LonLat): void {
    const { ctx } = this;
    const { x, y } = this.projection.toScreen(point);
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = COLORS.solution;
    ctx.lineWidth = 3;

    ctx.beginPath();
    const outer = 13;
    const inner = 5.5;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}
