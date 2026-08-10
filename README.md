# Magyarország vaktérkép

Társasjáték 1–4 játékosnak: a program kisorsol egy magyarországi települést, a
játékosok pedig egy **vaktérképen** – ahol csak a domborzat, az ország- és
vármegyehatárok, a nagyobb folyók és tavak látszanak, felirat nélkül –
megmutatják, hol gondolják.

A játék egyetlen készüléken, felváltva megy (hot-seat). Egy körben mindenki
ugyanarra a településre tippel; a korábbi tippek csak a kör végén, a felfedéskor
látszanak, így senki nem tud a másik után igazodni.

## Pontozás

**Minden megkezdett kilométer egy büntetőpont**, és **az nyer, akinek a végén a
legkevesebb büntetőpontja van.** A tipp és a valódi hely légvonalbeli távolsága
számít, egészre kerekítve.

## Beállítások induláskor

- **Játékosok száma:** 1–4
- **Település mérete:** milyen alsó lakosságszámtól kerüljenek be a települések

  | Küszöb | Település |
  | ------ | --------- |
  | 15 000 fő felett | 82 |
  | 8 000 fő felett | 171 |
  | 3 000 fő felett | 454 |
  | minden település | 3 144 |

- **Körök száma:** 5, 10 vagy 15

Ezután mindenki a saját gombjával jelezheti, hogy ő kezd.

## Fejlesztés

```bash
npm install
npm run dev        # fejlesztői szerver (http://localhost:5173)
npm test           # egységtesztek
npm run typecheck  # TypeScript ellenőrzés
npm run build      # dist/ előállítása
npm run preview    # a buildelt változat kipróbálása
```

Egyetlen teszt futtatása:

```bash
npx vitest run -t "a legkevesebb büntetőpontot gyűjtő játékos nyer"
```

## Futtatás Windowson

A böngészős build Electronba csomagolva fut:

```bash
npm run win:start   # elindítja a buildelt játékot Electronban
npm run win:build   # telepítő és hordozható .exe a release/ mappába
```

## Futtatás Androidon

A Capacitor a `dist/` mappát csomagolja natív alkalmazásba. Ehhez telepített
**Android SDK** és **JDK 17+** kell (Android Studio).

```bash
npm run android:sync   # build + a webes rész átmásolása az android/ projektbe
npm run android:open   # megnyitás Android Studióban (onnan Run vagy Build APK)
```

Parancssorból, ha az `ANDROID_HOME` be van állítva:

```bash
npm run android:sync
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Az alkalmazás fekvő tájolásra van állítva (`sensorLandscape`), mert a vaktérkép
széles: állóban a térkép kicsi lenne, és pontatlan a koppintás.

## Adatok

A játék **hálózat nélkül** fut: minden adat a csomagba ágyazva utazik.

- `public/data/settlements.json` – 3 144 település neve, lakónépessége,
  koordinátája, vármegyéje és jogállása
- `public/data/basemap.json` – országhatár, 19 vármegye, tavak, folyók, valamint
  a domborzat 404 × 256-os magasságrácsa (~1,2 km-es cellák, 8 bitre kvantálva)

Mindkettőt a `scripts/build-data.mjs` állítja elő a `data/raw` mappa nyers
forrásaiból. A generált fájlok verziókövetettek, a nyers források (~35 MB)
nem – frissítéshez:

```bash
npm run data:fetch   # nyers források letöltése a data/raw mappába
npm run data         # public/data újragenerálása
```

Az adatforrásokat és licenceiket lásd: [ATTRIBUTION.md](ATTRIBUTION.md).

### Ismert korlátok

- **Mosonudvar** kimarad a listából: a község 2021-ben vált önállóvá, és a
  használt koordinátaforrások még nem ismerik. A `build-data.mjs` figyelmeztet rá.
- A lakónépesség a KSH helységnévtárából származik, Budapest a 23 kerület
  összevonásával egyetlen célpontként szerepel.
- A települések koordinátája a GeoNames belterületi pontja, kisebb falvaknál az
  irányítószám-körzet középpontja; utóbbi jellemzően 1 km-en belül van a
  településközponthoz képest.
