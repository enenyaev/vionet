import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { createProductAction } from "@/app/actions";
import { getSession, canEditProducts } from "@/lib/auth";
import { PageTitle } from "@/components/ui";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; error?: string }>;
}) {
  const user = await getSession();
  const { q, error } = await searchParams;
  const query = (q ?? "").trim();
  const allProducts = await prisma.product.findMany({
    include: { parts: true, assemblyOps: true },
    orderBy: { name: "asc" },
  });
  const needle = query.toLowerCase();
  const products = needle
    ? allProducts.filter(
        (p) => p.code.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle),
      )
    : allProducts;
  return (
    <div>
      <PageTitle title="Изделия и спецификации" subtitle="Библиотека типовых изделий: шкаф Shkaf_1400_700_650 и отдельный перечень оптических кроссов, коробок ОКН/КОН и планок." />
      {error ? <div className="badge badge-bad mb-4">{error}</div> : null}
      <form className="card mb-4 grid-2">
        <label>
          Поиск по артикулу или названию
          <input name="q" defaultValue={query} placeholder="Например, K-1U-3 или Shkaf" />
        </label>
        <div className="flex items-end gap-2">
          <button className="btn" type="submit">Найти</button>
          {query ? <Link className="btn btn-secondary" href="/products">Сбросить</Link> : null}
        </div>
      </form>
      <div className="grid gap-3 mb-5">
        {products.length === 0 ? (
          <div className="card muted">По запросу «{query}» изделия не найдены.</div>
        ) : null}
        {products.map((p) => (
          <Link key={p.id} href={`/products/${p.id}`} className="card block">
            <div className="flex justify-between gap-3">
              <div>
                <div className="muted text-sm">Артикул {p.code}</div>
                <div className="font-bold text-lg">{p.name}</div>
                <div className="muted">{p.dimensions} · {p.ral}</div>
              </div>
              <div className="text-right">
                <div>{p.parts.filter((x) => x.inCalc).reduce((s, x) => s + x.qtyPerProduct, 0)} дет.</div>
                <div className="muted">{p.parts.filter((x) => x.inCalc).length} уникальных</div>
              </div>
            </div>
          </Link>
        ))}
      </div>
      {user && canEditProducts(user.role) ? (
        <form action={createProductAction} className="card grid gap-3 max-w-2xl">
          <h2 className="font-bold">Новое изделие</h2>
          <div className="grid-2">
            <label>Артикул<input name="code" required /></label>
            <label>Наименование<input name="name" required /></label>
          </div>
          <div className="grid-2">
            <label>Габарит<input name="dimensions" placeholder="1400 × 700 × 650" /></label>
            <label>RAL<input name="ral" defaultValue="RAL 7035" /></label>
          </div>
          <label>Материал<input name="material" defaultValue="Оцинкованная сталь" /></label>
          <label>Краска, кг/изделие<input name="paintKg" type="number" step="0.1" defaultValue={0} /></label>
          <label>Примечание<textarea name="notes" rows={3} /></label>
          <button className="btn" type="submit">Создать и загрузить DXF</button>
        </form>
      ) : null}
    </div>
  );
}
