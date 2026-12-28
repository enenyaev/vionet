import { describe, expect, it } from "vitest";
import { codeFromFilename, parseDxf, qtyFromFilename, thicknessFromFilename } from "../src/lib/dxf";

const SAMPLE = `0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
90
4
70
1
10
0
20
0
10
200
20
0
10
200
20
100
10
0
20
100
0
CIRCLE
8
0
10
50
20
50
40
10
0
LINE
8
BEND
10
0
20
50
11
200
21
50
0
ENDSEC
0
EOF
`;

describe("парсер DXF", () => {
  it("снимает габарит, рез, контуры и площадь окраски", () => {
    const r = parseDxf(SAMPLE);
    expect(r.widthMm).toBeCloseTo(200, 5);
    expect(r.heightMm).toBeCloseTo(100, 5);
    expect(r.blankAreaM2).toBeCloseTo(0.02, 5);
    expect(r.closedContours).toBe(2);
    expect(r.cutLengthM).toBeCloseTo((600 + 2 * Math.PI * 10) / 1000, 3);
    expect(r.netAreaM2).toBeCloseTo((20000 - Math.PI * 100) / 1e6, 4);
    expect(r.paintAreaM2).toBeCloseTo(r.netAreaM2 * 2, 5);
    expect(r.pierces).toBe(2);
  });

  it("читает толщину и количество из имени файла заказчика", () => {
    expect(thicknessFromFilename("1,5мм Оц_1шт_Shkaf_1400_700_650-001.DXF")).toBe(1.5);
    expect(qtyFromFilename("1,5мм Оц_60шт_Shkaf_1400_700_650-010.DXF")).toBe(60);
    expect(codeFromFilename("1,5мм Оц_1шт_Shkaf_1400_700_650-001.DXF")).toBe("001");
    expect(codeFromFilename("plate-200x100.dxf")).toBeNull();
  });
});
