import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";

type KrossyPart = {
  code: string;
  name: string;
  material: string;
  thicknessMm: number;
  qtyPerProduct: number;
  dxfFile: string;
  widthMm: number;
  heightMm: number;
  blankAreaM2: number;
  netAreaM2: number;
  cutLengthM: number;
  closedContours: number;
  openCuts: number;
  pierces: number;
  bends: number;
  bendsSource?: string;
  paintAreaM2: number;
  painted: boolean;
  coating: string;
  paintAreaIfAll08psM2?: number;
  inCalc: boolean;
  route: "AUTO" | "LASER1" | "LASER2" | "KPP";
  notes: string;
};

type KrossyProduct = {
  code: string;
  name: string;
  folder: string;
  orderQty: number;
  ral: string;
  material: string;
  dimensions: string;
  notes: string;
  parts: KrossyPart[];
  hardware: { name: string; qty: number }[];
  perProduct: {
    paintAreaM2: number;
    paintAreaIfAll08psM2: number;
    weldMin: number;
    pressMin: number;
    assemblyMin: number;
  };
};

type QuantityLine = {
  line: number;
  name: string;
  qty: number;
  qtyNote: string | null;
  productCode: string | null;
  match: string;
};

type KrossyFile = {
  meta: {
    orderSuggestion: { number: string; comment: string; status: string };
    assumptions: string[];
  };
  quantityLines: QuantityLine[];
  matching: {
    missingKdLines: { line: number; name: string; qty: number; note: string }[];
    missingKdQty: number;
  };
  products: KrossyProduct[];
  orderItems: { productCode: string; name: string; qty: number; salePrice: number }[];
};

const ORDER_NUMBER = "KROSSY-KD";

function loadAnalysis(): KrossyFile {
  const file = path.join(process.cwd(), "data", "krossy_analysis.json");
  return JSON.parse(readFileSync(file, "utf8")) as KrossyFile;
}

function hardwareSku(name: string) {
  return `HW-K-${createHash("sha1").update(name).digest("hex").slice(0, 10).toUpperCase()}`;
}

function partCode(productCode: string, part: KrossyPart, index: number) {
  const raw = (part.code || "").trim();
  return raw || `${productCode}-${String(index + 1).padStart(2, "0")}`;
}

function sourceNote(lines: QuantityLine[], productCode: string) {
  const matched = lines.filter((l) => l.productCode === productCode);
  if (!matched.length) return null;
  if (matched.length === 1 && !matched[0].qtyNote) {
    return `строка ${matched[0].line} исходного перечня`;
  }
  const bits = matched.map((l) =>
    l.qtyNote ? `стр. ${l.line}: ${l.qty} (${l.qtyNote})` : `стр. ${l.line}: ${l.qty}`,
  );
  return `объединено: ${bits.join(" + ")}`;
}

function groupedPending(lines: QuantityLine[]) {
  const missing = lines.filter((l) => !l.productCode);
  const groups = new Map<string, QuantityLine[]>();
  for (const line of missing) {
    const list = groups.get(line.name) ?? [];
    list.push(line);
    groups.set(line.name, list);
  }
  return [...groups.entries()].map(([name, rows], i) => {
    const qty = rows.reduce((s, r) => s + r.qty, 0);
    const sourceLines = rows.map((r) => r.line).join(", ");
    const notes = rows
      .map((r) => r.qtyNote || (r.match !== "нет в архиве" ? r.match : null))
      .filter(Boolean);
    const qtyBits =
      rows.length > 1 ? rows.map((r) => `${r.qty}`).join("+") : null;
    const note = [
      "ожидает КД, в расчёт металла и загрузки не входит",
      qtyBits ? `исходные строки ${sourceLines}: ${qtyBits}` : `исходная строка ${sourceLines}`,
      ...notes,
    ].join(". ");
    return { name, qty, note, sourceLines, sortOrder: i + 1 };
  });
}

