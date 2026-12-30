import type {
  AssemblyOpInput,
  CalcPart,
  CalcSettings,
  LaserNormRow,
  PartTime,
  PlanResult,
  SectionPlan,
} from "./types";

export const THICKNESSES = [0.5, 1.0, 1.5, 2.0, 3.0] as const;

export function nearestThickness(mm: number): number {
  return THICKNESSES.reduce((best, t) =>
    Math.abs(t - mm) < Math.abs(best - mm) ? t : best,
  );
}

export function lookupLaserNorm(
  norms: LaserNormRow[],
  machine: "LASER1" | "LASER2",
  thicknessMm: number,
): LaserNormRow {
  const t = nearestThickness(thicknessMm || 1.5);
  const found = norms.find((n) => n.machine === machine && n.thicknessMm === t);
  if (found) return found;
  const fallback = norms.find((n) => n.machine === machine);
  return (
    fallback ?? {
      machine,
      thicknessMm: t,
      speedMPerMin: 7.5,
      pierceSec: 0.7,
    }
  );
}

/** Excel-совместимый выбор скорости по толщине: ≤0,75 / ≤1,25 / ≤2,25 / иначе. */
export function excelThicknessBand(mm: number): number {
  if (!mm) return 1.5;
  if (mm <= 0.75) return 0.5;
  if (mm <= 1.25) return 1.0;
  if (mm <= 2.25) return 1.5;
  if (mm <= 2.75) return 2.0;
  return 3.0;
}

export function cutMinutes(
  cutLengthM: number,
  pierces: number,
  speedMPerMin: number,
  pierceSec: number,
  correction: number,
): number {
  if (speedMPerMin <= 0) return 0;
  return (cutLengthM / speedMPerMin + (pierces * pierceSec) / 60) * correction;
}

export function bendMinutes(
  part: Pick<CalcPart, "bends" | "widthMm" | "heightMm" | "inCalc">,
  settings: CalcSettings,
): number {
  if (!part.inCalc || part.bends <= 0) return 0;
  const large =
    Math.max(part.widthMm, part.heightMm) > settings.bendLargeThresholdMm
      ? settings.bendLargeCoeff
      : 1;
  return (
    ((part.bends * settings.bendSec) / 60) * large + settings.bendPlaceSec / 60
  ) * settings.correction;
}

export function paintMinutes(part: CalcPart, settings: CalcSettings): number {
  if (!part.inCalc) return 0;
  return part.paintAreaM2 * settings.paintMinPerM2 * settings.correction;
}

export function assignMachine(
  part: CalcPart,
  settings: CalcSettings,
): "LASER1" | "LASER2" | "KPP" {
  if (part.route === "KPP") return "KPP";
  if (part.route === "LASER1") return "LASER1";
  if (part.route === "LASER2") return "LASER2";
  return part.thicknessMm > settings.laser1ThickMaxMm ? "LASER2" : "LASER1";
}

export function partTimes(
  part: CalcPart,
  settings: CalcSettings,
  laserNorms: LaserNormRow[],
): PartTime {
  if (!part.inCalc) {
    return {
      code: part.code,
      qty: part.qtyPerProduct,
      laser1Min: 0,
      laser2Min: 0,
      kppMin: 0,
      bendMin: 0,
      paintMin: 0,
      assigned: "LASER1",
    };
  }
  const assigned = assignMachine(part, settings);
  const kppShare =
    assigned === "KPP" ? 1 : part.route === "AUTO" ? settings.kppShare : 0;
  const laserMachine = assigned === "LASER2" ? "LASER2" : "LASER1";
  const ln = lookupLaserNorm(laserNorms, laserMachine, part.thicknessMm);
  const raw = cutMinutes(
    part.cutLengthM,
    part.pierces,
    ln.speedMPerMin,
    ln.pierceSec,
    settings.correction,
  );
  const laserMin = raw * (1 - kppShare);
  const kppMin = raw * kppShare;
  return {
    code: part.code,
    qty: part.qtyPerProduct,
    laser1Min: assigned === "LASER2" ? 0 : laserMin,
    laser2Min: assigned === "LASER2" ? laserMin : 0,
    kppMin,
    bendMin: bendMinutes(part, settings),
    paintMin: paintMinutes(part, settings),
    assigned: kppShare > 0 && kppShare < 1 ? "SPLIT" : assigned,
  };
}

