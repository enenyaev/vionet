import { SHKAF_PARTS, ASSEMBLY_OPS, LASER_NORMS } from "../prisma/seed-data";
import type { CalcPart, CalcSettings, LaserNormRow } from "../src/lib/types";

export const excelSettings: CalcSettings = {
  correction: 1,
  shiftHours: 8,
  scrapPct: 12,
  overheadPct: 18,
  metalDensity: 7.85,
  paintKgPerM2: 0.15,
  kppShare: 0,
  kppExtraMin: 0,
  weldMinPerProduct: 40,
  paintHangShare: 0.25,
  paintHangPeople: 2,
  paintSprayPeople: 1,
  paintMinPerM2: 4,
  colorChangeMin: 0,
  bendSec: 18,
  bendPlaceSec: 15,
  bendLargeCoeff: 1.65,
  bendLargeThresholdMm: 1000,
  laser1Count: 1,
  laser2Count: 1,
  kppCount: 1,
  bendCount: 2,
  weldCount: 1,
  paintPosts: 1,
  assemblyPosts: 1,
  assemblyPeople: 1,
  laserPeople: 1,
  kppPeople: 1,
  bendPeople: 1,
  weldPeople: 1,
  setupLaserMin: 15,
  setupKppMin: 10,
  setupBendMin: 12,
  setupWeldMin: 10,
  setupPaintMin: 20,
  setupAssemblyMin: 10,
  rateLaser: 450,
  rateKpp: 420,
  rateBend: 450,
  rateWeld: 500,
  ratePaint: 480,
  rateAssembly: 430,
  laser1ThickMaxMm: 1.5,
};

export function shkafParts(): CalcPart[] {
  return SHKAF_PARTS.map((p) => ({
    code: p.code,
    name: p.name,
    qtyPerProduct: p.qty,
    thicknessMm: p.thicknessMm,
    widthMm: p.w,
    heightMm: p.h,
    blankAreaM2: p.blank,
    netAreaM2: p.net,
    cutLengthM: p.cut,
    pierces: p.pierces,
    bends: p.bends,
    paintAreaM2: p.net * 2,
    inCalc: true,
    route: "AUTO",
  }));
}

export function excelLaserNorms(): LaserNormRow[] {
  return LASER_NORMS.filter((n) => n.machine === "LASER1").flatMap((n) => [
    { ...n, machine: "LASER1" as const },
    { ...n, machine: "LASER2" as const },
  ]);
}

export const assemblyOps = ASSEMBLY_OPS;
