export type ProductSearchItem = {
  id: string;
  code: string;
  name: string;
};

export const PRODUCT_SEARCH_LIMIT = 40;

export function normalizeProductQuery(value: string) {
  return value.trim().toLowerCase();
}

function rankMatch(haystack: string, needle: string) {
  if (!needle) return 0;
  if (haystack === needle) return 0;
  if (haystack.startsWith(needle)) return 1;
  if (haystack.includes(needle)) return 2;
  return 3;
}

function sortByField(
  products: ProductSearchItem[],
  field: "code" | "name",
  needle: string,
) {
  return [...products].sort((a, b) => {
    const left = a[field].toLowerCase();
    const right = b[field].toLowerCase();
    const rank = rankMatch(left, needle) - rankMatch(right, needle);
    if (rank !== 0) return rank;
    return left.localeCompare(right, "ru");
  });
}

export function filterProductsByCode(
  products: ProductSearchItem[],
  query: string,
  limit = PRODUCT_SEARCH_LIMIT,
) {
  const needle = normalizeProductQuery(query);
  const matched = needle
    ? products.filter((product) => product.code.toLowerCase().includes(needle))
    : products;
  return sortByField(matched, "code", needle).slice(0, Math.max(0, limit));
}

export function filterProductsByName(
  products: ProductSearchItem[],
  query: string,
  limit = PRODUCT_SEARCH_LIMIT,
) {
  const needle = normalizeProductQuery(query);
  const matched = needle
    ? products.filter((product) => product.name.toLowerCase().includes(needle))
    : products;
  return sortByField(matched, "name", needle).slice(0, Math.max(0, limit));
}

export function findProductByExactCode(products: ProductSearchItem[], query: string) {
  const needle = normalizeProductQuery(query);
  if (!needle) return null;
  return products.find((product) => product.code.toLowerCase() === needle) ?? null;
}

export function findProductByExactName(products: ProductSearchItem[], query: string) {
  const needle = normalizeProductQuery(query);
  if (!needle) return null;
  const matches = products.filter((product) => product.name.toLowerCase() === needle);
  return matches.length === 1 ? matches[0] : null;
}
