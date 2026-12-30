import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ProductUpdateError, updateProductRecord } from "../src/lib/products";
import { prisma } from "../src/lib/prisma";

async function resetDb() {
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.part.deleteMany();
  await prisma.product.deleteMany();
  await prisma.client.deleteMany();
}

async function seedProducts() {
  const first = await prisma.product.create({
    data: {
      code: "K-1U-3",
      name: "Корпус кросса 1U",
      dimensions: "1U",
      material: "08пс",
      ral: "RAL 7035",
      paintKg: 0.2,
      notes: "исходное примечание",
      weldMinPerProduct: 4,
      pressMinPerProduct: 1.5,
      parts: {
        create: [
          {
            code: "001",
            name: "Панель",
            material: "08пс",
            thicknessMm: 1,
            qtyPerProduct: 1,
            widthMm: 100,
            heightMm: 100,
            blankAreaM2: 0.01,
            netAreaM2: 0.01,
            cutLengthM: 0.4,
            paintAreaM2: 0.02,
          },
        ],
      },
    },
    include: { parts: true },
  });
  const second = await prisma.product.create({
    data: {
      code: "Shkaf_1400_700_650",
      name: "Шкаф",
      dimensions: "1400 × 700 × 650",
      material: "Оцинкованная сталь",
      ral: "RAL 7035",
    },
  });
  const client = await prisma.client.create({ data: { name: "Клиент изделия" } });
  const order = await prisma.order.create({
    data: {
      number: "З-PROD-1",
      clientId: client.id,
      items: { create: [{ productId: first.id, qty: 3, salePrice: 0 }] },
    },
  });
  return { first, second, order };
}

const baseInput = {
  name: "Корпус кросса 1U",
  dimensions: "1U",
  material: "08пс",
  ral: "RAL 7035",
  paintKg: 0.2,
  notes: "исходное примечание",
  weldMinPerProduct: 4,
  pressMinPerProduct: 1.5,
  weldNormEstimated: false,
  assemblyNormEstimated: false,
  paintAreaIfAll08psM2: 0,
};

describe("редактирование изделия", () => {
  beforeAll(() => {
    execSync("npx prisma db push --skip-generate", { stdio: "pipe", env: process.env });
  });

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("меняет артикул и карточку, не отвязывая детали и заказ", async () => {
    const { first } = await seedProducts();
    const updated = await updateProductRecord(
      first.id,
      {
        ...baseInput,
        code: "K-1U-3-NEW",
        name: "Корпус кросса 1U обновлённый",
        notes: "новое описание",
        paintKg: 0.35,
      },
      { role: "ENGINEER" },
    );
    expect(updated.code).toBe("K-1U-3-NEW");
    expect(updated.name).toBe("Корпус кросса 1U обновлённый");
    expect(updated.notes).toBe("новое описание");
    const stored = await prisma.product.findUniqueOrThrow({
      where: { id: first.id },
      include: { parts: true, orderItems: true },
    });
    expect(stored.parts).toHaveLength(1);
    expect(stored.parts[0].code).toBe("001");
    expect(stored.orderItems).toHaveLength(1);
    expect(stored.orderItems[0].qty).toBe(3);
  });

  it("запрещает дубликат артикула и оставляет исходный код", async () => {
    const { first } = await seedProducts();
    await expect(
      updateProductRecord(
        first.id,
        { ...baseInput, code: "Shkaf_1400_700_650" },
        { role: "DIRECTOR" },
      ),
    ).rejects.toMatchObject({
      message: "Артикул «Shkaf_1400_700_650» уже занят изделием «Шкаф»",
    } satisfies Partial<ProductUpdateError>);
    const stored = await prisma.product.findUniqueOrThrow({ where: { id: first.id } });
    expect(stored.code).toBe("K-1U-3");
  });
});
