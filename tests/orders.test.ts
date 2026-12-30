import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OrderUpdateError, updateOrderRecord } from "../src/lib/orders";
import { ClientDeleteError, deleteClientRecord } from "../src/lib/clients";
import { activeCoverage, draftCoverage, draftShopLoad, inWorkShopLoad, orderCoverage } from "../src/lib/planning";
import { prisma } from "../src/lib/prisma";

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
  const manager = await prisma.user.create({
    data: {
      login: "manager",
      passwordHash: "x",
      name: "Менеджер",
      role: "MANAGER",
    },
  });
  const first = await prisma.client.create({ data: { name: "ООО «Промклимат»" } });
  const second = await prisma.client.create({ data: { name: "АО «Северщит»" } });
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
        create: [{ name: "Замок", unit: "шт", qtyKd: 2, qtyFact: 2, price: 1, stockSku: "HW-LOCK-BORDER" }],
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
      reserved: 0,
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
    },
  });
  await prisma.stockItem.create({
    data: {
      sku: "HW-LOCK-BORDER",
      kind: "HARDWARE",
      name: "Замок BORDER",
      unit: "шт",
      qty: 3,
    },
  });
  const draft = await prisma.order.create({
    data: {
      number: "KROSSY-KD",
      clientId: first.id,
      status: "DRAFT",
      comment: "черновик",
      items: { create: [{ productId: product.id, qty: 2, salePrice: 1000 }] },
      pendingItems: { create: [{ name: "Позиция без КД", qty: 5 }] },
    },
    include: { items: true },
  });
  const confirmed = await prisma.order.create({
    data: {
      number: "З-2026-015",
      clientId: first.id,
      status: "CONFIRMED",
      items: { create: [{ productId: product.id, qty: 2, salePrice: 1000 }] },
    },
  });
  return { manager, first, second, product, draft, confirmed };
}

describe("редактирование заказа и дефицит материалов", () => {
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

  it("назначает существующего клиента и сохраняет поля заказа", async () => {
    const { second, draft } = await seedFixture();
    const updated = await updateOrderRecord(
      draft.id,
      {
        number: "KROSSY-KD",
        clientId: second.id,
        invoice1c: "СЧ-000200",
        dueDate: new Date("2027-03-01T00:00:00.000Z"),
        comment: "клиент назначен из справочника",
        status: "DRAFT",
      },
      { role: "MANAGER" },
    );
    expect(updated.client.name).toBe("АО «Северщит»");
    expect(updated.invoice1c).toBe("СЧ-000200");
    expect(updated.comment).toBe("клиент назначен из справочника");
    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: draft.id },
      include: { client: true, pendingItems: true },
    });
    expect(stored.clientId).toBe(second.id);
    expect(stored.pendingItems).toHaveLength(1);
    expect(stored.pendingItems[0].qty).toBe(5);
  });

  it("отклоняет несуществующего клиента и не меняет заказ", async () => {
    const { first, draft } = await seedFixture();
    await expect(
      updateOrderRecord(
        draft.id,
        {
          number: "KROSSY-KD",
          clientId: "missing-client-id",
          invoice1c: null,
          dueDate: null,
          comment: null,
        },
        { role: "DIRECTOR" },
      ),
    ).rejects.toMatchObject({ message: "Клиент не найден в справочнике" } satisfies Partial<OrderUpdateError>);
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: draft.id } });
    expect(stored.clientId).toBe(first.id);
  });

  it("запрещает правку роли без доступа к заказам", async () => {
    const { second, draft } = await seedFixture();
    await expect(
      updateOrderRecord(
        draft.id,
        {
          number: "KROSSY-KD",
          clientId: second.id,
          invoice1c: null,
          dueDate: null,
          comment: null,
        },
        { role: "ENGINEER" },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("считает дефицит заказа таблицей и не включает черновик в общий складской дефицит", async () => {
    const { draft } = await seedFixture();
    const orderRows = await orderCoverage(draft.id);
    const locks = orderRows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(locks).toBeTruthy();
    expect(locks?.qty).toBe(4);
    expect(locks?.available).toBe(3);
    expect(locks?.deficit).toBe(1);
    expect(locks?.ok).toBe(false);
    expect(locks?.grade).toBeNull();
    expect(orderRows.some((row) => row.sku === "MET-OC-15" && row.thicknessMm === 1.5)).toBe(true);

    const warehouse = await activeCoverage();
    expect(warehouse.orders.map((o) => o.number)).toEqual(["З-2026-015"]);
    expect(warehouse.orders.some((o) => o.number === "KROSSY-KD")).toBe(false);
    const activeLocks = warehouse.rows.find((row) => row.sku === "HW-LOCK-BORDER");
    expect(activeLocks?.qty).toBe(4);
    expect(activeLocks?.deficit).toBe(1);
    expect(activeLocks?.ok).toBe(false);

    const drafts = await draftCoverage();
    expect(drafts.orders.map((o) => o.number)).toEqual(["KROSSY-KD"]);
  });

  it("считает загрузку сводки по заказам в работе и отдельно по черновикам", async () => {
    await seedFixture();
    const inWork = await inWorkShopLoad();
    const drafts = await draftShopLoad();
    expect(inWork.orders.map((o) => o.number)).toEqual(["З-2026-015"]);
    expect(drafts.orders.map((o) => o.number)).toEqual(["KROSSY-KD"]);
    expect(inWork.itemQty).toBe(2);
    expect(drafts.itemQty).toBe(2);
    expect(inWork.plan).toBeTruthy();
    expect(drafts.plan).toBeTruthy();
    expect(inWork.plan!.productionManHours).toBeGreaterThan(0);
    expect(inWork.plan!.assemblyManHours).toBeGreaterThanOrEqual(0);
    expect(drafts.plan!.production.some((s) => s.key === "assembly")).toBe(false);
  });

  it("удаляет клиента без заказов и блокирует клиента с заказами", async () => {
    const { first } = await seedFixture();
    const free = await prisma.client.create({ data: { name: "Свободный клиент" } });
    await deleteClientRecord(free.id, { role: "MANAGER" });
    expect(await prisma.client.findUnique({ where: { id: free.id } })).toBeNull();

    await expect(deleteClientRecord(first.id, { role: "DIRECTOR" })).rejects.toMatchObject({
      message: "Нельзя удалить клиента: к нему привязаны заказы (2 шт.). Сначала переназначьте клиента в этих заказах.",
    } satisfies Partial<ClientDeleteError>);
    expect(await prisma.client.findUnique({ where: { id: first.id } })).toBeTruthy();
  });
});
