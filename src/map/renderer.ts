import type { Basemap, LonLat, Ring } from '../types';
import { layoutLabels, type Box } from './labels';
import { createProjection, type Projection } from './projection';
import { RIVER_STYLE, riverTier, type RiverTier } from './rivers';
import { shadeTerrain } from './terrain';

/** Játékosszínek – a panelek és a tippjelölők ugyanezt használják. */
export const PLAYER_COLORS = ['#e6194b', '#1f6fe0', '#2e9e3e', '#e08c00'] as const;

export interface Marker {
  point: LonLat;
  color: string;
  /** Felfedéskor a tipp és a megoldás közti távolság, a vonal mellé írva. */
  label?: string;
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
  lake: '#2f77a8',
  land: '#eef3e6',
  neighbour: '#e3e6e0',
  countyLine: '#8d9a86',
  countryLine: '#4a5a46',
  capitalLine: '#b5541f',
  solution: '#111827',
};

/** Tű- és csillagméretek; a távolság-buborékok ezekből számolják, mit kerüljenek ki. */
const PIN_RADIUS = 14;
const PIN_RADIUS_PENDING = 17;
const PIN_TIP_DISTANCE_FACTOR = 2.3; // a tű hegyének távolsága a gömb középpontjától, a sugár többszöröseként
const SOLUTION_OUTER = 28;
const SOLUTION_INNER = 11.8;

const LABEL_FONT = 'bold 22px system-ui, sans-serif';
const LABEL_HEIGHT = 32;
const LABEL_PADDING_X = 12;
const LABEL_CORNER_RADIUS = 16;
const LABEL_STROKE_WIDTH = 3;

/** Egy tű befoglaló doboza: a hegye a koordinátán ül, a gömbje fölé nyúlik. */
function pinBoundingBox(x: number, y: number, r: number): Box {
  const height = r * (PIN_TIP_DISTANCE_FACTOR + 1);
  return { x, y: y - height / 2, width: r * 2, height };
}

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

/** A folyók fokozat szerint szétválogatva, hogy rajzoláskor fokozatonként egyszer kelljen stílust váltani. */
function groupRiversByTier(basemap: Basemap): Record<RiverTier, Ring[]> {
  const grouped: Record<RiverTier, Ring[]> = { fo: [], nagy: [], kicsi: [] };
  for (const river of basemap.rivers) {
    grouped[riverTier(river)].push(...river.lines);
  }
  return grouped;
}

