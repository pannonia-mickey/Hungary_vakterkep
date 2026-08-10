/**
 * A pontozás büntetőpont-alapú: minden megkezdett kilométer egy büntetőpont,
 * és az nyer, akinek a végén a legkevesebb büntetőpontja van. Így a tipp
 * pontossága közvetlenül, torzítás nélkül jelenik meg az eredményben.
 */
export function penaltyForDistance(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  return Math.round(distanceKm);
}

/** Rövid, magyar nyelvű visszajelzés a találat minőségéről. */
export function feedbackFor(distanceKm: number): string {
  if (distanceKm <= 3) return 'Telitalálat!';
  if (distanceKm <= 15) return 'Nagyon pontos!';
  if (distanceKm <= 40) return 'Jó tipp.';
  if (distanceKm <= 120) return 'Nagyjából a környéken.';
  return 'Ez bizony mellé ment.';
}

/** Távolság megjelenítése: 10 km alatt egy tizedessel. */
export function formatDistance(distanceKm: number): string {
  const value = distanceKm < 10 ? distanceKm.toFixed(1) : Math.round(distanceKm).toString();
  return `${value.replace('.', ',')} km`;
}
