import type { CalcPart, CalcSettings, HardwareInput, PlanResult } from "./types";

export type MetalPrice = {
  thicknessMm: number;
  pricePerKg: number;
};

export type CostBreakdown = {
  metalKg: number;
  metalCost: number;
  paintKg: number;
  paintCost: number;
  hardwareCost: number;
  productionLabor: number;
  assemblyLabor: number;
  overhead: number;
  unitCost: number;
  batchCost: number;
  salePrice: number;
  margin: number;
  marginPct: number;
};

export function hardwareQty(item: HardwareInput): number {
  if (item.qtyFact != null && Number.isFinite(item.qtyFact)) return item.qtyFact;
  return item.qtyKd ?? 0;
}

export function metalMassKg(
  parts: CalcPart[],
  settings: CalcSettings,
  batchQty: number,
): { kg: number; byThickness: Record<string, number> } {
  const scrap = 1 + settings.scrapPct / 100;
  const byThickness: Record<string, number> = {};
  let kg = 0;
  for (const p of parts.filter((x) => x.inCalc)) {
    const mass =
      p.blankAreaM2 *
      p.qtyPerProduct *
      batchQty *
      p.thicknessMm *
      settings.metalDensity *
      scrap;
    kg += mass;
    const key = String(p.thicknessMm);
    byThickness[key] = (byThickness[key] ?? 0) + mass;
  }
  return { kg, byThickness };
}

export function calculateCost(input: {
  parts: CalcPart[];
  hardware: HardwareInput[];
  plan: PlanResult;
  settings: CalcSettings;
  batchQty: number;
  paintKgPerProduct: number;
  paintPricePerKg: number;
  metalPrices: MetalPrice[];
  salePrice: number;
}): CostBreakdown {
  const { kg, byThickness } = metalMassKg(
    input.parts,
    input.settings,
    input.batchQty,
  );
  let metalCost = 0;
  for (const [th, mass] of Object.entries(byThickness)) {
    const price =
      input.metalPrices.find((m) => m.thicknessMm === Number(th))?.pricePerKg ??
      input.metalPrices[0]?.pricePerKg ??
      0;
    metalCost += mass * price;
  }
  const paintFromArea =
    input.plan.paintAreaM2 * input.batchQty * input.settings.paintKgPerM2;
  const paintFromSpec = input.paintKgPerProduct * input.batchQty;
  const paintKg = paintFromSpec > 0 ? paintFromSpec : paintFromArea;
  const paintCost = paintKg * input.paintPricePerKg;
  const hardwareCost =
    input.hardware.reduce((s, h) => s + hardwareQty(h) * h.price, 0) *
    input.batchQty;
  const productionLabor =
    input.plan.production.find((s) => s.key === "laser")!.manHours *
      input.settings.rateLaser +
    input.plan.production.find((s) => s.key === "kpp")!.manHours *
      input.settings.rateKpp +
    input.plan.production.find((s) => s.key === "bend")!.manHours *
      input.settings.rateBend +
    input.plan.production.find((s) => s.key === "weld")!.manHours *
      input.settings.rateWeld +
    input.plan.production.find((s) => s.key === "paint")!.manHours *
      input.settings.ratePaint;
  const assemblyLabor =
    input.plan.assemblyManHours * input.settings.rateAssembly;
  const direct = metalCost + paintCost + hardwareCost + productionLabor + assemblyLabor;
  const overhead = direct * (input.settings.overheadPct / 100);
  const batchCost = direct + overhead;
  const unitCost = input.batchQty > 0 ? batchCost / input.batchQty : 0;
  const saleBatch = input.salePrice * input.batchQty;
  const margin = saleBatch - batchCost;
  return {
    metalKg: kg,
    metalCost,
    paintKg,
    paintCost,
    hardwareCost,
    productionLabor,
    assemblyLabor,
    overhead,
    unitCost,
    batchCost,
    salePrice: input.salePrice,
    margin,
    marginPct: saleBatch > 0 ? (margin / saleBatch) * 100 : 0,
  };
}