export class MapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly basemap: Basemap;
  /** A domborzat kész képe rácsfelbontásban; a vászonra nagyítva kerül. */
  private readonly terrain: HTMLCanvasElement | null;
  /** Folyók vastagsági fokozat szerint csoportosítva, egyszer kiszámolva. */
  private readonly riversByTier: Record<RiverTier, Ring[]>;
  private projection: Projection;
  private options: RenderOptions = {};

  constructor(canvas: HTMLCanvasElement, basemap: Basemap) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Nem sikerült 2D rajzoló környezetet nyitni');
    this.canvas = canvas;
    this.ctx = ctx;
    this.basemap = basemap;
    this.terrain = createTerrainImage(basemap);
    this.riversByTier = groupRiversByTier(basemap);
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

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.drawRivers();

    for (const lake of this.basemap.lakes) {
      this.fillRings(lake.rings, COLORS.lake);
    }

    ctx.strokeStyle = COLORS.capitalLine;
    ctx.lineWidth = 2;
    this.strokeRings(this.basemap.capital.rings);

    ctx.strokeStyle = COLORS.countryLine;
    ctx.lineWidth = 2.2;
    this.strokeRings(this.basemap.country.rings);

    const solution = this.options.solution ?? null;
    const markers = this.options.markers ?? [];
    for (const marker of markers) {
      this.drawGuessLine(marker, solution);
    }
    if (solution) this.drawSolution(solution);
    for (const marker of markers) {
      this.drawPin(marker.point, marker.color);
    }
    if (this.options.pendingMarker) {
      this.drawPin(this.options.pendingMarker.point, this.options.pendingMarker.color, true);
    }
    if (solution) this.drawDistanceLabels(markers, solution);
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

  /**
   * A folyók vékonytól a vastag felé rajzolódnak (`kicsi` → `nagy` → `fo`),
   * hogy a Duna és a Tisza a mellékfolyók fölé kerüljön a torkolatoknál.
   */
  private drawRivers(): void {
    const { ctx } = this;
    for (const tier of ['kicsi', 'nagy', 'fo'] as const) {
      const style = RIVER_STYLE[tier];
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.width;
      for (const line of this.riversByTier[tier]) this.strokePath(line, false);
    }
  }

  private drawGuessLine(marker: Marker, solution: LonLat | null): void {
    if (!solution) return;
    const { ctx } = this;
    const { x, y } = this.projection.toScreen(marker.point);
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

  private drawPin(point: LonLat, color: string, pending = false): void {
    const { ctx } = this;
    const { x, y } = this.projection.toScreen(point);
    ctx.save();
    ctx.globalAlpha = pending ? 0.85 : 1;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    this.tracePin(x, y, pending ? PIN_RADIUS_PENDING : PIN_RADIUS);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Klasszikus térképes tű alakja: a hegye pontosan a koordinátán ül, a
   * gömbje fölé nyúlik. A `r` a gömb sugara; a többi arány ebből számolt
   * geometria, hogy a tű teste érintőlegesen csatlakozzon a gömbhöz.
   */
  private tracePin(tipX: number, tipY: number, r: number): void {
    const { ctx } = this;
    const d = r * PIN_TIP_DISTANCE_FACTOR; // hegy távolsága a gömb középpontjától
    const alpha = Math.asin(r / d);
    const angleRight = alpha;
    const angleLeft = Math.PI - alpha;
    const centerX = tipX;
    const centerY = tipY - d;
    const right = {
      x: centerX + r * Math.cos(angleRight),
      y: centerY + r * Math.sin(angleRight),
    };

    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(right.x, right.y);
    ctx.arc(centerX, centerY, r, angleRight, angleLeft, true);
    ctx.lineTo(tipX, tipY);
    ctx.closePath();
  }

  /**
   * A távolságfeliratok a tipp–megoldás vonalak felezőpontjára kerülnek,
   * buborékban. Ha két játékos tippje közel esik egymáshoz, a felezőpontjaik
   * is közel kerülnek, és a buborékok egymásra vagy a tűkre/csillagra
   * csúsznának – ezért a `layoutLabels` szétnyomja, illetve elkerülteti őket.
   */
  private drawDistanceLabels(markers: Marker[], solution: LonLat): void {
    const { ctx } = this;
    ctx.font = LABEL_FONT;
    const target = this.projection.toScreen(solution);

    const withLabel = markers.filter((marker): marker is Marker & { label: string } => !!marker.label);
    const preferred: Box[] = withLabel.map((marker) => {
      const { x, y } = this.projection.toScreen(marker.point);
      const width = ctx.measureText(marker.label).width + LABEL_PADDING_X * 2;
      return { x: (x + target.x) / 2, y: (y + target.y) / 2, width, height: LABEL_HEIGHT };
    });

    const obstacles: Box[] = markers.map((marker) => {
      const { x, y } = this.projection.toScreen(marker.point);
      return pinBoundingBox(x, y, PIN_RADIUS);
    });
    obstacles.push({ x: target.x, y: target.y, width: SOLUTION_OUTER * 2, height: SOLUTION_OUTER * 2 });

    const bounds = { width: this.projection.width, height: this.projection.height };
    const placed = layoutLabels(preferred, obstacles, bounds);

    withLabel.forEach((marker, i) => {
      const box = placed[i];
      this.drawDistanceLabel(box.x, box.y, box.width, marker.color, marker.label);
    });
  }

  private drawDistanceLabel(midX: number, midY: number, width: number, color: string, text: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.font = LABEL_FONT;

    ctx.beginPath();
    ctx.roundRect(midX - width / 2, midY - LABEL_HEIGHT / 2, width, LABEL_HEIGHT, LABEL_CORNER_RADIUS);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = LABEL_STROKE_WIDTH;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, midX, midY + 0.5);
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
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? SOLUTION_OUTER : SOLUTION_INNER;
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
