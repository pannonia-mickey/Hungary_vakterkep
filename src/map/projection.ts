import type { BBox, LonLat } from '../types';

/**
 * Ekvidisztáns hengervetület a bbox középső szélességére korrigálva. Magyarország
 * ~3 fok széles sávjában a torzítás elhanyagolható, cserébe a vetítés oda-vissza
 * zárt alakban számolható, ami a koppintás visszafejtéséhez kell.
 */
export interface Projection {
  /** Vászonméret, amire a vetület illeszkedik (CSS pixel). */
  readonly width: number;
  readonly height: number;
  /** A térkép ténylegesen kirajzolt területe a vásznon belül. */
  readonly rect: { x: number; y: number; width: number; height: number };
  toScreen(p: LonLat): { x: number; y: number };
  toLonLat(x: number, y: number): LonLat;
  /** Egy képernyőpixel hossza kilométerben – a találat sugarának skálázásához. */
  readonly kmPerPixel: number;
}

const EARTH_RADIUS_KM = 6371;
const DEG = Math.PI / 180;

export function createProjection(
  bbox: BBox,
  width: number,
  height: number,
  padding = 0,
): Projection {
  const midLat = (bbox.minLat + bbox.maxLat) / 2;
  const lonScale = Math.cos(midLat * DEG);

  // A bbox mérete "kiegyenesített" fokban, hogy a képarány valósághű legyen.
  const spanX = (bbox.maxLon - bbox.minLon) * lonScale;
  const spanY = bbox.maxLat - bbox.minLat;

  const availW = Math.max(1, width - 2 * padding);
  const availH = Math.max(1, height - 2 * padding);
  const scale = Math.min(availW / spanX, availH / spanY);

  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const originX = padding + (availW - drawW) / 2;
  const originY = padding + (availH - drawH) / 2;

  return {
    width,
    height,
    rect: { x: originX, y: originY, width: drawW, height: drawH },
    kmPerPixel: (EARTH_RADIUS_KM * DEG) / scale,
    toScreen({ lon, lat }) {
      return {
        x: originX + (lon - bbox.minLon) * lonScale * scale,
        y: originY + (bbox.maxLat - lat) * scale,
      };
    },
    toLonLat(x, y) {
      return {
        lon: bbox.minLon + (x - originX) / (lonScale * scale),
        lat: bbox.maxLat - (y - originY) / scale,
      };
    },
  };
}

/** Nagykörív-távolság kilométerben. */
export function distanceKm(a: LonLat, b: LonLat): number {
  const dLat = (b.lat - a.lat) * DEG;
  const dLon = (b.lon - a.lon) * DEG;
  const lat1 = a.lat * DEG;
  const lat2 = b.lat * DEG;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
