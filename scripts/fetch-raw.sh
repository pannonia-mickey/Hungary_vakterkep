#!/usr/bin/env bash
#
# Letölti a data/raw mappába azokat a nyers forrásokat, amelyekből a
# scripts/build-data.mjs előállítja a játék adatfájljait.
#
# A data/raw nincs verziókövetve (~33 MB), a belőle generált public/data igen,
# ezért ez a szkript csak akkor kell, ha frissíteni akarod az adatokat.
#
#   bash scripts/fetch-raw.sh && node scripts/build-data.mjs
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAW="$ROOT/data/raw"
mkdir -p "$RAW"

NE="https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson"
# A geoBoundaries fájljai Git LFS-ben vannak, ezért a media hosztról jönnek.
GB="https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/main/releaseData/gbOpen/HUN"

fetch() {
  echo "  → $2"
  curl -fsSL --retry 3 --max-time 300 -o "$RAW/$2" "$1"
}

echo "KSH helységnévtár (név, jogállás, vármegye, lakónépesség)…"
fetch "https://raw.githubusercontent.com/ferenci-tamas/IrszHnk/master/IrszHnk.csv" "IrszHnk.csv"

echo "GeoNames irányítószám-koordináták…"
fetch "https://raw.githubusercontent.com/tarsolya/hu-localities/master/hu.geonames.org.txt" "hu-geonames.txt"

echo "Vármegyehatárok…"
fetch "$GB/ADM1/geoBoundaries-HUN-ADM1_simplified.geojson" "hun-adm1.geojson"

echo "Budapest közigazgatási határa…"
# A vármegyehatár-réteg nem tartalmazza Budapestet külön egységként (a kerületek
# külön ADM2 elemek), ezért ez OSM-ből jön, rögzített relation id-vel (R37244),
# hogy a fájl mindig ugyanazt a határvonalat adja vissza. A Nominatim
# használati szabályzata megköveteli az azonosító User-Agentet.
curl -fsSL --retry 3 --max-time 60 \
  -H "User-Agent: vakterkep-dev/1.0 (one-off data fetch)" \
  -o "$RAW/hun-budapest.json" \
  "https://nominatim.openstreetmap.org/lookup?osm_ids=R37244&polygon_geojson=1&format=jsonv2"

echo "Országhatárok, tavak, folyók (Natural Earth)…"
fetch "$NE/ne_10m_admin_0_countries.geojson" "ne_countries.geojson"
fetch "$NE/ne_10m_lakes.geojson" "ne_lakes.geojson"
fetch "$NE/ne_10m_lakes_europe.geojson" "ne_lakes_europe.geojson"
fetch "$NE/ne_10m_rivers_lake_centerlines.geojson" "ne_rivers.geojson"
fetch "$NE/ne_10m_rivers_europe.geojson" "ne_rivers_europe.geojson"

echo "Domborzat (Mapzen Terrain Tiles, terrarium PNG csempék)…"
# A 8. zoom szinten ~400 m/pixel, a bbox 6×4 csempével lefedhető. A csempék
# koordinátáit a scripts/build-data.mjs olvassa vissza a fájlnévből.
mkdir -p "$RAW/dem"
for x in 139 140 141 142 143 144; do
  for y in 88 89 90 91; do
    echo "  → dem/8_${x}_${y}.png"
    curl -fsSL --retry 3 --max-time 300 \
      -o "$RAW/dem/8_${x}_${y}.png" \
      "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/8/${x}/${y}.png"
  done
done

echo "GeoNames belterületi pontok (all-the-cities npm csomagból)…"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
(
  cd "$TMP"
  npm pack all-the-cities@3.1.0 --silent >/dev/null
  tar xzf all-the-cities-3.1.0.tgz
  cd package
  npm install pbf --silent --no-save >/dev/null
  node -e "
    const cities = require('./index.js');
    const hu = cities.filter((c) => c.country === 'HU');
    require('fs').writeFileSync(process.argv[1], JSON.stringify(hu));
    console.error('  → hu-cities.json (' + hu.length + ' pont)');
  " "$RAW/hu-cities.json"
)

echo
echo "Kész. Következő lépés: node scripts/build-data.mjs"