function section(partial: Omit<SectionPlan, "share" | "bottleneck" | "calendarHours" | "perProductCalendarMin" | "manHours" | "machineHours"> & { batchQty: number }): SectionPlan {
  const calendarHours = partial.calendarMin / 60;
  return {
    ...partial,
    manHours: partial.manMin / 60,
    machineHours: (partial.baseMin + partial.setupMin) / 60,
    calendarHours,
    perProductCalendarMin:
      partial.batchQty > 0 ? partial.calendarMin / partial.batchQty : 0,
    share: 0,
    bottleneck: false,
  };
}

export function assemblyManMinutes(
  ops: AssemblyOpInput[],
  correction: number,
): number {
  return ops.reduce((s, op) => s + op.qty * op.normMin, 0) * correction;
}

export function calculatePlan(input: {
  parts: CalcPart[];
  ops: AssemblyOpInput[];
  batchQty: number;
  settings: CalcSettings;
  laserNorms: LaserNormRow[];
  ralChanges?: number;
  /** Индивидуальная норма сварки изделия. null/undefined — глобальная норма шкафа. */
  weldMinPerProduct?: number | null;
  pressMinPerProduct?: number;
  /** false — не начислять ПЗВ/смену цвета покраски (для сводки заказа из нескольких изделий). */
  applyPaintSetup?: boolean;
}): PlanResult {
  const { parts, ops, settings, laserNorms } = input;
  const batchQty = Math.max(0, input.batchQty);
  const active = parts.filter((p) => p.inCalc);
  const times = parts.map((p) => partTimes(p, settings, laserNorms));

  const sumQty = (fn: (p: CalcPart) => number) =>
    active.reduce((s, p) => s + fn(p) * p.qtyPerProduct, 0);

  let laser1 = 0;
  let laser2 = 0;
  let kpp = 0;
  let bend = 0;
  let paint = 0;
  for (const t of times) {
    laser1 += t.laser1Min * t.qty;
    laser2 += t.laser2Min * t.qty;
    kpp += t.kppMin * t.qty;
    bend += t.bendMin * t.qty;
    paint += t.paintMin * t.qty;
  }
  laser1 *= batchQty;
  laser2 *= batchQty;
  kpp = kpp * batchQty + settings.kppExtraMin * settings.correction * batchQty;
  bend *= batchQty;
  paint *= batchQty;

  const laser1Setup = laser1 > 0 ? settings.setupLaserMin : 0;
  const laser2Setup = laser2 > 0 ? settings.setupLaserMin : 0;
  const laser1Cal =
    settings.laser1Count > 0 ? (laser1 + laser1Setup) / settings.laser1Count : 0;
  const laser2Cal =
    settings.laser2Count > 0 ? (laser2 + laser2Setup) / settings.laser2Count : 0;
  const laserCal = Math.max(laser1Cal, laser2Cal);
  const laserBase = laser1 + laser2;
  const laserSetup = laser1Setup + laser2Setup;
  const laserMachines = settings.laser1Count + settings.laser2Count;

  const kppSetup = kpp > 0 ? settings.setupKppMin : 0;
  const bendSetup = bend > 0 ? settings.setupBendMin : 0;
  const weldRate =
    input.weldMinPerProduct == null
      ? settings.weldMinPerProduct
      : input.weldMinPerProduct;
  const pressRate = input.pressMinPerProduct ?? 0;
  const weld = (weldRate + pressRate) * settings.correction * batchQty;
  const weldSetup = weld > 0 ? settings.setupWeldMin : 0;

  const hangShare = Math.min(1, Math.max(0, settings.paintHangShare));
  const hangBase = paint * hangShare;
  const sprayBase = paint * (1 - hangShare);
  const colorMin =
    (input.ralChanges ?? (batchQty > 0 ? 1 : 0)) * settings.colorChangeMin;
  const applyPaintSetup = input.applyPaintSetup !== false;
  const paintSetup =
    applyPaintSetup && hangBase + sprayBase > 0
      ? settings.setupPaintMin + colorMin
      : 0;
  const hangPeople = Math.max(1, settings.paintHangPeople);
  const sprayPeople = Math.max(1, settings.paintSprayPeople);
  const hangCal = hangBase / hangPeople;
  const sprayCal = (sprayBase + paintSetup) / sprayPeople;
  const paintCal = (hangCal + sprayCal) / Math.max(1, settings.paintPosts);
  const paintMan = hangBase * hangPeople + (sprayBase + paintSetup) * sprayPeople;

  const laserSec = section({
    key: "laser",
    name: "Лазер (№1 — 2 кВт и №2 — 3 кВт)",
    machines: laserMachines,
    people: settings.laserPeople,
    baseMin: laserBase,
    setupMin: laserSetup,
    manMin: (laser1 + laser1Setup + laser2 + laser2Setup) * settings.laserPeople,
    calendarMin: laserCal,
    batchQty,
    note: `Лазер №1: ${laser1Cal.toFixed(1)} мин календ.; лазер №2: ${laser2Cal.toFixed(1)} мин календ.`,
  });
  const kppSec = section({
    key: "kpp",
    name: "Координатно-пробивной пресс",
    machines: settings.kppCount,
    people: settings.kppPeople,
    baseMin: kpp,
    setupMin: kppSetup,
    manMin: (kpp + kppSetup) * settings.kppPeople,
    calendarMin: settings.kppCount > 0 ? (kpp + kppSetup) / settings.kppCount : 0,
    batchQty,
  });
  const bendSec = section({
    key: "bend",
    name: "Гибка (листогиб с ЧПУ)",
    machines: settings.bendCount,
    people: settings.bendPeople,
    baseMin: bend,
    setupMin: bendSetup,
    manMin: (bend + bendSetup) * settings.bendPeople,
    calendarMin:
      settings.bendCount > 0 ? (bend + bendSetup) / settings.bendCount : 0,
    batchQty,
  });
  const weldSec = section({
    key: "weld",
    name: "Сварка, запрессовка и зачистка",
    machines: settings.weldCount,
    people: settings.weldPeople,
    baseMin: weld,
    setupMin: weldSetup,
    manMin: (weld + weldSetup) * settings.weldPeople,
    calendarMin:
      settings.weldCount > 0 ? (weld + weldSetup) / settings.weldCount : 0,
    batchQty,
  });
  const hangSec = section({
    key: "paint_hang",
    name: "Покраска: навеска, подготовка и съём",
    machines: settings.paintPosts,
    people: hangPeople,
    baseMin: hangBase,
    setupMin: 0,
    manMin: hangBase * hangPeople,
    calendarMin: hangCal,
    batchQty,
    note: "часть поста покраски",
  });
  const spraySec = section({
    key: "paint_spray",
    name: "Покраска: ручное напыление и печь",
    machines: settings.paintPosts,
    people: sprayPeople,
    baseMin: sprayBase,
    setupMin: paintSetup,
    manMin: (sprayBase + paintSetup) * sprayPeople,
    calendarMin: sprayCal,
    batchQty,
    note: "часть поста покраски",
  });
  const paintSec = section({
    key: "paint",
    name: "Покраска, итого по посту",
    machines: settings.paintPosts,
    people: hangPeople + sprayPeople,
    baseMin: hangBase + sprayBase,
    setupMin: paintSetup,
    manMin: paintMan,
    calendarMin: paintCal,
    batchQty,
  });

  const productionCore = [laserSec, kppSec, bendSec, weldSec, paintSec];
  const prodCalSum = productionCore.reduce((s, x) => s + x.calendarMin, 0);
  const maxCal = Math.max(...productionCore.map((x) => x.calendarMin), 0);
  for (const s of productionCore) {
    s.share = prodCalSum > 0 ? s.calendarMin / prodCalSum : 0;
    s.bottleneck = s.calendarMin > 0 && s.calendarMin === maxCal;
  }
  hangSec.share = prodCalSum > 0 ? hangSec.calendarMin / prodCalSum : 0;
  spraySec.share = prodCalSum > 0 ? spraySec.calendarMin / prodCalSum : 0;

  const bottleneck = productionCore.find((s) => s.bottleneck) ?? paintSec;
  const productionTotal = section({
    key: "prod_total",
    name: "ИТОГО Производство",
    machines: 0,
    people: 0,
    baseMin: laserBase + kpp + bend + weld + hangBase + sprayBase,
    setupMin: laserSetup + kppSetup + bendSetup + weldSetup + paintSetup,
    manMin:
      laserSec.manMin +
      kppSec.manMin +
      bendSec.manMin +
      weldSec.manMin +
      paintSec.manMin,
    calendarMin: prodCalSum,
    batchQty,
  });
  productionTotal.machineHours =
    laserSec.machineHours +
    kppSec.machineHours +
    bendSec.machineHours +
    weldSec.machineHours +
    paintSec.machineHours;
  productionTotal.share = 1;

  const assemblyMin = assemblyManMinutes(ops, settings.correction) * batchQty;
  const assemblySetup = assemblyMin > 0 ? settings.setupAssemblyMin : 0;
  const assemblers = Math.max(1, settings.assemblyPeople);
  const assemblyPosts = Math.max(1, settings.assemblyPosts);
  const assemblySec = section({
    key: "assembly",
    name: "Финальная сборка после покраски",
    machines: assemblyPosts,
    people: assemblers,
    baseMin: assemblyMin,
    setupMin: assemblySetup,
    manMin: assemblyMin + assemblySetup,
    calendarMin: (assemblyMin + assemblySetup) / (assemblyPosts * assemblers),
    batchQty,
    note: "отдельный контур",
  });
  assemblySec.share = 1;

  const bottleneckHours = bottleneck.calendarHours;
  const productsPerShift =
    bottleneckHours > 0 ? (batchQty * settings.shiftHours) / bottleneckHours : 0;

  return {
    batchQty,
    partsCount: active.reduce((s, p) => s + p.qtyPerProduct, 0),
    blankAreaM2: sumQty((p) => p.blankAreaM2),
    netAreaM2: sumQty((p) => p.netAreaM2),
    cutLengthM: sumQty((p) => p.cutLengthM),
    pierces: sumQty((p) => p.pierces),
    bends: sumQty((p) => p.bends),
    paintAreaM2: sumQty((p) => p.paintAreaM2),
    paintAreaIfAll08psM2: sumQty((p) =>
      p.paintAreaIfAll08psM2 && p.paintAreaIfAll08psM2 > 0
        ? p.paintAreaIfAll08psM2
        : p.paintAreaM2,
    ),
    partTimes: times,
    production: [laserSec, kppSec, bendSec, weldSec, hangSec, spraySec, paintSec],
    productionTotal,
    bottleneckName: bottleneck.name,
    bottleneckHours,
    productsPerShift,
    productionManHours: productionTotal.manHours,
    assemblyOpsMin: assemblyManMinutes(ops, settings.correction),
    assembly: assemblySec,
    assemblyTotal: assemblySec,
    assemblyManHours: assemblySec.manHours,
    assemblyCalendarHours: assemblySec.calendarHours,
    grandBaseMin: productionTotal.baseMin + assemblySec.baseMin,
    grandManMin: productionTotal.manMin + assemblySec.manMin,
    grandManHours: productionTotal.manHours + assemblySec.manHours,
    grandCalendarMin: productionTotal.calendarMin + assemblySec.calendarMin,
    grandCalendarHours:
      productionTotal.calendarHours + assemblySec.calendarHours,
  };
}

