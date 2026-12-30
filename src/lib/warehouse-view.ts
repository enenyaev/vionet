import * as XLSX from "xlsx";
import type { MaterialCoverageRow } from "./planning";

export type WarehouseView = "all" | "stock" | "deficit";

export type WarehouseOrderSelection =
  | { mode: "all"; orderIds: string[] }
  | { mode: "selected"; orderIds: string[] };

export type WarehouseStockSource = {
  sku: string;
  name: string;
  kind: string;
  unit: string;
  qty: number;
  reserved: number;
  price: number;
  grade: string | null;
  thicknessMm: number | null;
  format: string | null;
  ral: string | null;
};

export type WarehouseStockRow = {
  sku: string;
  name: string;
  kind: string;
  unit: string;
  qty: number;
  reserved: number;
  need: number;
  deficit: number;
  price: number;
  sum: number;
  grade: string | null;
  thicknessMm: number | null;
  format: string | null;
  ral: string | null;
};

export function parseWarehouseView(value: string | null | undefined): WarehouseView {
  if (value === "stock" || value === "deficit") return value;
  return "all";
}

function firstParam(value: string | string[] | null | undefined) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function splitOrderIds(value: string | null | undefined) {
  if (!value) return [];
  return [...new Set(value.split(",").map((id) => id.trim()).filter(Boolean))];
}

export function parseWarehouseOrderSelection(input: {
  orders?: string | string[] | null;
  orderIds?: string | string[] | null;
}): WarehouseOrderSelection {
  const fromIds = splitOrderIds(firstParam(input.orderIds));
  if (fromIds.length) return { mode: "selected", orderIds: fromIds };
  const orders = firstParam(input.orders);
  if (orders && orders !== "all") {
    const fromOrders = splitOrderIds(orders);
    if (fromOrders.length) return { mode: "selected", orderIds: fromOrders };
  }
  return { mode: "all", orderIds: [] };
}

export function warehouseSearch(view: WarehouseView, selection: WarehouseOrderSelection) {
  const params = new URLSearchParams();
  params.set("view", view);
  if (selection.mode === "all") params.set("orders", "all");
  else params.set("orderIds", selection.orderIds.join(","));
  return `?${params.toString()}`;
}

export function warehousePageHref(view: WarehouseView, selection: WarehouseOrderSelection) {
  return `/warehouse${warehouseSearch(view, selection)}`;
}

export function warehouseExportHref(view: WarehouseView, selection: WarehouseOrderSelection) {
  return `/api/warehouse/export${warehouseSearch(view, selection)}`;
}

export function warehouseExportFilename(view: WarehouseView) {
  return `sklad-${view}.xlsx`;
}

export function kindLabel(kind: string) {
  if (kind === "METAL") return "металл";
  if (kind === "PAINT") return "краска";
  return "метизы";
}

export function lineSumVat(view: WarehouseView, qty: number, deficit: number, price: number) {
  const base = view === "deficit" ? deficit : qty;
  return Math.round(base * price * 100) / 100;
}

export function buildWarehouseStockRows(
  items: WarehouseStockSource[],
  coverage: Pick<MaterialCoverageRow, "sku" | "qty" | "deficit">[],
  view: WarehouseView,
): WarehouseStockRow[] {
  const needBySku = new Map(coverage.map((row) => [row.sku, row]));
  const rows = items.map((item) => {
    const cover = needBySku.get(item.sku);
    const need = cover?.qty ?? 0;
    const deficit = cover?.deficit ?? 0;
    return {
      sku: item.sku,
      name: item.name,
      kind: item.kind,
      unit: item.unit,
      qty: item.qty,
      reserved: item.reserved,
      need,
      deficit,
      price: item.price,
      sum: lineSumVat(view, item.qty, deficit, item.price),
      grade: item.grade,
      thicknessMm: item.thicknessMm,
      format: item.format,
      ral: item.ral,
    };
  });
  if (view === "stock") return rows.filter((row) => row.qty > 0);
  if (view === "deficit") return rows.filter((row) => row.deficit > 0);
  return rows;
}

export function warehouseTotals(rows: WarehouseStockRow[]) {
  const stockSum = rows.reduce((sum, row) => sum + row.qty * row.price, 0);
  const deficitSum = rows.reduce((sum, row) => sum + row.deficit * row.price, 0);
  const viewSum = rows.reduce((sum, row) => sum + row.sum, 0);
  return {
    stockSum: Math.round(stockSum * 100) / 100,
    deficitSum: Math.round(deficitSum * 100) / 100,
    viewSum: Math.round(viewSum * 100) / 100,
  };
}

export function warehouseViewTitle(view: WarehouseView) {
  if (view === "stock") return "В наличии";
  if (view === "deficit") return "Только дефицит";
  return "Итого (весь склад)";
}

export function buildWarehouseExportXlsx(rows: WarehouseStockRow[], view: WarehouseView) {
  const totals = warehouseTotals(rows);
  const sheetRows: (string | number)[][] = [
    [
      "Наименование",
      "Артикул",
      "Категория",
      "Ед. изм.",
      "Текущее наличие",
      "Потребность",
      "Дефицит",
      "Цена за ед. (с НДС)",
      "Сумма (с НДС)",
    ],
    ...rows.map((row) => [
      row.name,
      row.sku,
      kindLabel(row.kind),
      row.unit,
      row.qty,
      row.need,
      row.deficit,
      row.price,
      row.sum,
    ]),
    ["Итого с НДС", "", "", "", "", "", "", "", totals.viewSum],
  ];
  if (view !== "deficit") {
    sheetRows.push(["Сумма дефицита к закупке с НДС", "", "", "", "", "", "", "", totals.deficitSum]);
  }
  const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, warehouseViewTitle(view));
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
