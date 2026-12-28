export type DxfParseResult = {
  widthMm: number;
  heightMm: number;
  blankAreaM2: number;
  netAreaM2: number;
  cutLengthM: number;
  closedContours: number;
  openCuts: number;
  pierces: number;
  paintAreaM2: number;
  entityCount: number;
  warnings: string[];
};

type Pt = { x: number; y: number };

const SKIP_LAYERS = new Set([
  "WELDING",
  "WELD",
  "BEND",
  "BENDS",
  "GIB",
  "ГИБ",
  "DEFPOINTS",
  "CENTER",
  "AXIS",
]);

function dist(a: Pt, b: Pt) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function bulgeArcLength(p1: Pt, p2: Pt, bulge: number) {
  if (!bulge) return dist(p1, p2);
  const chord = dist(p1, p2);
  const angle = 4 * Math.atan(bulge);
  const radius = chord / (2 * Math.sin(Math.abs(angle) / 2) || 1);
  return Math.abs(radius * angle);
}

function bulgePoints(p1: Pt, p2: Pt, bulge: number, steps = 8): Pt[] {
  if (!bulge) return [p2];
  const chord = dist(p1, p2);
  if (chord === 0) return [p2];
  const angle = 4 * Math.atan(bulge);
  const radius = chord / (2 * Math.sin(Math.abs(angle) / 2));
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const nx = -dy / chord;
  const ny = dx / chord;
  const h = Math.sqrt(Math.max(0, radius * radius - (chord / 2) ** 2));
  const sign = bulge > 0 ? 1 : -1;
  const cx = mx + nx * h * sign * (Math.abs(angle) > Math.PI ? -1 : 1);
  const cy = my + ny * h * sign * (Math.abs(angle) > Math.PI ? -1 : 1);
  const a0 = Math.atan2(p1.y - cy, p1.x - cx);
  const pts: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const a = a0 + (angle * i) / steps;
    pts.push({ x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) });
  }
  return pts;
}

