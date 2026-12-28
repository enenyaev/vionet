import { describe, expect, it } from "vitest";
import {
  assemblyManMinutes,
  bendMinutes,
  calculateExcelCompatiblePlan,
  calculatePlan,
  cutMinutes,
} from "../src/lib/calc";
import { assemblyOps, excelLaserNorms, excelSettings, shkafParts } from "./helpers";

describe("расчёт времязатрат по модели шкафа", () => {
  it("считает 102 детали и геометрию спецификации", () => {
    const plan = calculateExcelCompatiblePlan({
      parts: shkafParts(),
      ops: assemblyOps,
      batchQty: 1,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
    });
    expect(plan.partsCount).toBe(102);
    expect(plan.blankAreaM2).toBeCloseTo(9.8162, 3);
    expect(plan.netAreaM2).toBeCloseTo(8.4673, 3);
    expect(plan.cutLengthM).toBeCloseTo(223.448, 3);
    expect(plan.pierces).toBe(1651);
    expect(plan.bends).toBe(228);
    expect(plan.paintAreaM2).toBeCloseTo(16.9346, 3);
  });

  it("повторяет формулы лазера, гибки и покраски Excel", () => {
    const laser = cutMinutes(8.679, 38, 7.5, 0.7, 1);
    expect(laser).toBeCloseTo(8.679 / 7.5 + (38 * 0.7) / 60, 6);

    const bend = bendMinutes(
      { bends: 4, widthMm: 757.9, heightMm: 1400, inCalc: true },
      excelSettings,
    );
    expect(bend).toBeCloseTo((4 * 18) / 60 * 1.65 + 15 / 60, 6);

    const plan = calculateExcelCompatiblePlan({
      parts: shkafParts(),
      ops: assemblyOps,
      batchQty: 1,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
    });
    const laserSec = plan.production.find((s) => s.key === "laser")!;
    const bendSec = plan.production.find((s) => s.key === "bend")!;
    const paintSec = plan.production.find((s) => s.key === "paint")!;
    expect(laserSec.baseMin).toBeCloseTo(47.375857, 3);
    expect(bendSec.baseMin).toBeCloseTo(94.52, 2);
    expect(paintSec.baseMin).toBeCloseTo(67.7384, 3);
    expect(laserSec.calendarMin).toBeCloseTo((47.375857 + 15) / 2, 2);
    expect(bendSec.calendarMin).toBeCloseTo((94.52 + 12) / 2, 2);
  });

  it("держит финальную сборку отдельно и считает 166,6 чел.-мин", () => {
    expect(assemblyManMinutes(assemblyOps, 1)).toBeCloseTo(166.6, 5);
    const plan = calculatePlan({
      parts: shkafParts(),
      ops: assemblyOps,
      batchQty: 2,
      settings: { ...excelSettings, assemblyPeople: 2 },
      laserNorms: excelLaserNorms(),
    });
    expect(plan.assemblyOpsMin).toBeCloseTo(166.6, 5);
    expect(plan.assembly.manMin).toBeCloseTo(166.6 * 2 + 10, 5);
    expect(plan.assembly.calendarMin).toBeCloseTo((166.6 * 2 + 10) / 2, 5);
    expect(plan.production.some((s) => s.key === "assembly")).toBe(false);
  });

  it("подсвечивает узкое место производства без сборки", () => {
    const plan = calculateExcelCompatiblePlan({
      parts: shkafParts(),
      ops: assemblyOps,
      batchQty: 1,
      settings: excelSettings,
      laserNorms: excelLaserNorms(),
    });
    expect(plan.bottleneckName).toContain("Покраска");
    expect(plan.bottleneckHours).toBeGreaterThan(1);
  });
});
