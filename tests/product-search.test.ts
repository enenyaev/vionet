import { describe, expect, it } from "vitest";
import {
  PRODUCT_SEARCH_LIMIT,
  filterProductsByCode,
  filterProductsByName,
  findProductByExactCode,
  findProductByExactName,
} from "../src/lib/product-search";

const products = [
  { id: "1", code: "Shkaf_1400_700_650", name: "Шкаф Shkaf_1400_700_650" },
  { id: "2", code: "K-1U-3", name: "Корпус кросса 1U" },
  { id: "3", code: "K-1U-12", name: "Корпус кросса 1U усиленный" },
  { id: "4", code: "OKN-24", name: "Коробка ОКН 24" },
  { id: "5", code: "PLANK-A", name: "Планка монтажная" },
];

describe("поиск изделий для себестоимости", () => {
  it("фильтрует по артикулу без учёта регистра и ставит точные совпадения выше", () => {
    expect(filterProductsByCode(products, "k-1u").map((product) => product.code)).toEqual([
      "K-1U-12",
      "K-1U-3",
    ]);
    expect(filterProductsByCode(products, "K-1U-3").map((product) => product.id)).toEqual(["2"]);
    expect(findProductByExactCode(products, "shkaf_1400_700_650")?.id).toBe("1");
  });

  it("фильтрует по наименованию и не путает его с артикулом", () => {
    expect(filterProductsByName(products, "кросс").map((product) => product.code)).toEqual([
      "K-1U-3",
      "K-1U-12",
    ]);
    expect(filterProductsByName(products, "K-1U")).toEqual([]);
    expect(filterProductsByCode(products, "кросс")).toEqual([]);
    expect(findProductByExactName(products, "планка монтажная")?.id).toBe("5");
  });

  it("ограничивает выпадающий список и при пустом запросе отдаёт начало каталога", () => {
    const many = Array.from({ length: 80 }, (_, index) => ({
      id: String(index),
      code: `SKU-${String(index).padStart(3, "0")}`,
      name: `Изделие ${index}`,
    }));
    expect(filterProductsByCode(many, "")).toHaveLength(PRODUCT_SEARCH_LIMIT);
    expect(filterProductsByName(many, "изделие")).toHaveLength(PRODUCT_SEARCH_LIMIT);
    expect(filterProductsByCode(many, "SKU-01").every((product) => product.code.includes("SKU-01"))).toBe(true);
  });
});
