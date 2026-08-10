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

/** A public/data/basemap.json szerkezete. */
export interface Basemap {
  bbox: BBox;
  country: { rings: Ring[] };
  counties: NamedShape[];
  neighbours: NamedShape[];
  lakes: NamedShape[];
  rivers: NamedLines[];
}
