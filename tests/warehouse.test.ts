import { describe, expect, it } from "vitest";
import {
  applyIssue,
  applyReserve,
  applyScrap,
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

  it("списывает брак", () => {
    const next = applyScrap(stock, "MET-OC-15", 1);
    expect(next[0].qty).toBe(9);
  });
});