/** Режим совместимости с Excel: оба лазера как один участок с 2 станками и общей таблицей скоростей. */
export function calculateExcelCompatiblePlan(input: {
  parts: CalcPart[];
  ops: AssemblyOpInput[];
  batchQty: number;
  settings: CalcSettings;
  laserNorms: LaserNormRow[];
}): PlanResult {
  const unified: LaserNormRow[] = [];
  for (const n of input.laserNorms.filter((x) => x.machine === "LASER1")) {
    unified.push(n, { ...n, machine: "LASER2" });
  }
  const parts = input.parts.map((p) => ({ ...p, route: "LASER1" as const }));
  const settings: CalcSettings = {
    ...input.settings,
    laser1Count: input.settings.laser1Count + input.settings.laser2Count,
    laser2Count: 0,
    kppShare: input.settings.kppShare,
    colorChangeMin: 0,
    laser1ThickMaxMm: 99,
  };
  const plan = calculatePlan({
    ...input,
    parts,
    settings,
    laserNorms: unified.length ? unified : input.laserNorms,
    ralChanges: 0,
  });
  // Excel делит лазер на число станков, а не берёт max двух независимых очередей.
  const laser = plan.production.find((s) => s.key === "laser")!;
  const machines = Math.max(1, input.settings.laser1Count + input.settings.laser2Count);
  laser.calendarMin = (laser.baseMin + laser.setupMin) / machines;
  laser.calendarHours = laser.calendarMin / 60;
  laser.perProductCalendarMin =
    input.batchQty > 0 ? laser.calendarMin / input.batchQty : 0;
  laser.machines = machines;
  const core = plan.production.filter((s) =>
    ["laser", "kpp", "bend", "weld", "paint"].includes(s.key),
  );
  const prodCalSum = core.reduce((s, x) => s + x.calendarMin, 0);
  const maxCal = Math.max(...core.map((x) => x.calendarMin), 0);
  for (const s of core) {
    s.share = prodCalSum > 0 ? s.calendarMin / prodCalSum : 0;
    s.bottleneck = s.calendarMin > 0 && s.calendarMin === maxCal;
  }
  plan.productionTotal.calendarMin = prodCalSum;
  plan.productionTotal.calendarHours = prodCalSum / 60;
  const bottleneck = core.find((s) => s.bottleneck)!;
  plan.bottleneckName = bottleneck.name;
  plan.bottleneckHours = bottleneck.calendarHours;
  plan.productsPerShift =
    bottleneck.calendarHours > 0
      ? (input.batchQty * input.settings.shiftHours) / bottleneck.calendarHours
      : 0;
  plan.grandCalendarMin =
    plan.productionTotal.calendarMin + plan.assembly.calendarMin;
  plan.grandCalendarHours = plan.grandCalendarMin / 60;
  return plan;
}

