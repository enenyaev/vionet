import { prisma } from "./prisma";
import { calculatePlan } from "./calc";
import { calculateCost } from "./cost";
import { findShortages, sheetsNeeded, type NeedLine } from "./warehouse";
import type { CalcPart, CalcSettings, HardwareInput, LaserNormRow } from "./types";
import type { Part, Settings } from "@prisma/client";

export function toCalcSettings(s: Settings): CalcSettings {
  return { ...s };
}

export function toCalcPart(p: Part): CalcPart {
  return {
    code: p.code,
    name: p.name,
    qtyPerProduct: p.qtyPerProduct,
    thicknessMm: p.thicknessMm,
    widthMm: p.widthMm,
    heightMm: p.heightMm,
    blankAreaM2: p.blankAreaM2,
    netAreaM2: p.netAreaM2,
    cutLengthM: p.cutLengthM,
    pierces: p.pierces,
    bends: p.bends,
    paintAreaM2: p.paintAreaM2,
    inCalc: p.inCalc,
    route: p.route,
  };
}

export async function loadNorms() {
  const [settings, laserNorms] = await Promise.all([
    prisma.settings.findUniqueOrThrow({ where: { id: "main" } }),
    prisma.laserNorm.findMany(),
  ]);
  return {
    settings,
    calcSettings: toCalcSettings(settings),
    laserNorms: laserNorms.map(
      (n): LaserNormRow => ({
        machine: n.machine as "LASER1" | "LASER2",
        thicknessMm: n.thicknessMm,
        speedMPerMin: n.speedMPerMin,
        pierceSec: n.pierceSec,
      }),
    ),
  };
}

export async function planProduct(productId: string, batchQty: number, salePrice = 0) {
  const product = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    include: { parts: true, assemblyOps: { orderBy: { seq: "asc" } }, hardware: true },
  });
  const { settings, calcSettings, laserNorms } = await loadNorms();
  const parts = product.parts.map(toCalcPart);
  const ops = product.assemblyOps.map((o) => ({
    seq: o.seq,
    name: o.name,
    qty: o.qty,
    unit: o.unit,
    normMin: o.normMin,
  }));
  const plan = calculatePlan({
    parts,
    ops,
    batchQty,
    settings: calcSettings,
    laserNorms,
  });
  const paint = await prisma.stockItem.findFirst({
    where: { kind: "PAINT", ral: product.ral },
  });
  const metals = await prisma.stockItem.findMany({ where: { kind: "METAL" } });
  const hardware: HardwareInput[] = product.hardware.map((h) => ({
    name: h.name,
    unit: h.unit,
    qtyKd: h.qtyKd,
    qtyFact: h.qtyFact,
    price: h.price,
  }));
  const metalPrices = metals.map((m) => {
    const area = sheetArea(m.format);
    const kg = area * (m.thicknessMm ?? 1.5) * settings.metalDensity;
    return {
      thicknessMm: m.thicknessMm ?? 1.5,
      pricePerKg: kg > 0 ? m.price / kg : 0,
    };
  });
  const cost = calculateCost({
    parts,
    hardware,
    plan,
    settings: calcSettings,
    batchQty,
    paintKgPerProduct: product.paintKg,
    paintPricePerKg: paint?.price ?? 0,
    metalPrices,
    salePrice,
  });
  return { product, plan, cost, settings };
}

export function sheetArea(format?: string | null) {
  if (!format) return 1.25 * 2.5;
  const m = format.replace(",", ".").match(/(\d+(?:\.\d+)?)\s*[xх×]\s*(\d+(?:\.\d+)?)/i);
  if (!m) return 1.25 * 2.5;
  return (Number(m[1]) * Number(m[2])) / 1e6;
}

export async function materialNeed(productId: string, qty: number): Promise<NeedLine[]> {
  const product = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    include: { parts: true, hardware: true },
  });
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: "main" } });
  const stock = await prisma.stockItem.findMany();
  const need: NeedLine[] = [];

  const byTh = new Map<number, number>();
  for (const p of product.parts.filter((x) => x.inCalc)) {
    byTh.set(
      p.thicknessMm,
      (byTh.get(p.thicknessMm) ?? 0) + p.blankAreaM2 * p.qtyPerProduct * qty,
    );
  }
  for (const [th, area] of byTh) {
    const item =
      stock.find((s) => s.kind === "METAL" && s.thicknessMm === th) ??
      stock.find((s) => s.kind === "METAL");
    if (!item) continue;
    const sheets = sheetsNeeded(area, sheetArea(item.format), settings.scrapPct);
    need.push({ sku: item.sku, name: item.name, qty: sheets, unit: item.unit });
  }

  const paint = stock.find((s) => s.kind === "PAINT" && s.ral === product.ral);
  if (paint) {
    need.push({
      sku: paint.sku,
      name: paint.name,
      qty: product.paintKg * qty,
      unit: paint.unit,
    });
  }

  for (const h of product.hardware) {
    const q = (h.qtyFact ?? h.qtyKd ?? 0) * qty;
    if (q <= 0) continue;
    const item =
      stock.find((s) => s.sku === h.stockSku) ??
      stock.find((s) => s.kind === "HARDWARE" && s.name === h.name);
    if (!item) continue;
    need.push({ sku: item.sku, name: item.name, qty: q, unit: item.unit });
  }
  return need;
}

export async function orderNeed(orderId: string) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true },
  });
  const merged = new Map<string, NeedLine>();
  for (const item of order.items) {
    const lines = await materialNeed(item.productId, item.qty);
    for (const line of lines) {
      const prev = merged.get(line.sku);
      if (prev) prev.qty += line.qty;
      else merged.set(line.sku, { ...line });
    }
  }
  return [...merged.values()];
}

export async function orderShortages(orderId: string) {
  const need = await orderNeed(orderId);
  const stock = await prisma.stockItem.findMany();
  const ownMoves = await prisma.stockMove.findMany({
    where: { orderId, type: { in: ["RESERVE", "UNRESERVE", "ISSUE"] } },
  });
  const ownReserved = new Map<string, number>();
  for (const m of ownMoves) {
    const sign = m.type === "RESERVE" ? 1 : -1;
    ownReserved.set(m.itemId, (ownReserved.get(m.itemId) ?? 0) + sign * m.qty);
  }
  return findShortages(
    need,
    stock.map((s) => ({
      sku: s.sku,
      name: s.name,
      qty: s.qty,
      reserved: Math.max(0, s.reserved - (ownReserved.get(s.id) ?? 0)),
      unit: s.unit,
    })),
  );
}

export async function activeShortages() {
  const orders = await prisma.order.findMany({
    where: { status: { in: ["CONFIRMED", "IN_PRODUCTION", "ASSEMBLY"] } },
  });
  const merged = new Map<string, NeedLine>();
  for (const o of orders) {
    const lines = await orderNeed(o.id);
    for (const line of lines) {
      const prev = merged.get(line.sku);
      if (prev) prev.qty += line.qty;
      else merged.set(line.sku, { ...line });
    }
  }
  const stock = await prisma.stockItem.findMany();
  return findShortages(
    [...merged.values()],
    stock.map((s) => ({
      sku: s.sku,
      name: s.name,
      qty: s.qty,
      reserved: 0,
      unit: s.unit,
    })),
  );
}
