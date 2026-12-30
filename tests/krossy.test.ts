import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculatePlan, combineOrderPlans } from "../src/lib/calc";
import type { CalcPart } from "../src/lib/types";
import { excelLaserNorms, excelSettings, shkafParts } from "./helpers";
import { assemblyOps } from "./helpers";

type Analysis = {
  products: {
    code: string;
    orderQty: number;
    perProduct: {
      weldMin: number;
      pressMin: number;
      assemblyMin: number;
      paintAreaM2: number;
      paintAreaIfAll08psM2: number;
    };
    parts: {
      code: string;
      name: string;
      qtyPerProduct: number;
      thicknessMm: number;
      widthMm: number;
      heightMm: number;
      blankAreaM2: number;
      netAreaM2: number;
      cutLengthM: number;
      pierces: number;
      bends: number;
      paintAreaM2: number;
      inCalc: boolean;
      route: "AUTO" | "LASER1" | "LASER2" | "KPP";
    }[];
  }[];
  matching: { missingKdQty: number };
  totalsMatched: {
    products: number;
    sheetParts: number;
    cutLengthM: number;
    bends: number;
    paintAreaConfirmedM2: number;
  };
};

const analysis = JSON.parse(
  readFileSync(path.join(process.cwd(), "data", "krossy_analysis.json"), "utf8"),
) as Analysis;

function partsOf(code: string): CalcPart[] {
  const product = analysis.products.find((p) => p.code === code)!;
  return product.parts.map((p, i) => ({
    code: p.code || `${code}-${i + 1}`,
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
  }));
}

describe("перечень оптических кроссов", () => {
  it("держит шкаф на норме 40 мин и не переносит её на кросс", () => {
    const shkaf = calculatePlan({
      parts: shkafParts(),
      ops: assemblyOps,
      batchQty: 1,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
    });
    const kross = analysis.products.find((p) => p.code === "K-1U-3")!;
    const plan = calculatePlan({
      parts: partsOf("K-1U-3"),
      ops: [{ seq: 1, name: "Сборка", qty: 1, unit: "изд.", normMin: kross.perProduct.assemblyMin }],
      batchQty: 10,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
      weldMinPerProduct: kross.perProduct.weldMin,
      pressMinPerProduct: kross.perProduct.pressMin,
    });
    const shkafWeld = shkaf.production.find((s) => s.key === "weld")!;
    const krossWeld = plan.production.find((s) => s.key === "weld")!;
    expect(shkafWeld.baseMin).toBeCloseTo(40, 5);
    expect(krossWeld.baseMin).toBeCloseTo((4 + 1.5) * 10, 5);
    expect(krossWeld.baseMin).not.toBeCloseTo(40 * 10, 5);
    expect(plan.assemblyOpsMin).toBeCloseTo(8, 5);
    expect(plan.production.some((s) => s.key === "assembly")).toBe(false);
  });

  it("не красит детали без покрытия в КД и сохраняет сценарий 08пс", () => {
    const plank = calculatePlan({
      parts: partsOf("PL-8SC"),
      ops: [{ seq: 1, name: "Упаковка", qty: 1, unit: "изд.", normMin: 0.2 }],
      batchQty: 100,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
      weldMinPerProduct: 0,
      pressMinPerProduct: 0,
    });
    expect(plank.paintAreaM2).toBe(0);
    expect(plank.production.find((s) => s.key === "paint")!.baseMin).toBe(0);
    const painted = analysis.products.find((p) => p.code === "K-1U-3")!;
    expect(painted.perProduct.paintAreaM2).toBeGreaterThan(0);
    expect(painted.perProduct.paintAreaIfAll08psM2).toBeCloseTo(painted.perProduct.paintAreaM2, 4);
    const kon = analysis.products.find((p) => p.code === "KON-32")!;
    expect(kon.perProduct.paintAreaM2).toBe(0);
    expect(kon.perProduct.paintAreaIfAll08psM2).toBeGreaterThan(0);
  });

  it("сводит геометрию 19 изделий и оставляет 952 шт. без КД вне объёма", () => {
    expect(analysis.products).toHaveLength(19);
    expect(analysis.products.reduce((s, p) => s + p.orderQty, 0)).toBe(21784);
    expect(analysis.matching.missingKdQty).toBe(952);
    const sheetParts = analysis.products.reduce(
      (s, p) => s + p.parts.reduce((n, part) => n + part.qtyPerProduct, 0) * p.orderQty,
      0,
    );
    const cut = analysis.products.reduce(
      (s, p) => s + p.parts.reduce((n, part) => n + part.cutLengthM * part.qtyPerProduct, 0) * p.orderQty,
      0,
    );
    const bends = analysis.products.reduce(
      (s, p) => s + p.parts.reduce((n, part) => n + part.bends * part.qtyPerProduct, 0) * p.orderQty,
      0,
    );
    expect(sheetParts).toBe(analysis.totalsMatched.sheetParts);
    expect(cut).toBeCloseTo(analysis.totalsMatched.cutLengthM, 1);
    expect(bends).toBe(analysis.totalsMatched.bends);
  });

  it("суммирует производство и сборку раздельно по нескольким изделиям", () => {
    const a = analysis.products.find((p) => p.code === "K-ZAGL")!;
    const b = analysis.products.find((p) => p.code === "PL-8SC")!;
    const planA = calculatePlan({
      parts: partsOf("K-ZAGL"),
      ops: [{ seq: 1, name: "Упаковка", qty: 1, unit: "изд.", normMin: a.perProduct.assemblyMin }],
      batchQty: a.orderQty,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
      weldMinPerProduct: 0,
      pressMinPerProduct: 0,
      applyPaintSetup: false,
    });
    const planB = calculatePlan({
      parts: partsOf("PL-8SC"),
      ops: [{ seq: 1, name: "Упаковка", qty: 1, unit: "изд.", normMin: b.perProduct.assemblyMin }],
      batchQty: b.orderQty,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
      weldMinPerProduct: 0,
      pressMinPerProduct: 0,
      applyPaintSetup: false,
    });
    const combined = combineOrderPlans(
      [
        { plan: planA, qty: a.orderQty },
        { plan: planB, qty: b.orderQty },
      ],
      excelSettings,
    );
    expect(combined.batchQty).toBe(11000);
    expect(combined.partsCount).toBe(11000);
    expect(combined.assembly.baseMin).toBeCloseTo(0.3 * 1000 + 0.2 * 10000, 5);
    expect(combined.production.some((s) => s.key === "assembly")).toBe(false);
    expect(combined.productionTotal.baseMin).toBeGreaterThan(0);
    expect(combined.grandManMin).toBeCloseTo(combined.productionTotal.manMin + combined.assembly.manMin, 5);
  });
});