export async function seedKrossy(prisma: PrismaClient) {
  const existingOrder = await prisma.order.findUnique({ where: { number: ORDER_NUMBER } });
  const existingProduct = await prisma.product.findUnique({ where: { code: "K-ZAGL" } });
  if (existingOrder && existingProduct) {
    console.log("Перечень оптических кроссов уже есть, повторный seed пропущен.");
    return;
  }

  const data = loadAnalysis();
  const paintKgPerM2 = 0.15;

  const metals = [
    { sku: "MET-08-08", name: "Лист 08пс 0,8×1250×2500", thicknessMm: 0.8, qty: 20, price: 1680, grade: "08пс" },
    { sku: "MET-08-10", name: "Лист 08пс 1,0×1250×2500", thicknessMm: 1.0, qty: 80, price: 1980, grade: "08пс" },
    { sku: "MET-08-15", name: "Лист 08пс 1,5×1250×2500", thicknessMm: 1.5, qty: 24, price: 2720, grade: "08пс" },
    { sku: "MET-08-20", name: "Лист 08пс 2,0×1250×2500", thicknessMm: 2.0, qty: 8, price: 3480, grade: "08пс" },
    { sku: "MET-OC-10", name: "Лист оц. 1,0×1250×2500", thicknessMm: 1.0, qty: 12, price: 2100, grade: "оц. сталь" },
  ];
  for (const m of metals) {
    await prisma.stockItem.upsert({
      where: { sku: m.sku },
      update: {},
      create: {
        sku: m.sku,
        kind: "METAL",
        name: m.name,
        unit: "лист",
        grade: m.grade,
        thicknessMm: m.thicknessMm,
        format: "1250×2500",
        qty: m.qty,
        price: m.price,
        minQty: 4,
      },
    });
  }

  const hardwareNames = new Set<string>();
  for (const product of data.products) {
    for (const h of product.hardware) hardwareNames.add(h.name);
  }
  for (const name of hardwareNames) {
    const sku = hardwareSku(name);
    await prisma.stockItem.upsert({
      where: { sku },
      update: {},
      create: {
        sku,
        kind: "HARDWARE",
        name,
        unit: "шт",
        qty: 0,
        price: 0,
        minQty: 0,
      },
    });
  }

  const productIds = new Map<string, string>();
  for (const src of data.products) {
    const already = await prisma.product.findUnique({ where: { code: src.code } });
    if (already) {
      productIds.set(src.code, already.id);
      continue;
    }
    const painted = src.perProduct.paintAreaM2 > 0;
    const created = await prisma.product.create({
      data: {
        code: src.code,
        name: src.name,
        dimensions: src.dimensions || src.folder,
        material: src.material,
        ral: src.ral,
        paintKg: painted ? src.perProduct.paintAreaM2 * paintKgPerM2 : 0,
        weldMinPerProduct: src.perProduct.weldMin,
        pressMinPerProduct: src.perProduct.pressMin,
        weldNormEstimated: true,
        assemblyNormEstimated: true,
        paintAreaIfAll08psM2: src.perProduct.paintAreaIfAll08psM2,
        notes: [
          src.notes,
          `Папка КД: ${src.folder}.`,
          "Нормы сварки/запрессовки и сборки оценочные: в КД хронометража нет, норматив шкафа 40 мин не применяется.",
          painted
            ? "Покраска RAL 7035 шагрень только для деталей, где покрытие указано в КД."
            : "Покрытие в КД не указано: в базовый расчёт покраска не входит. Сценарий «красить все детали из 08пс» показан отдельно.",
        ]
          .filter(Boolean)
          .join(" "),
        parts: {
          create: src.parts.map((p, i) => ({
            code: partCode(src.code, p, i),
            name: p.name,
            material: p.material,
            thicknessMm: p.thicknessMm,
            qtyPerProduct: p.qtyPerProduct,
            dxfFile: p.dxfFile,
            widthMm: p.widthMm,
            heightMm: p.heightMm,
            blankAreaM2: p.blankAreaM2,
            netAreaM2: p.netAreaM2,
            cutLengthM: p.cutLengthM,
            closedContours: p.closedContours,
            openCuts: p.openCuts,
            pierces: p.pierces,
            bends: p.bends,
            paintAreaM2: p.paintAreaM2,
            painted: p.painted,
            coating: p.coating,
            paintAreaIfAll08psM2:
              p.paintAreaIfAll08psM2 ??
              (p.material.includes("08пс") ? p.netAreaM2 * 2 : p.paintAreaM2),
            bendsSource: p.bendsSource ?? null,
            inCalc: p.inCalc,
            route: p.route,
            notes: [p.notes, p.bendsSource, p.coating].filter(Boolean).join(". "),
            sortOrder: i + 1,
          })),
        },
        assemblyOps: {
          create: [
            {
              seq: 1,
              name:
                src.perProduct.assemblyMin > 0
                  ? "Финальная сборка / комплектация и упаковка"
                  : "Финальная сборка не требуется",
              basis:
                "Оценочная норма из разбора КД, отдельно от производственного контура. Можно править.",
              qty: 1,
              unit: "изд.",
              normMin: src.perProduct.assemblyMin,
            },
          ],
        },
        hardware: {
          create: src.hardware.map((h) => ({
            name: h.name,
            unit: "шт",
            qtyKd: h.qty,
            qtyFact: h.qty,
            price: 0,
            comment: "по спецификации КД, цена не задана",
            stockSku: hardwareSku(h.name),
          })),
        },
      },
    });
    productIds.set(src.code, created.id);
  }

  if (existingOrder) {
    console.log("Изделия кроссов дозаполнены, заказ KROSSY-KD уже существует.");
    return;
  }

  let client = await prisma.client.findFirst({
    where: { name: "Перечень КД оптических кроссов" },
  });
  if (!client) {
    client = await prisma.client.create({
      data: {
        name: "Перечень КД оптических кроссов",
        comment: "Отдельный черновик по архиву КД: кроссы, коробки ОКН/КОН и планки.",
      },
    });
  }

  const pending = groupedPending(data.quantityLines);
  const manager = await prisma.user.findUnique({ where: { login: "manager" } });
  const comment = [
    data.meta.orderSuggestion.comment.replace(/\.?$/, "."),
    `В расчёт включены 19 изделий и 21 784 шт. Ещё ${data.matching.missingKdQty} шт. ожидают КД и в металл/загрузку не входят.`,
    ...data.meta.assumptions,
  ].join(" ");

  await prisma.order.create({
    data: {
      number: ORDER_NUMBER,
      clientId: client.id,
      status: "DRAFT",
      stage: "LASER1",
      comment,
      items: {
        create: data.orderItems.map((item) => ({
          productId: productIds.get(item.productCode)!,
          qty: item.qty,
          salePrice: item.salePrice,
          sourceNote: sourceNote(data.quantityLines, item.productCode),
        })),
      },
      pendingItems: { create: pending },
      comments: manager
        ? {
            create: [
              {
                userId: manager.id,
                text: "Черновик отдельного перечня. Позиции без КД видны в заказе, но не запускают резку и не резервируют металл.",
              },
            ],
          }
        : undefined,
    },
  });

  console.log(
    `Seed кроссов готов: ${data.products.length} изделий, заказ ${ORDER_NUMBER}, без КД ${data.matching.missingKdQty} шт.`,
  );
}
