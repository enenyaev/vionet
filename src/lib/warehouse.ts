export type StockSnapshot = {
  sku: string;
  name: string;
  qty: number;
  reserved: number;
  unit: string;
};

export type NeedLine = {
  sku: string;
  name: string;
  qty: number;
  unit: string;
};

export type Shortage = NeedLine & {
  available: number;
  deficit: number;
};

export type CoverageRow = Shortage & {
  ok: boolean;
};

export function available(item: StockSnapshot): number {
  return item.qty - item.reserved;
}

export function coverageRows(need: NeedLine[], stock: StockSnapshot[]): CoverageRow[] {
  const map = new Map(stock.map((s) => [s.sku, s]));
  return need.map((n) => {
    const item = map.get(n.sku);
    const avail = item ? available(item) : 0;
    const deficit = Math.max(0, n.qty - avail);
    return {
      ...n,
      available: avail,
      deficit,
      ok: avail + 1e-9 >= n.qty,
    };
  });
}

export function findShortages(need: NeedLine[], stock: StockSnapshot[]): Shortage[] {
  return coverageRows(need, stock)
    .filter((row) => !row.ok)
    .map((row) => ({
      sku: row.sku,
      name: row.name,
      qty: row.qty,
      unit: row.unit,
      available: row.available,
      deficit: row.deficit,
    }));
}

export function applyReserve(
  stock: StockSnapshot[],
  need: NeedLine[],
): StockSnapshot[] {
  const next = stock.map((s) => ({ ...s }));
  const map = new Map(next.map((s) => [s.sku, s]));
  for (const n of need) {
    const item = map.get(n.sku);
    if (!item) continue;
    item.reserved += n.qty;
  }
  return next;
}

export function applyIssue(
  stock: StockSnapshot[],
  need: NeedLine[],
): StockSnapshot[] {
  const next = stock.map((s) => ({ ...s }));
  const map = new Map(next.map((s) => [s.sku, s]));
  for (const n of need) {
    const item = map.get(n.sku);
    if (!item) continue;
    item.qty -= n.qty;
    item.reserved = Math.max(0, item.reserved - n.qty);
  }
  return next;
}

export function applyScrap(
  stock: StockSnapshot[],
  sku: string,
  qty: number,
): StockSnapshot[] {
  return stock.map((s) => (s.sku === sku ? { ...s, qty: s.qty - qty } : s));
}

export function sheetsNeeded(areaM2: number, sheetAreaM2: number, scrapPct: number) {
  if (sheetAreaM2 <= 0) return 0;
  return Math.ceil((areaM2 * (1 + scrapPct / 100)) / sheetAreaM2 - 1e-9);
}
