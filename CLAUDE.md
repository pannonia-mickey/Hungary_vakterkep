# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Mi ez

Vaktérkép-játék 1–4 játékosnak: a program kisorsol egy magyarországi települést,
a játékosok egy feliratok nélküli térképen tippelik meg a helyét. Egyetlen
készüléken, felváltva megy. A felület magyar nyelvű — **a kód kommentjei, a
commit üzenetek és a felhasználói szövegek is magyarul íródnak.**

Pontozás: minden km egy büntetőpont, a legkevesebbet gyűjtő játékos nyer.
Ez a `src/game/scoring.ts`-ben egyetlen függvény — ha a pontozás változik, csak
ott és a hozzá tartozó tesztekben kell nyúlni hozzá.

## Parancsok

```bash
npm run dev        # fejlesztői szerver
npm test           # vitest, egyszeri futás
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + vite build → dist/
npm run preview    # a buildelt változat kiszolgálása

npm run data:fetch # nyers források letöltése a data/raw mappába (~35 MB)
npm run data       # public/data újragenerálása a data/raw-ból

npm run android:sync / android:open   # Capacitor (Android SDK kell hozzá)
npm run win:start / win:build         # Electron (Windows)
```

Egyetlen teszt: `npx vitest run -t "<a teszt neve>"`.

## Felépítés

Keretrendszer nélküli TypeScript + Vite. A rétegek szándékosan el vannak
választva, hogy a játéklogika DOM nélkül tesztelhető legyen:

- **`src/game/state.ts`** — a `Game` osztály a teljes játékállapot. Körönként
  minden játékos *ugyanarra* a településre tippel egymás után (`submitGuess`),
  és amikor mindenki tippelt, a fázis `guessing` → `reveal` → (`advance`) →
  következő kör vagy `finished`. A körön belüli sorrend körönként forog
  (`playerOrder`), a kezdő játékostól indulva. Az osztály `Rng`-t vesz át, ezért
  a sorsolás determinisztikusan tesztelhető.
- **`src/game/scoring.ts`** — büntetőpont, visszajelző szöveg, távolságformázás.
- **`src/map/projection.ts`** — ekvidisztáns hengervetület, oda-vissza képezhető
  (`toScreen` / `toLonLat`). A koppintás visszafejtése ezen múlik, ezért a
  vetítés zárt alakú és tesztelt; ne cseréld olyan vetületre, ami nem invertálható.
- **`src/map/renderer.ts`** — canvas rajzolás. A `MapRenderer` a vetületet a
  `resize()`-ban építi újra; minden rajzolás CSS pixelben számol, a
  devicePixelRatio-t a vászon transzformációja kezeli.
- **`src/map/terrain.ts`** — a `basemap.json` magasságrácsából (base64, 8 bites
  cellák a bbox fölött) színezett és megvilágított képpontsor. DOM-mentes, ezért
  tesztelhető; a `renderer` csak `ImageData`-ba teszi, és az országhatárra vágva
  nagyítja ki. A kép egyszer, induláskor készül el.
- **`src/ui/app.ts`** — képernyők (menü → „ki kezd?” → játék) és a DOM. Itt
  fut össze minden; a `renderPanels` rajzolja az alsó állapotsávot, a
  `showOverlay` a felugró kártyákat.

A képernyők statikus vázát az `index.html` tartalmazza, a dinamikus részeket
(`#panels`, `#overlay`, menüelemek) a TypeScript építi.

### Adatfolyam

`data/raw` (nincs verziókövetve) → `scripts/build-data.mjs` → `public/data`
(verziókövetett) → futásidőben `fetch`-csel betöltve a `src/main.ts`-ben.

A játék **hálózat nélkül** fut, és nem használ csempeszervert: a térkép a
`basemap.json` poligonjaiból és a benne utazó domborzati rácsból rajzolódik. Ha
új réteget veszel fel, a `build-data.mjs`-ben generáld le, és a `types.ts`
`Basemap` típusát is bővítsd.

A `settlements.json` rövid kulcsokat használ (`n`, `p`, `la`, `lo`, `m`, `t`) a
fájlméret miatt — ez szándékos, ne írd át beszédesebbre.

## Amire figyelj

- **A `public/data` generált**, kézzel ne szerkeszd; a `scripts/build-data.mjs`-t
  módosítsd, és futtasd újra a `npm run data`-t.
- A `data/raw` hiányában is buildel a projekt, mert a generált adat be van
  commitolva. Csak adatfrissítéskor kell letölteni.
- Az `android/` Capacitor-projekt verziókövetett, de a benne lévő
  `app/src/main/assets/public/` a `cap sync` kimenete, ezért ignorálva van.
  Az `AndroidManifest.xml`-ben kézzel beállított `sensorLandscape` tájolás —
  a `cap sync` nem írja felül, de platform újragenerálásakor vissza kell tenni.
- A koordináták forrása több adatbázis egyesítése; a `build-data.mjs` kiírja, ha
  egy településhez nem talált koordinátát (jelenleg: Mosonudvar).
