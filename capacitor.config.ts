import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'hu.vakterkep.jatek',
  appName: 'Magyarország vaktérkép',
  webDir: 'dist',
  android: {
    // A játék offline fut, a beágyazott adatokat a WebView fájlrendszerről tölti.
    allowMixedContent: false,
  },
};

export default config;
