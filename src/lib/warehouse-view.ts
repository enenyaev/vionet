import * as XLSX from "xlsx";
import type { MaterialCoverageRow } from "./planning";

export type WarehouseView = "all" | "stock" | "deficit";

export type WarehouseCoverageExportView = "deficit-in-work" | "deficit-drafts";

export type WarehouseExportView = WarehouseView | WarehouseCoverageExportView;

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

export function parseWarehouseExportView(value: string | null | undefined): WarehouseExportView {
  if (value === "deficit-in-work" || value === "deficit-drafts") return value;
  return parseWarehouseView(value);
}

export function isCoverageExportView(view: WarehouseExportView): view is WarehouseCoverageExportView {
  return view === "deficit-in-work" || view === "deficit-drafts";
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

export function coverageExportTitle(view: WarehouseCoverageExportView) {
  if (view === "deficit-drafts") return "Просчёт дефицита по черновикам";
  return "Дефицит материалов на складе";
}

export function warehouseExportFilename(view: WarehouseExportView) {
  if (view === "deficit-in-work") return "deficit-in-work.xlsx";
  if (view === "deficit-drafts") return "deficit-drafts.xlsx";
  return `sklad-${view}.xlsx`;
}

export type CoverageExportSource = {
  sku: string;
  name: string;
  kind: string | null;
  unit: string;
  available: number;
  qty: number;
  deficit: number;
};

export type CoverageExportStock = {
  sku: string;
  name: string;
  kind: string;
  unit: string;
  price: number;
};

export type CoverageExportRow = {
  sku: string;
  name: string;
  kind: string | null;
  unit: string;
  available: number;
  need: number;
  deficit: number;
  price: number;
  sum: number;
};

export function coveragePurchaseSum(deficit: number, price: number) {
  return Math.round(deficit * price * 100) / 100;
}

export function buildCoverageExportRows(
  coverage: CoverageExportSource[],
  stock: CoverageExportStock[],
): CoverageExportRow[] {
  const stockBySku = new Map(stock.map((item) => [item.sku, item]));
  return coverage.map((row) => {
    const item = stockBySku.get(row.sku);
    const price = item?.price ?? 0;
    return {
      sku: row.sku,
      name: item?.name ?? row.name,
      kind: item?.kind ?? row.kind,
      unit: item?.unit ?? row.unit,
      available: row.available,
      need: row.qty,
      deficit: row.deficit,
      price,
      sum: coveragePurchaseSum(row.deficit, price),
    };
  });
}

export function coverageExportTotal(rows: CoverageExportRow[]) {
  const total = rows.reduce((sum, row) => sum + row.sum, 0);
  return Math.round(total * 100) / 100;
}

export function buildCoverageExportXlsx(rows: CoverageExportRow[], view: WarehouseCoverageExportView) {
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
      "Сумма закупки (с НДС)",
    ],
    ...rows.map((row) => [
      row.name,
      row.sku,
      row.kind ? kindLabel(row.kind) : "",
      row.unit,
      row.available,
      row.need,
      row.deficit,
      row.price,
      row.sum,
    ]),
    ["Итого с НДС", "", "", "", "", "", "", "", coverageExportTotal(rows)],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, coverageExportTitle(view).slice(0, 31));
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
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
