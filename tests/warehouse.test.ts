import { describe, expect, it } from "vitest";
import {
  applyIssue,
  applyReserve,
  applyScrap,
  coverageRows,
  findShortages,
  sheetsNeeded,
} from "../src/lib/warehouse";

const stock = [
  { sku: "MET-OC-15", name: "Лист 1,5", qty: 10, reserved: 0, unit: "лист" },
  { sku: "HW-LOCK-BORDER", name: "Замок", qty: 3, reserved: 0, unit: "шт" },
];

describe("склад: резерв, расход, дефицит", () => {
  it("считает листы с отходом раскроя", () => {
    expect(sheetsNeeded(9.8162, 1.25 * 2.5, 12)).toBe(4);
  });

  it("резервирует и списывает в изделие", () => {
    const need = [
      { sku: "MET-OC-15", name: "Лист 1,5", qty: 4, unit: "лист" },
      { sku: "HW-LOCK-BORDER", name: "Замок", qty: 4, unit: "шт" },
    ];
    const reserved = applyReserve(stock, need);
    expect(reserved.find((s) => s.sku === "MET-OC-15")?.reserved).toBe(4);
    const issued = applyIssue(reserved, need);
    expect(issued.find((s) => s.sku === "MET-OC-15")?.qty).toBe(6);
    expect(issued.find((s) => s.sku === "MET-OC-15")?.reserved).toBe(0);
  });

  it("подсвечивает дефицит замков", () => {
    const short = findShortages(
      [{ sku: "HW-LOCK-BORDER", name: "Замок", qty: 4, unit: "шт" }],
      stock,
    );
    expect(short).toHaveLength(1);
    expect(short[0].deficit).toBe(1);
  });

  it("собирает таблицу покрытия: наличие, потребность, дефицит и ок", () => {
    const rows = coverageRows(
      [
        { sku: "MET-OC-15", name: "Лист 1,5", qty: 4, unit: "лист" },
        { sku: "HW-LOCK-BORDER", name: "Замок", qty: 4, unit: "шт" },
      ],
      stock,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ sku: "MET-OC-15", available: 10, qty: 4, deficit: 0, ok: true });
    expect(rows[1]).toMatchObject({ sku: "HW-LOCK-BORDER", available: 3, qty: 4, deficit: 1, ok: false });
    expect(findShortages(
      [
        { sku: "MET-OC-15", name: "Лист 1,5", qty: 4, unit: "лист" },
        { sku: "HW-LOCK-BORDER", name: "Замок", qty: 4, unit: "шт" },
      ],
      stock,
    )).toHaveLength(1);
  });

  it("списывает брак", () => {
    const next = applyScrap(stock, "MET-OC-15", 1);
    expect(next[0].qty).toBe(9);
  });
});
