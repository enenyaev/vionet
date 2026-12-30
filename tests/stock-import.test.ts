import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseReceiptFile, parseReceiptTable } from "../src/lib/stock-import";
import { commitReceiptRows, previewReceiptRows } from "../src/lib/stock-receipt";
import { prisma } from "../src/lib/prisma";

function xlsxBuffer(rows: unknown[][]) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Приход");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("парсер массового прихода", () => {
  it("читает csv с русскими заголовками и пропускает строку Итого", () => {
    const csv = [
      "Счёт № 15",
      "Артикул;Наименование;Количество;Ед. изм.;Цена;Категория",
      "HW-BOLT-M6-20;Болт М6×20;10;шт;4,5;Метизы",
      ";Гайка М6;5;шт;1;Метизы",
      ";;Итого;15;;",
    ].join("\n");
    const parsed = parseReceiptFile(Buffer.from(csv, "utf8"), "prihod.csv");
    expect(parsed.headerRow).toBe(2);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({ sku: "HW-BOLT-M6-20", name: "Болт М6×20", qty: 10, unit: "шт", kind: "HARDWARE" });
    expect(parsed.rows[1].name).toBe("Гайка М6");
    expect(parsed.skipped.some((s) => s.reason.includes("итогов"))).toBe(true);
  });

  it("читает xlsx со смещённым заголовком и английскими колонками", () => {
    const buffer = xlsxBuffer([
      ["Invoice 42", "", "", ""],
      ["Name", "Qty", "Unit", "Price"],
      ["Washer 6", 20, "pcs", 0.4],
      ["Total", 20, "", ""],
    ]);
    const parsed = parseReceiptFile(buffer, "invoice.xlsx");
    expect(parsed.headerRow).toBe(2);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({ name: "Washer 6", qty: 20, unit: "pcs", price: 0.4, kind: "HARDWARE" });
  });

  it("принимает таблицу без строки итогов", () => {
    const parsed = parseReceiptTable([
      ["Товар", "Кол-во"],
      ["Заклёпка", 8],
    ]);
    expect(parsed.rows[0].unit).toBe("шт");
    expect(parsed.rows[0].sku.startsWith("HW-")).toBe(true);
  });
});

describe("проведение массового прихода", () => {
  beforeAll(() => {
    execSync("npx prisma db push --skip-generate", { stdio: "pipe", env: process.env });
  });

  beforeEach(async () => {
    await prisma.stockMove.deleteMany();
    await prisma.stockItem.deleteMany();
    await prisma.stockItem.create({
      data: {
        sku: "HW-LOCK-BORDER",
        kind: "HARDWARE",
        name: "Замок BORDER",
        unit: "шт",
        qty: 3,
        price: 890,
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("в предпросмотре отличает существующую позицию от новой", async () => {
    const preview = await previewReceiptRows([
      { rowNumber: 2, sku: "HW-LOCK-BORDER", name: "Замок BORDER", qty: 4, unit: "шт", price: 900, kind: "HARDWARE" },
      { rowNumber: 3, sku: "HW-NEW-CLIP", name: "Клипса новая", qty: 12, unit: "шт", price: 2, kind: "HARDWARE" },
    ]);
    expect(preview[0].match).toBe("existing");
    expect(preview[1].match).toBe("new");
  });

  it("в одной транзакции увеличивает существующую позицию и создаёт новую", async () => {
    const result = await commitReceiptRows(
      [
        { rowNumber: 2, sku: "HW-LOCK-BORDER", name: "Замок BORDER", qty: 4, unit: "шт", price: 900, kind: "HARDWARE" },
        { rowNumber: 3, sku: "HW-NEW-CLIP", name: "Клипса новая", qty: 12, unit: "шт", price: 2, kind: "HARDWARE" },
      ],
      { role: "WAREHOUSE" },
    );
    expect(result).toMatchObject({ posted: 2, updated: 1, created: 1 });
    const lock = await prisma.stockItem.findUniqueOrThrow({ where: { sku: "HW-LOCK-BORDER" } });
    const clip = await prisma.stockItem.findUniqueOrThrow({ where: { sku: "HW-NEW-CLIP" } });
    expect(lock.qty).toBe(7);
    expect(lock.price).toBe(900);
    expect(clip.qty).toBe(12);
    const moves = await prisma.stockMove.findMany({ where: { type: "RECEIPT" } });
    expect(moves).toHaveLength(2);
  });
});
