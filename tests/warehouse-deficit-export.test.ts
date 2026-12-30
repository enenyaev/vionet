import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { listWarehouseOrders, warehouseCoverage } from "../src/lib/planning";
import { prisma } from "../src/lib/prisma";
import {
  buildWarehouseExportXlsx,
  buildWarehouseStockRows,
  warehouseTotals,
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
  const draft = await prisma.order.create({
    data: {
      number: "KROSSY-KD",
      clientId: client.id,
      status: "DRAFT",
      items: { create: [{ productId: product.id, qty: 5, salePrice: 1000 }] },
    },
  });
  const inWork = await prisma.order.create({
    data: {
      number: "З-2026-015",
      clientId: client.id,
      status: "CONFIRMED",
      items: { create: [{ productId: product.id, qty: 2, salePrice: 1000 }] },
    },
  });
  await prisma.order.create({
    data: {
      number: "З-2026-099",
      clientId: client.id,
      status: "SHIPPED",
      items: { create: [{ productId: product.id, qty: 20, salePrice: 1000 }] },
    },
  });
  return { draft, inWork };
}

function parseExport(buffer: Buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1 });
}

describe("склад: потребность по заказам и выгрузка Excel", () => {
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

  it("в режиме «Все» суммирует открытые заказы, включая черновик KROSSY-KD", async () => {
    await seedFixture();
    const orders = await listWarehouseOrders();
    expect(orders.map((order) => order.number).sort()).toEqual(["KROSSY-KD", "З-2026-015"]);
    const coverage = await warehouseCoverage();
    expect(coverage.orders.map((order) => order.number).sort()).toEqual(["KROSSY-KD", "З-2026-015"]);
    const locks = coverage.rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(locks).toMatchObject({ qty: 14, available: 3, deficit: 11 });
  });

  it("пересчитывает потребность и дефицит по выбранному заказу KROSSY-KD", async () => {
    const { draft } = await seedFixture();
    const coverage = await warehouseCoverage([draft.id]);
    expect(coverage.orders.map((order) => order.number)).toEqual(["KROSSY-KD"]);
    const locks = coverage.rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(locks).toMatchObject({ qty: 10, available: 3, deficit: 7 });
  });

  it("в «Только дефицит» оставляет только строки с deficit > 0 и выгружает их в xlsx", async () => {
    const { draft, inWork } = await seedFixture();
    const items = await prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] });

    const allCoverage = await warehouseCoverage();
    const allDeficit = buildWarehouseStockRows(items, allCoverage.rows, "deficit");
    expect(allDeficit.length).toBeGreaterThan(0);
    expect(allDeficit.every((row) => row.deficit > 0)).toBe(true);
    expect(allDeficit.some((row) => row.sku === "MET-OC-15" && row.deficit <= 0)).toBe(false);

    const draftCoverage = await warehouseCoverage([draft.id]);
    const draftRows = buildWarehouseStockRows(items, draftCoverage.rows, "all");
    const draftLocks = draftRows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(draftLocks).toMatchObject({ need: 10, deficit: 7, sum: 3 * 890 });
    const draftDeficit = buildWarehouseStockRows(items, draftCoverage.rows, "deficit");
    expect(draftDeficit.every((row) => row.deficit > 0)).toBe(true);
    const draftLockDeficit = draftDeficit.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(draftLockDeficit?.sum).toBe(7 * 890);

    const workCoverage = await warehouseCoverage([inWork.id]);
    const workLocks = workCoverage.rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(workLocks).toMatchObject({ qty: 4, deficit: 1 });

    const bothCoverage = await warehouseCoverage([draft.id, inWork.id]);
    const bothLocks = bothCoverage.rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(bothLocks).toMatchObject({ qty: 14, deficit: 11 });

    const table = parseExport(buildWarehouseExportXlsx(draftDeficit, "deficit"));
    const lockLine = table.find((line) => line[1] === "HW-LOCK-BORDER");
    expect(lockLine?.[5]).toBe(10);
    expect(lockLine?.[6]).toBe(7);
    expect(lockLine?.[7]).toBe(890);
    expect(lockLine?.[8]).toBe(6230);
    expect(table[table.length - 1][0]).toBe("Итого с НДС");
    expect(table[table.length - 1][8]).toBe(warehouseTotals(draftDeficit).viewSum);
    expect(table.slice(1, -1).every((line) => Number(line[6]) > 0)).toBe(true);
  });

  it("для пустого склада отдаёт корректный xlsx с нулевым итогом", async () => {
    await prisma.settings.create({ data: { id: "main" } });
    const coverage = await warehouseCoverage();
    expect(coverage.rows).toEqual([]);
    const table = parseExport(buildWarehouseExportXlsx(buildWarehouseStockRows([], coverage.rows, "deficit"), "deficit"));
    expect(table[0][8]).toBe("Сумма (с НДС)");
    expect(table[table.length - 1]).toEqual(["Итого с НДС", "", "", "", "", "", "", "", 0]);
  });
});
