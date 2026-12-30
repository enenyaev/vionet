import { prisma } from "./prisma";
import { calculatePlan, combineOrderPlans } from "./calc";
import { calculateCost, type CostBreakdown } from "./cost";
import { coverageRows, sheetsNeeded, type CoverageRow, type NeedLine } from "./warehouse";
import { DRAFT_STATUSES, IN_WORK_STATUSES, OPEN_ORDER_STATUSES } from "./order-status";
import type { OrderStatus, Part, Settings } from "@prisma/client";
import type { CalcPart, CalcSettings, HardwareInput, LaserNormRow } from "./types";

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
    paintAreaIfAll08psM2: p.paintAreaIfAll08psM2,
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
    weldMinPerProduct: product.weldMinPerProduct,
    pressMinPerProduct: product.pressMinPerProduct,
  });
  const paintRal = product.ral.includes("7035") ? "RAL 7035" : product.ral;
  const paint = await prisma.stockItem.findFirst({
    where: { kind: "PAINT", ral: paintRal },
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

function metalFamily(material: string): "08ps" | "oc" | "other" {
  const m = material.toLowerCase();
  if (m.includes("08пс") || m.includes("08ps")) return "08ps";
  if (m.includes("оц") || m.includes("оцинк")) return "oc";
  return "other";
}

function findMetalStock(
  stock: { kind: string; sku: string; name: string; grade: string | null; thicknessMm: number | null; format: string | null; unit: string }[],
  thicknessMm: number,
  material: string,
) {
  const family = metalFamily(material);
  const sameTh = stock.filter((s) => s.kind === "METAL" && s.thicknessMm === thicknessMm);
  const byFamily = sameTh.find((s) => {
    const hay = `${s.grade ?? ""} ${s.name}`.toLowerCase();
    if (family === "08ps") return hay.includes("08");
    if (family === "oc") return hay.includes("оц");
    return false;
  });
  return byFamily ?? sameTh[0] ?? stock.find((s) => s.kind === "METAL");
}

export async function materialNeed(productId: string, qty: number): Promise<NeedLine[]> {
  const product = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    include: { parts: true, hardware: true },
  });
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: "main" } });
  const stock = await prisma.stockItem.findMany();
  const need: NeedLine[] = [];

  const byKey = new Map<string, { thicknessMm: number; material: string; area: number }>();
  for (const p of product.parts.filter((x) => x.inCalc)) {
    const key = `${p.thicknessMm}|${metalFamily(p.material)}`;
    const prev = byKey.get(key);
    const area = p.blankAreaM2 * p.qtyPerProduct * qty;
    if (prev) prev.area += area;
    else byKey.set(key, { thicknessMm: p.thicknessMm, material: p.material, area });
  }
  for (const row of byKey.values()) {
    const item = findMetalStock(stock, row.thicknessMm, row.material);
    if (!item) continue;
    const sheets = sheetsNeeded(row.area, sheetArea(item.format), settings.scrapPct);
    need.push({ sku: item.sku, name: item.name, qty: sheets, unit: item.unit });
  }

  const paintRal = product.ral.includes("7035") ? "RAL 7035" : product.ral;
  const paint = stock.find((s) => s.kind === "PAINT" && s.ral === paintRal);
  const paintKg =
    product.paintKg > 0
      ? product.paintKg
      : product.parts
          .filter((p) => p.inCalc)
          .reduce((s, p) => s + p.paintAreaM2 * p.qtyPerProduct, 0) * settings.paintKgPerM2;
  if (paint && paintKg > 0) {
    need.push({
      sku: paint.sku,
      name: paint.name,
      qty: paintKg * qty,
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

export async function planOrder(orderId: string) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      client: true,
      items: { include: { product: true }, orderBy: { product: { code: "asc" } } },
      pendingItems: { orderBy: { sortOrder: "asc" } },
    },
  });
  const { settings, calcSettings, laserNorms } = await loadNorms();
  const itemPlans = [];
  for (const item of order.items) {
    const planned = await planProduct(item.productId, item.qty, item.salePrice);
    const orderPlan = calculatePlan({
      parts: planned.product.parts.map(toCalcPart),
      ops: planned.product.assemblyOps.map((o) => ({
        seq: o.seq,
        name: o.name,
        qty: o.qty,
        unit: o.unit,
        normMin: o.normMin,
      })),
      batchQty: item.qty,
      settings: calcSettings,
      laserNorms,
      weldMinPerProduct: planned.product.weldMinPerProduct,
      pressMinPerProduct: planned.product.pressMinPerProduct,
      applyPaintSetup: false,
    });
    itemPlans.push({ item, planned, orderPlan });
  }
  const combined =
    itemPlans.length === 1
      ? itemPlans[0].planned.plan
      : combineOrderPlans(
          itemPlans.map((x) => ({ plan: x.orderPlan, qty: x.item.qty })),
          calcSettings,
        );
  const cost = sumCosts(
    itemPlans.map((x) => x.planned.cost),
    itemPlans.map((x) => x.item.qty),
  );
  return { order, itemPlans, plan: combined, cost, settings };
}

