#!/usr/bin/env node
/**
 * Nyers forrásadatokból (data/raw) előállítja a játék által betöltött
 * kompakt JSON fájlokat a public/data mappába.
 *
 *   node scripts/build-data.mjs
 *
 * A letöltéshez lásd scripts/fetch-raw.sh. A generált fájlok verziókövetettek,
 * így a játék forrásadatok nélkül is buildelhető.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const OUT = join(ROOT, 'public', 'data');

/** Magyarország befoglaló téglalapja (lon/lat), kis ráhagyással. */
const BBOX = { minLon: 15.9, maxLon: 23.1, minLat: 45.6, maxLat: 48.7 };

const readJSON = (f) => JSON.parse(readFileSync(join(RAW, f), 'utf8'));
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// ---------------------------------------------------------------- települések

/**
 * KSH helységnévtár (IrszHnk.csv): hivatalos név, jogállás, vármegye, lakónépesség.
 * Egy településhez több irányítószám tartozhat, a "Településrész" sorok nem
 * önálló települések, ezért kimaradnak.
 */
function readKsh() {
  const text = readFileSync(join(RAW, 'IrszHnk.csv'), 'utf8').replace(/^﻿/, '');
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(';');
  const col = (name) => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(`Hiányzó oszlop: ${name}`);
    return i;
  };
  const C = {
    name: col('Helység.megnevezése'),
    zip: col('IRSZ'),
    part: col('Településrész'),
    ksh: col('Helység.KSH.kódja'),
    status: col('Helység.jogállása'),
    county: col('Vármegye.megnevezése'),
    pop: col('Lakó.népesség'),
  };

  const byKshCode = new Map();
  for (const line of lines.slice(1)) {
    const f = line.split(';');
    if (f[C.part]) continue;
    const code = f[C.ksh];
    if (!byKshCode.has(code)) {
      byKshCode.set(code, {
        name: f[C.name],
        county: f[C.county],
        status: f[C.status],
        population: Number(f[C.pop]) || 0,
        zips: new Set(),
      });
    }
    byKshCode.get(code).zips.add(f[C.zip]);
  }
  return [...byKshCode.values()];
}

/**
 * GeoNames belterületi pontok (all-the-cities kivonat). Ezek a tényleges
 * településközpontok, ezért ez az elsődleges koordinátaforrás.
 */
function readPlacePoints() {
  const map = new Map();
  for (const c of readJSON('hu-cities.json')) {
    const [lon, lat] = c.loc.coordinates;
    // Több azonos nevű találat esetén a népesebb nyer.
    const prev = map.get(c.name);
    if (!prev || c.population > prev.population) {
      map.set(c.name, { lat, lon, population: c.population });
    }
  }
  return map;
}

/**
 * GeoNames irányítószám-táblázat: tartalék koordinátaforrás a kisebb
 * falvakhoz. Soronként 11 mező, a szélesség a 9., a hosszúság a 10.
 */
function readPostalPoints() {
  const byName = new Map();
  const byZip = new Map();
  for (const line of readFileSync(join(RAW, 'hu-geonames.txt'), 'utf8').trim().split(/\r?\n/)) {
    const f = line.split('\t');
    const [zip, name] = [f[1], f[2]];
    const lat = Number(f[8]);
    const lon = Number(f[9]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push([lat, lon]);
    if (!byZip.has(zip)) byZip.set(zip, []);
    byZip.get(zip).push([lat, lon]);
  }
  return { byName, byZip };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};
const medianPoint = (pts) => ({
  lat: median(pts.map((p) => p[0])),
  lon: median(pts.map((p) => p[1])),
});

function buildSettlements() {
  const ksh = readKsh();
  const places = readPlacePoints();
  const postal = readPostalPoints();

  /** Budapest kerületei egyetlen találgatható célpontként szerepelnek. */
  const districts = ksh.filter((s) => s.status === 'fővárosi kerület');
  const rest = ksh.filter((s) => s.status !== 'fővárosi kerület');
  const budapest = {
    name: 'Budapest',
    county: 'Budapest',
    status: 'főváros',
    population: districts.reduce((sum, d) => sum + d.population, 0),
    zips: new Set(['1011']),
  };

  const out = [];
  const missing = [];
  for (const s of [budapest, ...rest]) {
    const hit =
      places.get(s.name) ??
      (postal.byName.has(s.name) ? medianPoint(postal.byName.get(s.name)) : null) ??
      (() => {
        const zip = [...s.zips].find((z) => postal.byZip.has(z));
        return zip ? medianPoint(postal.byZip.get(zip)) : null;
      })();

    if (!hit) {
      missing.push(s.name);
      continue;
    }
    out.push({
      n: s.name,
      p: s.population,
      la: round(hit.lat, 4),
      lo: round(hit.lon, 4),
      m: s.county,
      t: s.status,
    });
  }

  if (missing.length) {
    console.warn(`  ! koordináta nélkül kimaradt ${missing.length}: ${missing.join(', ')}`);
  }
  out.sort((a, b) => b.p - a.p);
  return out;
}

// ------------------------------------------------------------------ alaptérkép

/** Egymást követő azonos pontok kidobása a kerekítés után. */
function simplifyRing(ring, digits) {
  const out = [];
  for (const [lon, lat] of ring) {
    const p = [round(lon, digits), round(lat, digits)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  if (out.length > 2) {
    const [a, b] = [out[0], out[out.length - 1]];
    if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1]]);
  }
  return out;
}

