// Shared ordering for a pickup "run" — the set of stops a driver still works,
// whether an employed o_driver (the my-pickups app) or an ad-hoc contracted
// carrier (the /carrier/[token] run). Both dispatch paths list the run
// FARTHEST-from-hub first so the driver works inward and ends nearest the
// facility for the final drop-off.
//
// Distance comes from the pickup surcharge line the booking already stored
// (label: "Pickup distance surcharge (<beyond> mi beyond <free>)"), so ordering
// needs no geocoding. Total ≈ free + beyond. Pickups inside the free radius have
// no surcharge line → 0 (treated as nearest, sorted last).

export interface RunItemLike {
  itemType: string;
  isCharge: boolean;
}

export interface RunStopLike {
  invoiceNumber: string;
  items: RunItemLike[];
}

// Hub→pickup distance in miles, read from the stored surcharge line.
export function pickupDistanceMiles(items: RunItemLike[]): number {
  const surcharge = items.find(
    (it) => it.isCharge && /pickup distance surcharge/i.test(it.itemType),
  );
  if (!surcharge) return 0;
  const beyond = surcharge.itemType.match(/\(\s*([\d.]+)\s*mi\s+beyond\s+([\d.]+)\s*\)/i);
  if (beyond) return Number(beyond[1]) + Number(beyond[2]);
  const any = surcharge.itemType.match(/([\d.]+)\s*mi/i);
  return any ? Number(any[1]) : 0;
}

// Comparator for Array.sort: farthest-from-hub first, stable tiebreak by
// invoice number so equal distances keep a deterministic order.
export function compareRunFarthestFirst(a: RunStopLike, b: RunStopLike): number {
  return (
    pickupDistanceMiles(b.items) - pickupDistanceMiles(a.items) ||
    a.invoiceNumber.localeCompare(b.invoiceNumber)
  );
}

// Driver-facing privacy: the consigner's surname is never sent to a driver's
// browser — "Michael Page" reads as "Michael P" on both the in-house and the
// contracted-carrier run. Admin/staff views keep the full name; apply this only
// at the driver-facing run sources. Keeps every name part but the last in full,
// and reduces the last to its initial. Single-token names are returned as-is.
export function maskConsignerName(fullName: string | null | undefined): string {
  const name = (fullName ?? "").trim();
  if (!name) return "";
  const parts = name.split(/\s+/);
  if (parts.length === 1) return parts[0];
  const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
  return [...parts.slice(0, -1), lastInitial].join(" ");
}
