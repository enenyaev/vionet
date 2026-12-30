export type Role = "DIRECTOR" | "MANAGER" | "ENGINEER" | "WAREHOUSE" | "MASTER";

export type PartRoute = "AUTO" | "LASER1" | "LASER2" | "KPP";

export type ProductionStage =
  | "LASER1"
  | "LASER2"
  | "KPP"
  | "BEND"
  | "WELD"
  | "PAINT_HANG"
  | "PAINT_SPRAY"
  | "ASSEMBLY"
  | "DONE";

export type LaserNormRow = {
  machine: "LASER1" | "LASER2";
  thicknessMm: number;
  speedMPerMin: number;
  pierceSec: number;
};

export type CalcPart = {
  code: string;
  name?: string;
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
  paintAreaIfAll08psM2?: number;
  inCalc: boolean;
  route: PartRoute;
};

export type AssemblyOpInput = {
  seq: number;
  name: string;
  qty: number;
  unit: string;
  normMin: number;
};

export type HardwareInput = {
  name: string;
  unit: string;
  qtyKd: number | null;
  qtyFact: number | null;
  price: number;
};

export type CalcSettings = {
  correction: number;
  shiftHours: number;
  scrapPct: number;
  overheadPct: number;
  metalDensity: number;
  paintKgPerM2: number;
  kppShare: number;
  kppExtraMin: number;
  weldMinPerProduct: number;
  paintHangShare: number;
  paintHangPeople: number;
  paintSprayPeople: number;
  paintMinPerM2: number;
  colorChangeMin: number;
  bendSec: number;
  bendPlaceSec: number;
  bendLargeCoeff: number;
  bendLargeThresholdMm: number;
  laser1Count: number;
  laser2Count: number;
  kppCount: number;
  bendCount: number;
  weldCount: number;
  paintPosts: number;
  assemblyPosts: number;
  assemblyPeople: number;
  laserPeople: number;
  kppPeople: number;
  bendPeople: number;
  weldPeople: number;
  setupLaserMin: number;
  setupKppMin: number;
  setupBendMin: number;
  setupWeldMin: number;
  setupPaintMin: number;
  setupAssemblyMin: number;
  rateLaser: number;
  rateKpp: number;
  rateBend: number;
  rateWeld: number;
  ratePaint: number;
  rateAssembly: number;
  laser1ThickMaxMm: number;
};

export type SectionPlan = {
  key: string;
  name: string;
  machines: number;
  people: number;
  baseMin: number;
  setupMin: number;
  manMin: number;
  manHours: number;
  machineHours: number;
  calendarMin: number;
  calendarHours: number;
  perProductCalendarMin: number;
  share: number;
  bottleneck: boolean;
  note?: string;
};

export type PartTime = {
  code: string;
  qty: number;
  laser1Min: number;
  laser2Min: number;
  kppMin: number;
  bendMin: number;
  paintMin: number;
  assigned: "LASER1" | "LASER2" | "KPP" | "SPLIT";
};

export type PlanResult = {
  batchQty: number;
  partsCount: number;
  blankAreaM2: number;
  netAreaM2: number;
  cutLengthM: number;
  pierces: number;
  bends: number;
  paintAreaM2: number;
  paintAreaIfAll08psM2: number;
  partTimes: PartTime[];
  production: SectionPlan[];
  productionTotal: SectionPlan;
  bottleneckName: string;
  bottleneckHours: number;
  productsPerShift: number;
  productionManHours: number;
  assemblyOpsMin: number;
  assembly: SectionPlan;
  assemblyTotal: SectionPlan;
  assemblyManHours: number;
  assemblyCalendarHours: number;
  grandBaseMin: number;
  grandManMin: number;
  grandManHours: number;
  grandCalendarMin: number;
  grandCalendarHours: number;
};
