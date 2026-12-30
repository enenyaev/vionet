import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildWarehouseExportXlsx,
  buildWarehouseStockRows,
  lineSumVat,
  parseWarehouseOrderSelection,
  parseWarehouseView,
  warehouseExportFilename,
  warehouseExportHref,
  warehousePageHref,
  warehouseTotals,
} from "../src/lib/warehouse-view";

const items = [
  {
    sku: "HW-LOCK-BORDER",
    name: "Замок BORDER",
    kind: "HARDWARE",
    unit: "шт",
    qty: 3,
    reserved: 0,
    price: 890,
    grade: null,
    thicknessMm: null,
    format: null,
    ral: null,
  },
  {
    sku: "MET-OC-15",
    name: "Лист оц. 1,5",
    kind: "METAL",
    unit: "лист",
    qty: 10,
    reserved: 0,
    price: 2850,
    grade: "оц. сталь",
    thicknessMm: 1.5,
    format: "1250×2500",
    ral: null,
  },
  {
    sku: "HW-EMPTY",
    name: "Пустая позиция",
    kind: "HARDWARE",
    unit: "шт",
    qty: 0,
    reserved: 0,
    price: 10,
    grade: null,
    thicknessMm: null,
    format: null,
    ral: null,
  },
];

const coverage = [
  { sku: "HW-LOCK-BORDER", qty: 12, deficit: 9 },
  { sku: "MET-OC-15", qty: 4, deficit: 0 },
];

describe("склад: суммы с НДС, фильтры и Excel", () => {
  it("считает сумму строки с НДС для склада и для дефицита", () => {
    expect(lineSumVat("all", 3, 9, 890)).toBe(2670);
    expect(lineSumVat("stock", 3, 9, 890)).toBe(2670);
    expect(lineSumVat("deficit", 3, 9, 890)).toBe(8010);
  });

  it("фильтрует наличие и дефицит и считает итог с НДС", () => {
    const all = buildWarehouseStockRows(items, coverage, "all");
    const stock = buildWarehouseStockRows(items, coverage, "stock");
    const deficit = buildWarehouseStockRows(items, coverage, "deficit");
    expect(all).toHaveLength(3);
    expect(stock.map((row) => row.sku)).toEqual(["HW-LOCK-BORDER", "MET-OC-15"]);
    expect(deficit).toHaveLength(1);
    expect(deficit.every((row) => row.deficit > 0)).toBe(true);
    expect(deficit.some((row) => row.deficit <= 0)).toBe(false);
    expect(deficit[0].sum).toBe(8010);
    expect(warehouseTotals(all).viewSum).toBe(3 * 890 + 10 * 2850);
    expect(warehouseTotals(all).deficitSum).toBe(9 * 890);
    expect(warehouseTotals(deficit).viewSum).toBe(8010);
  });

  it("в режиме «Только дефицит» не оставляет позиции с нулевым дефицитом", () => {
    const deficit = buildWarehouseStockRows(
      items,
      [
        { sku: "HW-LOCK-BORDER", qty: 12, deficit: 9 },
        { sku: "MET-OC-15", qty: 4, deficit: 0 },
        { sku: "HW-EMPTY", qty: 0, deficit: 0 },
      ],
      "deficit",
    );
    expect(deficit.map((row) => row.sku)).toEqual(["HW-LOCK-BORDER"]);
    expect(deficit.every((row) => row.deficit > 0)).toBe(true);
  });

  it("разбирает выбор всех заказов и конкретных orderIds", () => {
    expect(parseWarehouseOrderSelection({})).toEqual({ mode: "all", orderIds: [] });
    expect(parseWarehouseOrderSelection({ orders: "all" })).toEqual({ mode: "all", orderIds: [] });
    expect(parseWarehouseOrderSelection({ orderIds: "ord-1,ord-2" })).toEqual({
      mode: "selected",
      orderIds: ["ord-1", "ord-2"],
    });
    expect(parseWarehouseView("deficit")).toBe("deficit");
    expect(parseWarehouseView("stock")).toBe("stock");
    expect(warehouseExportFilename("deficit")).toBe("sklad-deficit.xlsx");
    expect(warehousePageHref("deficit", { mode: "all", orderIds: [] })).toBe("/warehouse?view=deficit&orders=all");
    expect(warehouseExportHref("stock", { mode: "selected", orderIds: ["ord-1", "ord-2"] })).toBe(
      "/api/warehouse/export?view=stock&orderIds=ord-1%2Cord-2",
    );
  });

  it("выгружает xlsx активного вида с колонками и строкой Итого с НДС", () => {
    const rows = buildWarehouseStockRows(items, coverage, "deficit");
    const buffer = buildWarehouseExportXlsx(rows, "deficit");
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const table = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1 });
    expect(table[0]).toEqual([
      "Наименование",
      "Артикул",
      "Категория",
      "Ед. изм.",
      "Текущее наличие",
      "Потребность",
      "Дефицит",
      "Цена за ед. (с НДС)",
      "Сумма (с НДС)",
    ]);
    expect(table[1][1]).toBe("HW-LOCK-BORDER");
    expect(table[1][8]).toBe(8010);
    expect(table[table.length - 1][0]).toBe("Итого с НДС");
    expect(table[table.length - 1][8]).toBe(8010);
  });
});