function polygonArea(pts: Pt[]): number {
  if (pts.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

function almostClosed(pts: Pt[], tol = 0.2) {
  if (pts.length < 3) return false;
  return dist(pts[0], pts[pts.length - 1]) <= tol;
}

type Entity = {
  type: string;
  layer: string;
  pairs: { code: number; value: string }[];
};

function parseEntities(text: string): Entity[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const pairs: { code: number; value: string }[] = [];
  for (let i = 0; i < lines.length - 1; i += 2) {
    const code = Number(lines[i].trim());
    const value = lines[i + 1] ?? "";
    if (!Number.isFinite(code)) continue;
    pairs.push({ code, value: value.trim() });
  }
  const entities: Entity[] = [];
  let inEntities = false;
  let current: Entity | null = null;
  for (const p of pairs) {
    if (p.code === 0 && p.value === "SECTION") continue;
    if (p.code === 2 && p.value === "ENTITIES") {
      inEntities = true;
      continue;
    }
    if (p.code === 0 && p.value === "ENDSEC") {
      if (current) entities.push(current);
      current = null;
      inEntities = false;
      continue;
    }
    if (!inEntities) continue;
    if (p.code === 0) {
      if (current) entities.push(current);
      current = { type: p.value, layer: "0", pairs: [] };
    } else if (current) {
      if (p.code === 8) current.layer = p.value.toUpperCase();
      current.pairs.push(p);
    }
  }
  if (current) entities.push(current);
  return entities;
}

function num(entity: Entity, code: number, fallback = 0) {
  const found = [...entity.pairs].reverse().find((p) => p.code === code);
  return found ? Number(found.value) : fallback;
}

function collectNums(entity: Entity, code: number) {
  return entity.pairs.filter((p) => p.code === code).map((p) => Number(p.value));
}

export function parseDxf(text: string): DxfParseResult {
  const warnings: string[] = [];
  if (!text.includes("SECTION") && !text.includes("ENTITIES")) {
    throw new Error("Файл не похож на DXF: нет секций SECTION/ENTITIES");
  }
  const entities = parseEntities(text);
  const xs: number[] = [];
  const ys: number[] = [];
  let cutMm = 0;
  let closed = 0;
  let open = 0;
  const contours: { pts: Pt[]; area: number }[] = [];

  const addPt = (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      xs.push(x);
      ys.push(y);
    }
  };

  let i = 0;
  while (i < entities.length) {
    const e = entities[i];
    if (SKIP_LAYERS.has(e.layer)) {
      i++;
      continue;
    }
    if (e.type === "LINE") {
      const a = { x: num(e, 10), y: num(e, 20) };
      const b = { x: num(e, 11), y: num(e, 21) };
      addPt(a.x, a.y);
      addPt(b.x, b.y);
      cutMm += dist(a, b);
      open++;
    } else if (e.type === "CIRCLE") {
      const cx = num(e, 10);
      const cy = num(e, 20);
      const r = Math.abs(num(e, 40));
      addPt(cx - r, cy - r);
      addPt(cx + r, cy + r);
      cutMm += 2 * Math.PI * r;
      closed++;
      contours.push({
        pts: [
          { x: cx - r, y: cy },
          { x: cx, y: cy + r },
          { x: cx + r, y: cy },
          { x: cx, y: cy - r },
        ],
        area: Math.PI * r * r,
      });
    } else if (e.type === "ARC") {
      const cx = num(e, 10);
      const cy = num(e, 20);
      const r = Math.abs(num(e, 40));
      const a0 = (num(e, 50) * Math.PI) / 180;
      let a1 = (num(e, 51) * Math.PI) / 180;
      if (a1 < a0) a1 += Math.PI * 2;
      cutMm += r * (a1 - a0);
      addPt(cx + r * Math.cos(a0), cy + r * Math.sin(a0));
      addPt(cx + r * Math.cos(a1), cy + r * Math.sin(a1));
      addPt(cx - r, cy - r);
      addPt(cx + r, cy + r);
      open++;
    } else if (e.type === "LWPOLYLINE") {
      const xsP = collectNums(e, 10);
      const ysP = collectNums(e, 20);
      const bulges = collectNums(e, 42);
      const flag = num(e, 70);
      const pts: Pt[] = xsP.map((x, idx) => ({ x, y: ysP[idx] ?? 0 }));
      pts.forEach((p) => addPt(p.x, p.y));
      const isClosed = (flag & 1) === 1 || almostClosed(pts);
      let len = 0;
      const count = isClosed ? pts.length : pts.length - 1;
      const sampled: Pt[] = pts.length ? [pts[0]] : [];
      for (let k = 0; k < count; k++) {
        const p1 = pts[k];
        const p2 = pts[(k + 1) % pts.length];
        const bulge = bulges[k] ?? 0;
        len += bulgeArcLength(p1, p2, bulge);
        sampled.push(...bulgePoints(p1, p2, bulge));
      }
      cutMm += len;
      if (isClosed) {
        closed++;
        contours.push({ pts: sampled, area: polygonArea(sampled) });
      } else {
        open++;
      }
    } else if (e.type === "POLYLINE") {
      const flag = num(e, 70);
      const pts: Pt[] = [];
      const bulges: number[] = [];
      let j = i + 1;
      while (j < entities.length && entities[j].type === "VERTEX") {
        pts.push({ x: num(entities[j], 10), y: num(entities[j], 20) });
        bulges.push(num(entities[j], 42));
        j++;
      }
      pts.forEach((p) => addPt(p.x, p.y));
      const isClosed = (flag & 1) === 1 || almostClosed(pts);
      let len = 0;
      const count = isClosed ? pts.length : Math.max(0, pts.length - 1);
      for (let k = 0; k < count; k++) {
        len += bulgeArcLength(pts[k], pts[(k + 1) % pts.length], bulges[k] ?? 0);
      }
      cutMm += len;
      if (isClosed) {
        closed++;
        contours.push({ pts, area: polygonArea(pts) });
      } else open++;
      i = j;
      continue;
    } else if (e.type === "SPLINE") {
      const xsP = collectNums(e, 10);
      const ysP = collectNums(e, 20);
      const pts: Pt[] = xsP.map((x, idx) => ({ x, y: ysP[idx] ?? 0 }));
      pts.forEach((p) => addPt(p.x, p.y));
      for (let k = 0; k < pts.length - 1; k++) cutMm += dist(pts[k], pts[k + 1]);
      if (almostClosed(pts) || (num(e, 70) & 1) === 1) {
        closed++;
        contours.push({ pts, area: polygonArea(pts) });
      } else open++;
      warnings.push("SPLINE аппроксимирован ломаной по управляющим точкам");
    }
    i++;
  }

  if (!xs.length) {
    throw new Error("В DXF не найдены геометрические объекты реза");
  }

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const widthMm = Math.max(0, maxX - minX);
  const heightMm = Math.max(0, maxY - minY);
  const blankAreaM2 = (widthMm * heightMm) / 1e6;

  let netMm2 = 0;
  if (contours.length) {
    const sorted = [...contours].sort((a, b) => b.area - a.area);
    netMm2 = sorted[0].area;
    for (let k = 1; k < sorted.length; k++) netMm2 -= sorted[k].area;
    if (netMm2 <= 0) netMm2 = sorted[0].area;
  } else {
    netMm2 = widthMm * heightMm;
    warnings.push("Замкнутый контур не найден, чистая площадь принята по габариту");
  }

  const netAreaM2 = netMm2 / 1e6;
  const pierces = closed + open;
  return {
    widthMm: round(widthMm, 2),
    heightMm: round(heightMm, 2),
    blankAreaM2: round(blankAreaM2, 4),
    netAreaM2: round(netAreaM2, 4),
    cutLengthM: round(cutMm / 1000, 3),
    closedContours: closed,
    openCuts: open,
    pierces,
    paintAreaM2: round(netAreaM2 * 2, 4),
    entityCount: entities.length,
    warnings: [...new Set(warnings)],
  };
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}

export function thicknessFromFilename(name: string): number | null {
  const m = name.replace(",", ".").match(/(\d+(?:\.\d+)?)\s*мм/i);
  return m ? Number(m[1]) : null;
}

export function qtyFromFilename(name: string): number | null {
  const m = name.match(/(\d+)\s*шт/i);
  return m ? Number(m[1]) : null;
}

export function codeFromFilename(name: string): string | null {
  const named = name.match(/Shkaf[_-]?\d+[_-]\d+[_-]\d+-(\d{3})/i);
  if (named) return named[1];
  const dashed = name.match(/-(\d{3})(?:$|\.|_)/);
  return dashed ? dashed[1] : null;
}
