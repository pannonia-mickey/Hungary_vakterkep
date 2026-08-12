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
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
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

  // Budapest az OSM közigazgatási határ-relációjából jön (lásd fetch-raw.sh),
  // mert a vármegyehatár-réteg nem sorolja fel önálló egységként.
  const capital = {
    name: 'Budapest',
    rings: outerRings(readJSON('hun-budapest.json')[0].geojson, 3),
  };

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
    capital,
    neighbours,
    lakes,
    rivers,
  };
}

// ------------------------------------------------------------------- domborzat

/** A domborzati rács sormérete; az oszlopszám a bbox oldalarányából jön. */
const TERRAIN_ROWS = 256;
/**
 * A magasság 8 bitre kvantálva utazik, ebben a tartományban. A rács a bboxot
 * fedi, de a térképen csak az ország belseje látszik, ezért a magyar
 * szélsőértékekhez igazítjuk (Kékes 1014 m); a külföldi hegyek belesimulnak
 * a felső határba.
 */
const ELEV_MIN = 60;
const ELEV_MAX = 1060;

/**
 * Minimális PNG olvasó: 8 bites, nem interlace-elt képek (a terrarium csempék
 * ilyenek). Csak a méret és a nyers képpontok kellenek, ezért nem hozunk be
 * külső csomagot.
 */
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Nem PNG fájl');
  let header = null;
  const chunks = [];
  for (let pos = 8; pos + 8 <= buf.length; ) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        depth: data[8],
        colorType: data[9],
        interlace: data[12],
      };
    } else if (type === 'IDAT') {
      chunks.push(data);
    } else if (type === 'IEND') break;
    pos += length + 12; // hossz + típus + adat + CRC
  }

  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[header?.colorType];
  if (!header || !channels || header.depth !== 8 || header.interlace !== 0) {
    throw new Error('Csak 8 bites, nem interlace-elt PNG olvasható');
  }

  const { width, height } = header;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(chunks));
  const out = Buffer.alloc(stride * height);

  // Soronkénti szűrők visszafejtése (PNG spec, 9. fejezet).
  for (let y = 0, src = 0; y < height; y++) {
    const filter = raw[src++];
    const line = raw.subarray(src, src + stride);
    src += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels] : 0; // bal
      const b = prev ? prev[i] : 0; // fenti
      const c = prev && i >= channels ? prev[i - channels] : 0; // bal fenti
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) {
        throw new Error(`Ismeretlen PNG sorszűrő: ${filter}`);
      }
      cur[i] = v & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

/**
 * A data/raw/dem csempéiből egyetlen magasságmodell-mozaik. A terrarium
 * kódolás: magasság = R * 256 + G + B / 256 − 32768 méter.
 */
function readDem() {
  const dir = join(RAW, 'dem');
  const files = readdirSync(dir).filter((f) => f.endsWith('.png'));
  if (!files.length) throw new Error('Nincs domborzati csempe a data/raw/dem mappában');

  const tiles = files.map((file) => {
    const [zoom, x, y] = file.replace('.png', '').split('_').map(Number);
    return { file, zoom, x, y };
  });
  const zoom = tiles[0].zoom;
  if (tiles.some((t) => t.zoom !== zoom)) throw new Error('Vegyes zoom szintű csempék');

  const minX = Math.min(...tiles.map((t) => t.x));
  const minY = Math.min(...tiles.map((t) => t.y));
  const cols = Math.max(...tiles.map((t) => t.x)) - minX + 1;
  const rows = Math.max(...tiles.map((t) => t.y)) - minY + 1;

  const TILE = 256;
  const width = cols * TILE;
  const height = rows * TILE;
  const elevation = new Float32Array(width * height);

  for (const tile of tiles) {
    const img = decodePng(readFileSync(join(dir, tile.file)));
    if (img.width !== TILE || img.height !== TILE) {
      throw new Error(`Váratlan csempeméret: ${tile.file}`);
    }
    const ox = (tile.x - minX) * TILE;
    const oy = (tile.y - minY) * TILE;
    for (let j = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++) {
        const s = (j * TILE + i) * img.channels;
        elevation[(oy + j) * width + ox + i] =
          img.data[s] * 256 + img.data[s + 1] + img.data[s + 2] / 256 - 32768;
      }
    }
  }

  // Web-Mercator csempekoordináták → mozaikon belüli képpont.
  const world = 2 ** zoom * TILE;
  return {
    width,
    height,
    elevation,
    xAt: (lon) => ((lon + 180) / 360) * world - minX * TILE,
    yAt: (lat) => {
      const r = lat * (Math.PI / 180);
      return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * world - minY * TILE;
    },
  };
}

/**
 * A mozaikot a bboxra feszített, egyenletes fok-osztású rácsra mintázza. Egy
 * rácscella nagyjából 1,2 km, azaz több forrásképpontot fed – ezeket átlagoljuk,
 * így a lekicsinyítés nem szemcsés.
 */
function buildTerrain() {
  const dem = readDem();
  const midLat = (BBOX.minLat + BBOX.maxLat) / 2;
  const spanLon = (BBOX.maxLon - BBOX.minLon) * Math.cos(midLat * (Math.PI / 180));
  const spanLat = BBOX.maxLat - BBOX.minLat;
  const rows = TERRAIN_ROWS;
  const cols = Math.round((rows * spanLon) / spanLat);

  const data = Buffer.alloc(cols * rows);
  let min = Infinity;
  let max = -Infinity;

  for (let row = 0; row < rows; row++) {
    const latTop = BBOX.maxLat - (row / rows) * spanLat;
    const latBottom = BBOX.maxLat - ((row + 1) / rows) * spanLat;
    const y0 = Math.max(0, Math.floor(dem.yAt(latTop)));
    const y1 = Math.min(dem.height - 1, Math.max(y0, Math.ceil(dem.yAt(latBottom)) - 1));

    for (let col = 0; col < cols; col++) {
      const lonLeft = BBOX.minLon + (col / cols) * (BBOX.maxLon - BBOX.minLon);
      const lonRight = BBOX.minLon + ((col + 1) / cols) * (BBOX.maxLon - BBOX.minLon);
      const x0 = Math.max(0, Math.floor(dem.xAt(lonLeft)));
      const x1 = Math.min(dem.width - 1, Math.max(x0, Math.ceil(dem.xAt(lonRight)) - 1));

      let sum = 0;
      let count = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          sum += dem.elevation[y * dem.width + x];
          count++;
        }
      }
      const meters = sum / count;
      min = Math.min(min, meters);
      max = Math.max(max, meters);
      const t = (meters - ELEV_MIN) / (ELEV_MAX - ELEV_MIN);
      data[row * cols + col] = Math.max(0, Math.min(255, Math.round(t * 255)));
    }
  }

  return {
    grid: { cols, rows, minElev: ELEV_MIN, maxElev: ELEV_MAX, data: data.toString('base64') },
    stats: { min, max },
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
console.log(
  `  ${basemap.counties.length} vármegye, ${basemap.lakes.length} tó, ` +
    `${basemap.rivers.length} folyó, ${basemap.neighbours.length} szomszéd`,
);

console.log('Domborzat…');
const terrain = buildTerrain();
basemap.terrain = terrain.grid;
console.log(
  `  ${terrain.grid.cols}×${terrain.grid.rows} rács, ` +
    `${Math.round(terrain.stats.min)}–${Math.round(terrain.stats.max)} m a bboxban`,
);

writeFileSync(join(OUT, 'basemap.json'), JSON.stringify(basemap));
