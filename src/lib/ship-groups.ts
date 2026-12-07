// Groups on the Shipping "To ship" list (Caden 12/7/26): Priority on top, then COD,
// Hold, Pending. Picked on the shipment; with none picked, a COD shipment sits under
// COD and everything else under Pending.
export const SHIP_GROUPS = [
  { key: "priority", label: "Priority" },
  { key: "cod", label: "COD" },
  { key: "hold", label: "Hold" },
  { key: "pending", label: "Pending" },
] as const;

export type ShipGroup = (typeof SHIP_GROUPS)[number]["key"];

export const isShipGroup = (v: unknown): v is ShipGroup => SHIP_GROUPS.some((g) => g.key === v);

/** The group a shipment shows under. */
export const shipGroupOf = (s: { shipGroup?: string | null; cod?: boolean | null }): ShipGroup =>
  isShipGroup(s.shipGroup) ? s.shipGroup : s.cod ? "cod" : "pending";
