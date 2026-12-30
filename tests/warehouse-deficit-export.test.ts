import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { activeCoverage, draftCoverage } from "../src/lib/planning";
import { prisma } from "../src/lib/prisma";
import {
  buildCoverageExportRows,
  buildCoverageExportXlsx,
  coverageExportTotal,
} from "../src/lib/warehouse-view";

async function resetDb() {
  await prisma.stockMove.deleteMany();
  await prisma.timeLog.deleteMany();
  await prisma.productionTask.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.orderComment.deleteMany();
  await prisma.orderPendingItem.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.hardwareItem.deleteMany();
  await prisma.assemblyOp.deleteMany();
  await prisma.part.deleteMany();
  await prisma.product.deleteMany();
  await prisma.client.deleteMany();
  await prisma.stockItem.deleteMany();
  await prisma.laserNorm.deleteMany();
  await prisma.settings.deleteMany();
  await prisma.user.deleteMany();
}

async function seedFixture() {
  await prisma.settings.create({ data: { id: "main" } });
  const client = await prisma.client.create({ data: { name: "ООО «Промклимат»" } });
  const product = await prisma.product.create({
    data: {
      code: "TEST-CAB",
      name: "Тестовый шкаф",
      dimensions: "1×1×1",
      material: "Оцинкованная сталь",
      ral: "RAL 7035",
      paintKg: 1,
      parts: {
        create: [
          {
            code: "001",
            name: "Панель",
            material: "Оц. сталь",
            thicknessMm: 1.5,
            qtyPerProduct: 1,
            widthMm: 100,
            heightMm: 100,
            blankAreaM2: 0.01,
            netAreaM2: 0.01,
            cutLengthM: 0.4,
            pierces: 1,
            bends: 0,
            paintAreaM2: 0.02,
            inCalc: true,
          },
        ],
      },
      hardware: {
        create: [{ name: "Замок", unit: "шт", qtyKd: 2, qtyFact: 2, price: 890, stockSku: "HW-LOCK-BORDER" }],
      },
    },
  });
  await prisma.stockItem.create({
    data: {
      sku: "MET-OC-15",
      kind: "METAL",
      name: "Лист оц. 1,5×1250×2500",
      unit: "лист",
      grade: "оц. сталь",
      thicknessMm: 1.5,
      format: "1250×2500",
      qty: 10,
      price: 2850,
    },
  });
  await prisma.stockItem.create({
    data: {
      sku: "PAINT-7035",
      kind: "PAINT",
      name: "Порошковая краска RAL 7035",
      unit: "кг",
      ral: "RAL 7035",
      qty: 18,
      price: 480,
    },
  });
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
  await prisma.order.create({
    data: {
      number: "KROSSY-KD",
      clientId: client.id,
      status: "DRAFT",
      items: { create: [{ productId: product.id, qty: 5, salePrice: 1000 }] },
    },
  });
  await prisma.order.create({
    data: {
      number: "З-2026-015",
      clientId: client.id,
      status: "CONFIRMED",
      items: { create: [{ productId: product.id, qty: 2, salePrice: 1000 }] },
    },
  });
}

function parseExport(buffer: Buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1 });
}

describe("выгрузка дефицита склада и черновиков", () => {
  beforeAll(() => {
    execSync("npx prisma db push --skip-generate", {
      stdio: "pipe",
      env: process.env,
    });
  });

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("выгружает дефицит заказов в работе без черновика KROSSY-KD", async () => {
    await seedFixture();
    const [items, coverage] = await Promise.all([
      prisma.stockItem.findMany(),
      activeCoverage(),
    ]);
    expect(coverage.orders.map((order) => order.number)).toEqual(["З-2026-015"]);
    const rows = buildCoverageExportRows(coverage.rows, items);
    const locks = rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(locks).toMatchObject({
      name: "Замок BORDER",
      kind: "HARDWARE",
      unit: "шт",
      available: 3,
      need: 4,
      deficit: 1,
      price: 890,
      sum: 890,
    });
    const expectedTotal = rows.reduce((sum, row) => sum + row.deficit * row.price, 0);
    expect(coverageExportTotal(rows)).toBe(Math.round(expectedTotal * 100) / 100);
    const table = parseExport(buildCoverageExportXlsx(rows, "deficit-in-work"));
    const lockLine = table.find((line) => line[1] === "HW-LOCK-BORDER");
    expect(lockLine).toEqual(["Замок BORDER", "HW-LOCK-BORDER", "метизы", "шт", 3, 4, 1, 890, 890]);
    expect(table[table.length - 1][0]).toBe("Итого с НДС");
    expect(table[table.length - 1][8]).toBe(coverageExportTotal(rows));
  });

  it("выгружает просчёт дефицита по черновику KROSSY-KD с суммой с НДС", async () => {
    await seedFixture();
    const [items, coverage] = await Promise.all([
      prisma.stockItem.findMany(),
      draftCoverage(),
    ]);
    expect(coverage.orders.map((order) => order.number)).toEqual(["KROSSY-KD"]);
    const rows = buildCoverageExportRows(coverage.rows, items);
    const locks = rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(locks).toMatchObject({
      name: "Замок BORDER",
      available: 3,
      need: 10,
      deficit: 7,
      price: 890,
      sum: 6230,
    });
    const expectedTotal = Math.round(rows.reduce((sum, row) => sum + row.deficit * row.price, 0) * 100) / 100;
    expect(coverageExportTotal(rows)).toBe(expectedTotal);
    expect(expectedTotal).toBe(6230);
    const table = parseExport(buildCoverageExportXlsx(rows, "deficit-drafts"));
    const lockLine = table.find((line) => line[1] === "HW-LOCK-BORDER");
    expect(lockLine).toEqual(["Замок BORDER", "HW-LOCK-BORDER", "метизы", "шт", 3, 10, 7, 890, 6230]);
    expect(table[table.length - 1][0]).toBe("Итого с НДС");
    expect(table[table.length - 1][8]).toBe(expectedTotal);
  });

  it("для пустого дефицита отдаёт корректный xlsx с нулевым итогом", async () => {
    await prisma.settings.create({ data: { id: "main" } });
    const coverage = await draftCoverage();
    expect(coverage.rows).toEqual([]);
    const table = parseExport(buildCoverageExportXlsx(buildCoverageExportRows(coverage.rows, []), "deficit-drafts"));
    expect(table[0][8]).toBe("Сумма закупки (с НДС)");
    expect(table[table.length - 1]).toEqual(["Итого с НДС", "", "", "", "", "", "", "", 0]);
  });
});