function cloneSection(s: SectionPlan): SectionPlan {
  return { ...s };
}

function addSection(target: SectionPlan, src: SectionPlan) {
  target.baseMin += src.baseMin;
  target.setupMin += src.setupMin;
  target.manMin += src.manMin;
  target.manHours += src.manHours;
  target.machineHours += src.machineHours;
  target.calendarMin += src.calendarMin;
  target.calendarHours += src.calendarHours;
}

function refreshPaintSections(
  hang: SectionPlan,
  spray: SectionPlan,
  paint: SectionPlan,
  settings: CalcSettings,
  batchQty: number,
) {
  const hangPeople = Math.max(1, settings.paintHangPeople);
  const sprayPeople = Math.max(1, settings.paintSprayPeople);
  const hangBase = hang.baseMin;
  const sprayBase = spray.baseMin;
  const paintSetup =
    hangBase + sprayBase > 0 ? settings.setupPaintMin + settings.colorChangeMin : 0;
  hang.people = hangPeople;
  hang.setupMin = 0;
  hang.manMin = hangBase * hangPeople;
  hang.manHours = hang.manMin / 60;
  hang.machineHours = hangBase / 60;
  hang.calendarMin = hangBase / hangPeople;
  hang.calendarHours = hang.calendarMin / 60;
  hang.perProductCalendarMin = batchQty > 0 ? hang.calendarMin / batchQty : 0;

  spray.people = sprayPeople;
  spray.setupMin = paintSetup;
  spray.manMin = (sprayBase + paintSetup) * sprayPeople;
  spray.manHours = spray.manMin / 60;
  spray.machineHours = (sprayBase + paintSetup) / 60;
  spray.calendarMin = (sprayBase + paintSetup) / sprayPeople;
  spray.calendarHours = spray.calendarMin / 60;
  spray.perProductCalendarMin = batchQty > 0 ? spray.calendarMin / batchQty : 0;

  paint.people = hangPeople + sprayPeople;
  paint.baseMin = hangBase + sprayBase;
  paint.setupMin = paintSetup;
  paint.manMin = hang.manMin + spray.manMin;
  paint.manHours = paint.manMin / 60;
  paint.machineHours = hang.machineHours + spray.machineHours;
  paint.calendarMin =
    (hang.calendarMin + spray.calendarMin) / Math.max(1, settings.paintPosts);
  paint.calendarHours = paint.calendarMin / 60;
  paint.perProductCalendarMin = batchQty > 0 ? paint.calendarMin / batchQty : 0;
}

