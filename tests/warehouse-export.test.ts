import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildCoverageExportRows,
  buildCoverageExportXlsx,
  buildWarehouseExportXlsx,
  buildWarehouseStockRows,
  coverageExportTotal,
  lineSumVat,
  parseWarehouseExportView,
  parseWarehouseView,
  warehouseExportFilename,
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
    expect(deficit[0].sum).toBe(8010);
    expect(warehouseTotals(all).viewSum).toBe(3 * 890 + 10 * 2850);
    expect(warehouseTotals(all).deficitSum).toBe(9 * 890);
    expect(warehouseTotals(deficit).viewSum).toBe(8010);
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

  it("не ломает разбор прежних видов склада и даёт отдельные имена файлов дефицита", () => {
    expect(parseWarehouseView("deficit-in-work")).toBe("all");
    expect(parseWarehouseView("deficit-drafts")).toBe("all");
    expect(parseWarehouseExportView("all")).toBe("all");
    expect(parseWarehouseExportView("stock")).toBe("stock");
    expect(parseWarehouseExportView("deficit")).toBe("deficit");
    expect(parseWarehouseExportView("deficit-in-work")).toBe("deficit-in-work");
    expect(parseWarehouseExportView("deficit-drafts")).toBe("deficit-drafts");
    expect(warehouseExportFilename("all")).toBe("sklad-all.xlsx");
    expect(warehouseExportFilename("deficit-in-work")).toBe("deficit-in-work.xlsx");
    expect(warehouseExportFilename("deficit-drafts")).toBe("deficit-drafts.xlsx");
  });

  it("выгружает дефицит заказов в работе с суммой закупки с НДС", () => {
    const rows = buildCoverageExportRows(
      [
        { sku: "HW-LOCK-BORDER", name: "Замок BORDER", kind: "HARDWARE", unit: "шт", available: 3, qty: 12, deficit: 9 },
        { sku: "MET-OC-15", name: "Лист оц. 1,5", kind: "METAL", unit: "лист", available: 10, qty: 4, deficit: 0 },
      ],
      items,
    );
    expect(rows[0].sum).toBe(8010);
    expect(rows[1].sum).toBe(0);
    expect(coverageExportTotal(rows)).toBe(8010);
    const buffer = buildCoverageExportXlsx(rows, "deficit-in-work");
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
      "Сумма закупки (с НДС)",
    ]);
    expect(table[1]).toEqual(["Замок BORDER", "HW-LOCK-BORDER", "метизы", "шт", 3, 12, 9, 890, 8010]);
    expect(table[2][1]).toBe("MET-OC-15");
    expect(table[table.length - 1][0]).toBe("Итого с НДС");
    expect(table[table.length - 1][8]).toBe(8010);
  });

  it("выгружает пустой просчёт дефицита с итогом 0", () => {
    const buffer = buildCoverageExportXlsx([], "deficit-drafts");
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const table = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1 });
    expect(table).toHaveLength(2);
    expect(table[0][0]).toBe("Наименование");
    expect(table[1][0]).toBe("Итого с НДС");
    expect(table[1][8]).toBe(0);
  });
});
