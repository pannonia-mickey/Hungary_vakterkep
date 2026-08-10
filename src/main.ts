import './styles.css';
import { App } from './ui/app';
import type { Basemap, Settlement } from './types';

/**
 * Az adatok a csomagba ágyazva utaznak (public/data), így a játék hálózat
 * nélkül is elindul Androidon és Windowson.
 */
async function loadJson<T>(path: string): Promise<T> {
  const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
  if (!response.ok) throw new Error(`Nem sikerült betölteni: ${path} (${response.status})`);
  return (await response.json()) as T;
}

async function boot(): Promise<void> {
  const [settlements, basemap] = await Promise.all([
    loadJson<Settlement[]>('data/settlements.json'),
    loadJson<Basemap>('data/basemap.json'),
  ]);
  new App(settlements, basemap);
}

boot().catch((error: unknown) => {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  document.body.innerHTML =
    `<p style="padding:2rem;font-family:system-ui;color:#fff">` +
    `Nem sikerült elindítani a játékot: ${message}</p>`;
});