/** Poligon / MultiPolygon → külső gyűrűk listája (a lyukakat elhagyjuk). */
function outerRings(geometry, digits) {
  const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  return polygons
    .map((poly) => simplifyRing(poly[0], digits))
    .filter((ring) => ring.length >= 4);
}

const inBbox = ([lon, lat]) =>
  lon >= BBOX.minLon && lon <= BBOX.maxLon && lat >= BBOX.minLat && lat <= BBOX.maxLat;

/** Vonalláncok a befoglaló téglalapra vágva, hogy a folyók ne lógjanak ki. */
function clipLine(coords, digits) {
  const parts = [];
  let cur = [];
  for (const c of coords) {
    if (inBbox(c)) {
      cur.push([round(c[0], digits), round(c[1], digits)]);
    } else if (cur.length) {
      parts.push(cur);
      cur = [];
    }
  }
  if (cur.length) parts.push(cur);
  return parts.filter((p) => p.length >= 2);
}

function buildBasemap() {
  const countries = readJSON('ne_countries.geojson');
  const hungary = countries.features.find((f) => f.properties.ADM0_A3 === 'HUN');
  if (!hungary) throw new Error('Nem található Magyarország a ne_countries.geojson-ban');

  const counties = readJSON('hun-adm1.geojson').features.map((f) => ({
    name: f.properties.shapeName,
    rings: outerRings(f.geometry, 3),
  }));

  // Szomszédos országok körvonala halvány háttérnek.
  const neighbours = countries.features
    .filter((f) => f.properties.ADM0_A3 !== 'HUN')
    .map((f) => ({ name: f.properties.NAME, rings: outerRings(f.geometry, 2) }))
    .map((c) => ({ ...c, rings: c.rings.filter((r) => r.some(inBbox)) }))
    .filter((c) => c.rings.length);

  // A világméretű Natural Earth réteg csak a Balatont ismeri, a Tisza-tó és a
  // Fertő az európai kiegészítő rétegben van.
  const lakeFeatures = [
    ...readJSON('ne_lakes.geojson').features,
    ...readJSON('ne_lakes_europe.geojson').features,
  ];
  const lakes = lakeFeatures
    .map((f) => ({
      name: f.properties.name ?? '',
      rings: outerRings(f.geometry, 3).filter((r) => r.some(inBbox)),
    }))
    .filter((l) => l.rings.length);

  const riverFeatures = [
    ...readJSON('ne_rivers.geojson').features,
    ...readJSON('ne_rivers_europe.geojson').features,
  ];
  const rivers = riverFeatures
    .flatMap((f) => {
      const geoms =
        f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
      const lines = geoms.flatMap((g) => clipLine(g, 3));
      return lines.length ? [{ name: f.properties.name ?? '', lines }] : [];
    });

  return {
    bbox: BBOX,
    country: { rings: outerRings(hungary.geometry, 3) },
    counties,
    neighbours,
    lakes,
    rivers,
  };
}

// ------------------------------------------------------------------------ main

mkdirSync(OUT, { recursive: true });

console.log('Települések…');
const settlements = buildSettlements();
writeFileSync(join(OUT, 'settlements.json'), JSON.stringify(settlements));
console.log(`  ${settlements.length} település`);
for (const t of [0, 3000, 8000, 15000]) {
  console.log(`  ≥ ${t}: ${settlements.filter((s) => s.p >= t).length}`);
}

console.log('Alaptérkép…');
const basemap = buildBasemap();
writeFileSync(join(OUT, 'basemap.json'), JSON.stringify(basemap));
console.log(
  `  ${basemap.counties.length} vármegye, ${basemap.lakes.length} tó, ` +
    `${basemap.rivers.length} folyó, ${basemap.neighbours.length} szomszéd`,
);
