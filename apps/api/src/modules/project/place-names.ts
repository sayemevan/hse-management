import type { Database } from '../../database/client';
import { PlaceDirectory } from './place-directory';

interface Placed {
  projectId: string;
  areaId: string | null;
  locationId: string | null;
  workZoneId: string | null;
}

export const deepestPlace = (row: Placed): string | null =>
  row.workZoneId ?? row.locationId ?? row.areaId;

/** `Block A › Floor 01` for records of several projects (reports). */
export async function placeNames(
  db: Database,
  companyId: string,
  rows: readonly Placed[],
): Promise<(row: Placed) => string | null> {
  const directory = new PlaceDirectory(db);
  const ids = new Map<string, string[]>();
  for (const row of rows) {
    const place = deepestPlace(row);
    if (!place) continue;
    const places = ids.get(row.projectId) ?? [];
    places.push(place);
    ids.set(row.projectId, places);
  }
  const names = new Map<string, string>();
  await Promise.all(
    [...ids].map(async ([projectId, places]) => {
      const found = await directory.resolveMany(companyId, projectId, places);
      for (const [id, place] of found) names.set(id, place.names.join(' › '));
    }),
  );
  return (row) => names.get(deepestPlace(row) ?? '') ?? null;
}

/** The name of one place, for the filters of a report in words. */
export async function placeName(
  db: Database,
  companyId: string,
  projectId: string | undefined,
  placeId: string | undefined,
): Promise<string | null> {
  if (!projectId || !placeId) return null;
  const place = await new PlaceDirectory(db).resolve(companyId, projectId, placeId);
  return place?.names.join(' › ') ?? null;
}
