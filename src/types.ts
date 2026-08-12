/** Egy pont a térképen, fok alapú WGS84 koordinátákkal. */
export interface LonLat {
  lon: number;
  lat: number;
}

export interface BBox {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

/** A public/data/settlements.json egy eleme (rövid kulcsok a fájlméret miatt). */
export interface Settlement {
  /** Helység megnevezése */
  n: string;
  /** Lakónépesség */
  p: number;
  /** Szélesség */
  la: number;
  /** Hosszúság */
  lo: number;
  /** Vármegye */
  m: string;
  /** Jogállás (város, község, …) */
  t: string;
}

export type Ring = [number, number][];

export interface NamedShape {
  name: string;
  rings: Ring[];
}

export interface NamedLines {
  name: string;
  lines: Ring[];
}

/**
 * Domborzat: a bboxra feszített, egyenletes fok-osztású magasságrács. A cellák
 * 8 bitre kvantált értékek base64-ben, sorfolytonosan, észak-nyugatról indulva.
 */
export interface TerrainGrid {
  /** Oszlopok (nyugat → kelet) */
  cols: number;
  /** Sorok (észak → dél) */
  rows: number;
  /** A 0 bájthoz tartozó magasság méterben */
  minElev: number;
  /** A 255 bájthoz tartozó magasság méterben */
  maxElev: number;
  /** cols × rows bájt base64-ben */
  data: string;
}

/** A public/data/basemap.json szerkezete. */
export interface Basemap {
  bbox: BBox;
  country: { rings: Ring[] };
  counties: NamedShape[];
  /** Budapest közigazgatási határa, a vármegyehatároktól külön kiemelve rajzolva. */
  capital: NamedShape;
  neighbours: NamedShape[];
  lakes: NamedShape[];
  rivers: NamedLines[];
  terrain: TerrainGrid;
}