/** Сводка нескольких партий: ПЗВ лазера/гибки/сварки/сборки уже посчитаны по типам изделий, покраска — один раз на заказ. */
export function combineOrderPlans(
  entries: { plan: PlanResult; qty: number }[],
  settings: CalcSettings,
): PlanResult {
  if (!entries.length) {
    return calculatePlan({
      parts: [],
      ops: [],
      batchQty: 0,
      settings,
      laserNorms: [],
    });
  }
  const first = entries[0].plan;
  const production = first.production.map(cloneSection);
  for (const s of production) {
    s.baseMin = 0;
    s.setupMin = 0;
    s.manMin = 0;
    s.manHours = 0;
    s.machineHours = 0;
    s.calendarMin = 0;
    s.calendarHours = 0;
  }
  const assembly = cloneSection(first.assembly);
  assembly.baseMin = 0;
  assembly.setupMin = 0;
  assembly.manMin = 0;
  assembly.manHours = 0;
  assembly.machineHours = 0;
  assembly.calendarMin = 0;
  assembly.calendarHours = 0;

  let batchQty = 0;
  let partsCount = 0;
  let blankAreaM2 = 0;
  let netAreaM2 = 0;
  let cutLengthM = 0;
  let pierces = 0;
  let bends = 0;
  let paintAreaM2 = 0;
  let paintAreaIfAll08psM2 = 0;
  let assemblyOpsMinWeighted = 0;

  for (const { plan, qty } of entries) {
    batchQty += qty;
    partsCount += plan.partsCount * qty;
    blankAreaM2 += plan.blankAreaM2 * qty;
    netAreaM2 += plan.netAreaM2 * qty;
    cutLengthM += plan.cutLengthM * qty;
    pierces += plan.pierces * qty;
    bends += plan.bends * qty;
    paintAreaM2 += plan.paintAreaM2 * qty;
    paintAreaIfAll08psM2 += plan.paintAreaIfAll08psM2 * qty;
    assemblyOpsMinWeighted += plan.assemblyOpsMin * qty;
    for (let i = 0; i < production.length; i += 1) {
      addSection(production[i], plan.production[i]);
    }
    addSection(assembly, plan.assembly);
  }

  const hang = production.find((s) => s.key === "paint_hang")!;
  const spray = production.find((s) => s.key === "paint_spray")!;
  const paint = production.find((s) => s.key === "paint")!;
  refreshPaintSections(hang, spray, paint, settings, batchQty);

  const productionCore = production.filter((s) =>
    ["laser", "kpp", "bend", "weld", "paint"].includes(s.key),
  );
  const prodCalSum = productionCore.reduce((s, x) => s + x.calendarMin, 0);
  const maxCal = Math.max(...productionCore.map((x) => x.calendarMin), 0);
  for (const s of production) {
    s.share = prodCalSum > 0 ? s.calendarMin / prodCalSum : 0;
    s.bottleneck =
      ["laser", "kpp", "bend", "weld", "paint"].includes(s.key) &&
      s.calendarMin > 0 &&
      s.calendarMin === maxCal;
    s.perProductCalendarMin = batchQty > 0 ? s.calendarMin / batchQty : 0;
  }
  const bottleneck = productionCore.find((s) => s.bottleneck) ?? paint;
  const productionTotal = cloneSection(first.productionTotal);
  productionTotal.baseMin = productionCore.reduce((s, x) => s + x.baseMin, 0);
  productionTotal.setupMin = productionCore.reduce((s, x) => s + x.setupMin, 0);
  productionTotal.manMin = productionCore.reduce((s, x) => s + x.manMin, 0);
  productionTotal.manHours = productionTotal.manMin / 60;
  productionTotal.machineHours = productionCore.reduce((s, x) => s + x.machineHours, 0);
  productionTotal.calendarMin = prodCalSum;
  productionTotal.calendarHours = prodCalSum / 60;
  productionTotal.perProductCalendarMin =
    batchQty > 0 ? productionTotal.calendarMin / batchQty : 0;
  productionTotal.share = 1;
  productionTotal.bottleneck = false;

  assembly.share = 1;
  assembly.perProductCalendarMin = batchQty > 0 ? assembly.calendarMin / batchQty : 0;
  assembly.manHours = assembly.manMin / 60;
  assembly.calendarHours = assembly.calendarMin / 60;

  const bottleneckHours = bottleneck.calendarHours;
  return {
    batchQty,
    partsCount,
    blankAreaM2,
    netAreaM2,
    cutLengthM,
    pierces,
    bends,
    paintAreaM2,
    paintAreaIfAll08psM2,
    partTimes: [],
    production,
    productionTotal,
    bottleneckName: bottleneck.name,
    bottleneckHours,
    productsPerShift:
      bottleneckHours > 0 ? (batchQty * settings.shiftHours) / bottleneckHours : 0,
    productionManHours: productionTotal.manHours,
    assemblyOpsMin: batchQty > 0 ? assemblyOpsMinWeighted / batchQty : 0,
    assembly,
    assemblyTotal: assembly,
    assemblyManHours: assembly.manHours,
    assemblyCalendarHours: assembly.calendarHours,
    grandBaseMin: productionTotal.baseMin + assembly.baseMin,
    grandManMin: productionTotal.manMin + assembly.manMin,
    grandManHours: productionTotal.manHours + assembly.manHours,
    grandCalendarMin: productionTotal.calendarMin + assembly.calendarMin,
    grandCalendarHours: productionTotal.calendarHours + assembly.calendarHours,
  };
}

export function recommendNorm(planValue: number, factValue: number): {
  deltaPct: number;
  recommended: number;
  action: "keep" | "increase" | "decrease";
} {
  if (planValue <= 0) {
    return { deltaPct: 0, recommended: factValue, action: "keep" };
  }
  const deltaPct = ((factValue - planValue) / planValue) * 100;
  if (Math.abs(deltaPct) < 8) {
    return { deltaPct, recommended: planValue, action: "keep" };
  }
  return {
    deltaPct,
    recommended: factValue,
    action: deltaPct > 0 ? "increase" : "decrease",
  };
}
