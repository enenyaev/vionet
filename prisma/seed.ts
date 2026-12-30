import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ASSEMBLY_OPS, HARDWARE, LASER_NORMS, SHKAF_PARTS } from "./seed-data";
import { seedKrossy } from "./seed-krossy";
import { orderNeed } from "../src/lib/planning";

const prisma = new PrismaClient();

async function main() {
  const existing = await prisma.product.findUnique({
    where: { code: "Shkaf_1400_700_650" },
  });
  if (existing) {
    console.log("Базовая модель шкафа уже есть, повторный seed шкафа пропущен.");
    await seedKrossy(prisma);
    return;
  }

  const password = await bcrypt.hash("demo", 10);
  const users = [
    { login: "director", name: "Руководитель", role: "DIRECTOR" as const },
    { login: "manager", name: "Менеджер", role: "MANAGER" as const },
    { login: "engineer", name: "Конструктор", role: "ENGINEER" as const },
    { login: "warehouse", name: "Кладовщик", role: "WAREHOUSE" as const },
    { login: "master", name: "Мастер цеха", role: "MASTER" as const },
  ];
  for (const u of users) {
    await prisma.user.create({
      data: { ...u, passwordHash: password },
    });
  }

  await prisma.settings.create({
    data: {
      id: "main",
      colorChangeMin: 25,
    },
  });
  for (const n of LASER_NORMS) {
    await prisma.laserNorm.create({ data: n });
  }

  const product = await prisma.product.create({
    data: {
      code: "Shkaf_1400_700_650",
      name: "Шкаф Shkaf_1400_700_650",
      dimensions: "1400 × 700 × 650",
      material: "Оцинкованная сталь",
      ral: "RAL 7035",
      paintKg: 2.5,
      notes:
        "Типовое изделие из расчётной модели заказчика: 102 детали, 23 уникальных DXF, покраска RAL 7035.",
      parts: {
        create: SHKAF_PARTS.map((p, i) => ({
          code: p.code,
          name: p.name,
          material: "Оц. сталь",
          thicknessMm: p.thicknessMm,
          qtyPerProduct: p.qty,
          dxfFile: p.dxf,
          widthMm: p.w,
          heightMm: p.h,
          blankAreaM2: p.blank,
          netAreaM2: p.net,
          cutLengthM: p.cut,
          closedContours: p.closed,
          openCuts: p.open,
          pierces: p.pierces,
          bends: p.bends,
          paintAreaM2: p.net * 2,
          painted: true,
          coating: "RAL 7035",
          paintAreaIfAll08psM2: p.net * 2,
          inCalc: true,
          route: p.thicknessMm > 1.5 ? "LASER2" : "AUTO",
          notes: p.notes,
          sortOrder: i + 1,
        })),
      },
      assemblyOps: { create: ASSEMBLY_OPS },
      hardware: {
        create: HARDWARE.map((h) => ({
          name: h.name,
          unit: h.unit,
          qtyKd: h.qtyKd,
          qtyFact: h.qtyFact,
          price: h.price,
          comment: h.comment,
          stockSku: h.sku,
        })),
      },
    },
  });

  const metals = [
    { sku: "MET-OC-05", name: "Лист оц. 0,5×1250×2500", thicknessMm: 0.5, qty: 18, price: 1450 },
    { sku: "MET-OC-10", name: "Лист оц. 1,0×1250×2500", thicknessMm: 1.0, qty: 12, price: 2100 },
    { sku: "MET-OC-15", name: "Лист оц. 1,5×1250×2500", thicknessMm: 1.5, qty: 40, price: 2850 },
    { sku: "MET-OC-20", name: "Лист оц. 2,0×1250×2500", thicknessMm: 2.0, qty: 8, price: 3600 },
    { sku: "MET-OC-30", name: "Лист оц. 3,0×1250×2500", thicknessMm: 3.0, qty: 4, price: 5100 },
  ];
  for (const m of metals) {
    await prisma.stockItem.create({
      data: {
        sku: m.sku,
        kind: "METAL",
        name: m.name,
        unit: "лист",
        grade: "оц. сталь",
        thicknessMm: m.thicknessMm,
        format: "1250×2500",
        qty: m.qty,
        price: m.price,
        minQty: 4,
      },
    });
  }
  await prisma.stockItem.create({
    data: {
      sku: "PAINT-7035",
      kind: "PAINT",
      name: "Порошковая краска RAL 7035",
      unit: "кг",
      ral: "RAL 7035",
      qty: 18,
      price: 480,
      minQty: 5,
    },
  });
  await prisma.stockItem.create({
    data: {
      sku: "PAINT-7016",
      kind: "PAINT",
      name: "Порошковая краска RAL 7016",
      unit: "кг",
      ral: "RAL 7016",
      qty: 6,
      price: 510,
      minQty: 3,
    },
  });
  for (const h of HARDWARE) {
    const fact = h.qtyFact ?? h.qtyKd ?? 0;
    await prisma.stockItem.create({
      data: {
        sku: h.sku,
        kind: "HARDWARE",
        name: h.name,
        unit: h.unit,
        qty: Math.max(fact * 8, 10),
        price: h.price,
        minQty: fact * 2,
      },
    });
  }
  // искусственный дефицит замков для демонстрации подсветки
  await prisma.stockItem.update({
    where: { sku: "HW-LOCK-BORDER" },
    data: { qty: 3 },
  });

  const client = await prisma.client.create({
    data: {
      name: "ООО «Промклимат»",
      inn: "7701234567",
      phone: "+7 495 120-40-50",
      email: "zakaz@promklimat.example",
      comment: "Типовые шкафы под кондиционеры",
    },
  });
  await prisma.client.create({
    data: {
      name: "АО «Северщит»",
      inn: "7801987654",
      phone: "+7 812 330-11-22",
      email: "office@severschit.example",
    },
  });

  const manager = await prisma.user.findUniqueOrThrow({ where: { login: "manager" } });
  const order = await prisma.order.create({
    data: {
      number: "З-2026-014",
      clientId: client.id,
      invoice1c: "СЧ-000148",
      dueDate: new Date("2027-01-20"),
      status: "IN_PRODUCTION",
      stage: "LASER1",
      comment: "Пилотная партия по расчётной модели шкафа.",
      launchedAt: new Date(),
      items: {
        create: [{ productId: product.id, qty: 2, salePrice: 86500 }],
      },
      comments: {
        create: [
          {
            userId: manager.id,
            text: "КД согласована, цвет RAL 7035. Оплаты ведутся в 1С.",
          },
        ],
      },
    },
  });

  const stages: { stage: "LASER1" | "LASER2" | "KPP" | "BEND" | "WELD" | "PAINT_HANG" | "PAINT_SPRAY" | "ASSEMBLY"; title: string; planMin: number }[] = [
    { stage: "LASER1", title: "Лазер №1 — 2 кВт", planMin: 95 },
    { stage: "LASER2", title: "Лазер №2 — 3 кВт", planMin: 8 },
    { stage: "BEND", title: "Гибка", planMin: 95 },
    { stage: "WELD", title: "Сварка и зачистка", planMin: 90 },
    { stage: "PAINT_HANG", title: "Покраска: навеска и съём", planMin: 34 },
    { stage: "PAINT_SPRAY", title: "Покраска: напыление и печь", planMin: 122 },
    { stage: "ASSEMBLY", title: "Финальная сборка", planMin: 343 },
  ];
  for (const s of stages) {
    await prisma.productionTask.create({
      data: {
        orderId: order.id,
        stage: s.stage,
        title: `${order.number}: ${s.title}`,
        planMin: s.planMin,
        status: s.stage === "LASER1" ? "IN_PROGRESS" : "QUEUED",
        startedAt: s.stage === "LASER1" ? new Date() : null,
      },
    });
  }

  const need = await orderNeed(order.id);
  for (const line of need) {
    const item = await prisma.stockItem.findUnique({ where: { sku: line.sku } });
    if (!item) continue;
    await prisma.stockItem.update({
      where: { id: item.id },
      data: { reserved: item.reserved + line.qty },
    });
    await prisma.stockMove.create({
      data: {
        itemId: item.id,
        orderId: order.id,
        type: "RESERVE",
        qty: line.qty,
        comment: `Резерв под ${order.number}`,
      },
    });
  }

  const master = await prisma.user.findUniqueOrThrow({ where: { login: "master" } });
  await prisma.timeLog.create({
    data: {
      orderId: order.id,
      userId: master.id,
      stage: "LASER1",
      machine: "Лазер №1 — 2 кВт",
      partCode: "001",
      operation: "резка боковины",
      qty: 1,
      thicknessMm: 1.5,
      cutLengthM: 8.679,
      pierces: 38,
      planMin: 1.6,
      factMin: 1.9,
      comment: "Стартовый замер для калибровки, норма ещё не заменена.",
    },
  });

  await prisma.order.create({
    data: {
      number: "З-2026-015",
      clientId: client.id,
      invoice1c: "СЧ-000151",
      dueDate: new Date("2027-02-05"),
      status: "CONFIRMED",
      stage: "LASER1",
      comment: "Ожидает запуска в цех после проверки склада.",
      items: { create: [{ productId: product.id, qty: 4, salePrice: 84900 }] },
    },
  });

  console.log("Seed готов: изделие Shkaf_1400_700_650, заказы, склад, пользователи.");
  await seedKrossy(prisma);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
