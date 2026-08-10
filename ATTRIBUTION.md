# Adatforrások

A `public/data` fájljai az alábbi nyilvános forrásokból készültek. A letöltést a
`scripts/fetch-raw.sh`, a feldolgozást a `scripts/build-data.mjs` végzi.

## Települések neve, jogállása, vármegyéje, lakónépessége

**IrszHnk** — Magyar irányítószámok és települések adatainak összerendelése
https://github.com/ferenci-tamas/IrszHnk

A KSH nyilvános helységnévtárából (Helységnévkönyv) épített adattábla. Ebből
származik a település hivatalos megnevezése, KSH-kódja, jogállása, vármegyéje és
a **lakónépesség**, ami a játék népességküszöbeit meghatározza.

## Települések koordinátái

**GeoNames** — https://www.geonames.org/ · licenc: CC BY 4.0

Két kivonaton keresztül:

- `all-the-cities` npm csomag (GeoNames belterületi pontok, MIT licencű
  csomagolás) — az elsődleges, pontosabb településközpontok
- **hu-localities** — https://github.com/tarsolya/hu-localities — a GeoNames
  irányítószám-adattára, tartalék koordinátaforrásként a kisebb falvakhoz

## Vármegyehatárok

**geoBoundaries** (HUN ADM1) — https://www.geoboundaries.org/ · licenc: CC BY 4.0
https://github.com/wmgeolab/geoBoundaries

Csak a határvonalak geometriáját használjuk; a fájl településszintű (ADM3)
névmezői sérült kódolásúak, ezért azokat nem vesszük át.

## Országhatár, tavak, folyók

**Natural Earth** — https://www.naturalearthdata.com/ · public domain

- `ne_10m_admin_0_countries` — Magyarország és a szomszédos országok körvonala
- `ne_10m_lakes`, `ne_10m_lakes_europe` — Balaton, Tisza-tó, Fertő
- `ne_10m_rivers_lake_centerlines`, `ne_10m_rivers_europe` — Duna, Tisza, Rába,
  Zala, Zagyva, Hernád, Körös és társaik

## Domborzat

**Mapzen Terrain Tiles** (terrarium PNG csempék, 8. zoom szint) — az AWS Open
Data Registry tárolja: https://registry.opendata.aws/terrain-tiles/

A csempék több nyilvános magasságmodellt fésülnek össze; Magyarország területén
a **NASA SRTM** (public domain) az alap. A források és licencek teljes listája:
https://github.com/tilezen/joerd/blob/master/docs/attribution.md
