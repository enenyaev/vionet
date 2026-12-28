import { describe, expect, it } from "vitest";
import { calculateExcelCompatiblePlan } from "../src/lib/calc";
import { calculateCost, hardwareQty, metalMassKg } from "../src/lib/cost";
import { HARDWARE } from "../prisma/seed-data";
import { assemblyOps, excelLaserNorms, excelSettings, shkafParts } from "./helpers";

describe("себестоимость", () => {
  it("берёт фактическое количество метизов, если оно есть", () => {
    expect(hardwareQty({ name: "Гайка М8", unit: "шт", qtyKd: 8, qtyFact: 12, price: 1 })).toBe(12);
    expect(hardwareQty({ name: "Гайка М10", unit: "шт", qtyKd: 4, qtyFact: null, price: 1 })).toBe(4);
  });

  it("считает массу металла с отходом и итог партии", () => {
    const parts = shkafParts();
    const mass = metalMassKg(parts, excelSettings, 1);
    expect(mass.kg).toBeGreaterThan(100);

    const plan = calculateExcelCompatiblePlan({
      parts,
      ops: assemblyOps,
      batchQty: 2,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
    });
    const cost = calculateCost({
      parts,
      hardware: HARDWARE.map((h) => ({
        name: h.name,
        unit: h.unit,
        qtyKd: h.qtyKd,
        qtyFact: h.qtyFact,
        price: h.price,
      })),
      plan,
      settings: excelSettings,
      batchQty: 2,
      paintKgPerProduct: 2.5,
      paintPricePerKg: 480,
      metalPrices: [
        { thicknessMm: 0.5, pricePerKg: 90 },
        { thicknessMm: 1.5, pricePerKg: 85 },
        { thicknessMm: 3, pricePerKg: 80 },
      ],
      salePrice: 86500,
    });
    expect(cost.paintKg).toBe(5);
    expect(cost.unitCost).toBeGreaterThan(0);
    expect(cost.batchCost).toBeCloseTo(cost.unitCost * 2, 5);
    expect(cost.margin).toBeCloseTo(86500 * 2 - cost.batchCost, 5);
  });
});