function sumCosts(rows: CostBreakdown[], qtys: number[]): CostBreakdown {
  const total: CostBreakdown = {
    metalKg: 0,
    metalCost: 0,
    paintKg: 0,
    paintCost: 0,
    hardwareCost: 0,
    productionLabor: 0,
    assemblyLabor: 0,
    overhead: 0,
    unitCost: 0,
    batchCost: 0,
    salePrice: 0,
    margin: 0,
    marginPct: 0,
  };
  let saleBatch = 0;
  rows.forEach((c, i) => {
    total.metalKg += c.metalKg;
    total.metalCost += c.metalCost;
    total.paintKg += c.paintKg;
    total.paintCost += c.paintCost;
    total.hardwareCost += c.hardwareCost;
    total.productionLabor += c.productionLabor;
    total.assemblyLabor += c.assemblyLabor;
    total.overhead += c.overhead;
    total.batchCost += c.batchCost;
    saleBatch += c.salePrice * (qtys[i] ?? 0);
  });
  total.salePrice = saleBatch;
  total.margin = saleBatch - total.batchCost;
  total.marginPct = saleBatch > 0 ? (total.margin / saleBatch) * 100 : 0;
  return total;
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

export type MaterialCoverageRow = CoverageRow & {
  grade: string | null;
  thicknessMm: number | null;
  format: string | null;
  ral: string | null;
  kind: string | null;
  stockQty: number;
};

export const ACTIVE_SHORTAGE_STATUSES = IN_WORK_STATUSES;

function enrichCoverage(
  rows: CoverageRow[],
  stock: {
    sku: string;
    name: string;
    unit: string;
    qty: number;
    grade: string | null;
    thicknessMm: number | null;
    format: string | null;
    ral: string | null;
    kind: string;
  }[],
): MaterialCoverageRow[] {
  const map = new Map(stock.map((s) => [s.sku, s]));
  return rows.map((row) => {
    const item = map.get(row.sku);
    return {
      ...row,
      name: item?.name ?? row.name,
      unit: item?.unit ?? row.unit,
      grade: item?.grade ?? null,
      thicknessMm: item?.thicknessMm ?? null,
      format: item?.format ?? null,
      ral: item?.ral ?? null,
      kind: item?.kind ?? null,
      stockQty: item?.qty ?? 0,
    };
  });
}

async function orderStockSnapshots(orderId: string) {
  const stock = await prisma.stockItem.findMany();
  const ownMoves = await prisma.stockMove.findMany({
    where: { orderId, type: { in: ["RESERVE", "UNRESERVE", "ISSUE"] } },
  });
  const ownReserved = new Map<string, number>();
  for (const m of ownMoves) {
    const sign = m.type === "RESERVE" ? 1 : -1;
    ownReserved.set(m.itemId, (ownReserved.get(m.itemId) ?? 0) + sign * m.qty);
  }
  return {
    stock,
    snapshots: stock.map((s) => ({
      sku: s.sku,
      name: s.name,
      qty: s.qty,
      reserved: Math.max(0, s.reserved - (ownReserved.get(s.id) ?? 0)),
      unit: s.unit,
    })),
  };
}

export async function orderCoverage(orderId: string) {
  const need = await orderNeed(orderId);
  const { stock, snapshots } = await orderStockSnapshots(orderId);
  return enrichCoverage(coverageRows(need, snapshots), stock);
}

export async function orderShortages(orderId: string) {
  const rows = await orderCoverage(orderId);
  return rows.filter((row) => !row.ok);
}

async function needForStatuses(statuses: readonly OrderStatus[]) {
  const orders = await prisma.order.findMany({
    where: { status: { in: [...statuses] } },
    select: { id: true, number: true, status: true },
    orderBy: { number: "asc" },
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
  return { orders, need: [...merged.values()] };
}

async function coverageForStatuses(statuses: readonly OrderStatus[]) {
  const { orders, need } = await needForStatuses(statuses);
  const stock = await prisma.stockItem.findMany();
  const rows = enrichCoverage(
    coverageRows(
      need,
      stock.map((s) => ({
        sku: s.sku,
        name: s.name,
        qty: s.qty,
        reserved: 0,
        unit: s.unit,
      })),
    ),
    stock,
  );
  return { orders, rows };
}

export async function activeCoverage() {
  return coverageForStatuses(ACTIVE_SHORTAGE_STATUSES);
}

export async function draftCoverage() {
  return coverageForStatuses(DRAFT_STATUSES);
}

export type WarehouseOrderOption = {
  id: string;
  number: string;
  status: OrderStatus;
  client: { name: string };
};

export async function listWarehouseOrders(): Promise<WarehouseOrderOption[]> {
  return prisma.order.findMany({
    where: { status: { in: [...OPEN_ORDER_STATUSES] } },
    select: {
      id: true,
      number: true,
      status: true,
      client: { select: { name: true } },
    },
    orderBy: { number: "asc" },
  });
}

async function coverageForOrders(orders: { id: string; number: string; status: OrderStatus }[]) {
  const merged = new Map<string, NeedLine>();
  for (const order of orders) {
    const lines = await orderNeed(order.id);
    for (const line of lines) {
      const prev = merged.get(line.sku);
      if (prev) prev.qty += line.qty;
      else merged.set(line.sku, { ...line });
    }
  }
  const stock = await prisma.stockItem.findMany();
  const rows = enrichCoverage(
    coverageRows(
      [...merged.values()],
      stock.map((s) => ({
        sku: s.sku,
        name: s.name,
        qty: s.qty,
        reserved: 0,
        unit: s.unit,
      })),
    ),
    stock,
  );
  return { orders, rows };
}

export async function warehouseCoverage(orderIds?: string[]) {
  const openOrders = await listWarehouseOrders();
  const selected = orderIds?.length
    ? openOrders.filter((order) => orderIds.includes(order.id))
    : openOrders;
  return coverageForOrders(selected);
}

export async function activeShortages() {
  const { rows } = await activeCoverage();
  return rows.filter((row) => !row.ok);
}

export async function shopLoadForStatuses(statuses: readonly OrderStatus[]) {
  const orders = await prisma.order.findMany({
    where: { status: { in: [...statuses] } },
    select: { id: true, number: true, status: true, items: { select: { qty: true } } },
    orderBy: { number: "asc" },
  });
  const { calcSettings } = await loadNorms();
  const entries: { plan: Awaited<ReturnType<typeof planOrder>>["plan"]; qty: number }[] = [];
  let itemQty = 0;
  for (const order of orders) {
    itemQty += order.items.reduce((sum, item) => sum + item.qty, 0);
    const planned = await planOrder(order.id);
    if (planned.itemPlans.length) entries.push({ plan: planned.plan, qty: 1 });
  }
  return {
    orders,
    itemQty,
    plan: entries.length ? combineOrderPlans(entries, calcSettings) : null,
  };
}

export async function inWorkShopLoad() {
  return shopLoadForStatuses(IN_WORK_STATUSES);
}

export async function draftShopLoad() {
  return shopLoadForStatuses(DRAFT_STATUSES);
}
