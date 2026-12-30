"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ProductSearchCombobox } from "@/components/ProductSearchCombobox";
import type { ProductSearchItem } from "@/lib/product-search";

export function CostingProductPicker({
  products,
  selectedId,
  qty,
  price,
}: {
  products: ProductSearchItem[];
  selectedId?: string;
  qty: number;
  price: number;
}) {
  const router = useRouter();
  const selected = useMemo(
    () => products.find((product) => product.id === selectedId) ?? products[0] ?? null,
    [products, selectedId],
  );
  const [qtyValue, setQtyValue] = useState(String(qty));
  const [priceValue, setPriceValue] = useState(String(price));

  useEffect(() => {
    setQtyValue(String(qty));
    setPriceValue(String(price));
  }, [qty, price]);

  function costingHref(productId: string, nextQty = qtyValue, nextPrice = priceValue) {
    const params = new URLSearchParams({
      productId,
      qty: String(Math.max(1, Number(nextQty) || 1)),
      price: String(Number(nextPrice) || 0),
    });
    return `/costing?${params.toString()}`;
  }

  function selectProduct(product: ProductSearchItem) {
    router.push(costingHref(product.id));
  }

  return (
    <form
      className="card mb-4 grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!selected) return;
        router.push(costingHref(selected.id));
      }}
    >
      <input type="hidden" name="productId" value={selected?.id ?? ""} />
      <div className="grid-2">
        <ProductSearchCombobox
          label="Поиск по артикулу"
          field="code"
          products={products}
          selected={selected}
          placeholder="Например, Shkaf_1400_700_650"
          onSelect={selectProduct}
        />
        <ProductSearchCombobox
          label="Поиск по наименованию"
          field="name"
          products={products}
          selected={selected}
          placeholder="Например, шкаф или кросс"
          onSelect={selectProduct}
        />
      </div>
      <div className="grid-3">
        <label>
          Партия, шт
          <input
            name="qty"
            type="number"
            min={1}
            value={qtyValue}
            onChange={(event) => setQtyValue(event.target.value)}
          />
        </label>
        <label>
          Цена продажи, ₽/шт
          <input
            name="price"
            type="number"
            value={priceValue}
            onChange={(event) => setPriceValue(event.target.value)}
          />
        </label>
        <div className="flex items-end">
          <button className="btn" type="submit">
            Пересчитать
          </button>
        </div>
      </div>
    </form>
  );
}
