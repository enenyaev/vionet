import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, canSeeCost } from "@/lib/auth";
import { planProduct } from "@/lib/planning";
import { updateAssemblyPeopleAction } from "@/app/actions";
import { Forbidden, PageTitle, Stat } from "@/components/ui";
import { money, num } from "@/lib/format";

export default async function CostingPage({
  searchParams,
}: {
  searchParams: Promise<{ productId?: string; qty?: string; price?: string }>;
}) {
  const user = await getSession();
  if (!user || !canSeeCost(user.role)) return <Forbidden />;
  const sp = await searchParams;
  const products = await prisma.product.findMany({ orderBy: [{ code: "asc" }, { name: "asc" }] });
  const productId = sp.productId || products[0]?.id;
  const selected = products.find((p) => p.id === productId);
  const qty = Math.max(1, Number(sp.qty || 1));
  const defaultPrice = selected?.code === "Shkaf_1400_700_650" ? 86500 : 0;
  const price = Number(sp.price || defaultPrice);
  const planned = productId ? await planProduct(productId, qty, price) : null;

  return (
    <div>
      <PageTitle title="Себестоимость" subtitle="Металл с отходом раскроя, краска, метизы, труд производства, труд сборки и накладные." />
      <form className="card mb-4 grid-4">
        <label>Артикул / изделие
          <select name="productId" defaultValue={productId}>
            {products.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label>Партия, шт<input name="qty" type="number" defaultValue={qty} /></label>
        <label>Цена продажи, ₽/шт<input name="price" type="number" defaultValue={price} /></label>
        <div className="flex items-end"><button className="btn" type="submit">Пересчитать</button></div>
      </form>

      <div className="card overflow-auto mb-4">
        <h2 className="font-bold mb-2">Изделия</h2>
        <table>
          <thead>
            <tr><th>Артикул</th><th>Название</th><th>Габарит</th><th>RAL</th></tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className={p.id === productId ? "selected-row" : undefined}>
                <td>
                  <Link href={`/costing?productId=${p.id}&qty=${qty}&price=${price}`}>{p.code}</Link>
                </td>
                <td>{p.name}</td>
                <td>{p.dimensions}</td>
                <td>{p.ral}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {planned ? (
        <>
          <div className="grid-4 mb-4">
            <Stat label="Себестоимость единицы" value={money(planned.cost.unitCost)} />
            <Stat label="Себестоимость партии" value={money(planned.cost.batchCost)} />
            <Stat label="Маржа партии" value={money(planned.cost.margin)} hint={`${num(planned.cost.marginPct, 1)}%`} />
            <Stat label="Узкое место производства" value={planned.plan.bottleneckName} />
          </div>
          <div className="grid-2 mb-4">
            <div className="card">
              <h2 className="font-bold mb-2">Состав себестоимости партии</h2>
              <table>
                <tbody>
                  <tr><td>Металл, {num(planned.cost.metalKg, 1)} кг</td><td>{money(planned.cost.metalCost)}</td></tr>
                  <tr><td>Порошковая краска, {num(planned.cost.paintKg, 2)} кг</td><td>{money(planned.cost.paintCost)}</td></tr>
                  <tr><td>Метизы и фурнитура</td><td>{money(planned.cost.hardwareCost)}</td></tr>
                  <tr><td>Труд производства</td><td>{money(planned.cost.productionLabor)}</td></tr>
                  <tr><td>Труд финальной сборки</td><td>{money(planned.cost.assemblyLabor)}</td></tr>
                  <tr><td>Накладные {planned.settings.overheadPct}%</td><td>{money(planned.cost.overhead)}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="card">
              <h2 className="font-bold mb-2">Два контура времени</h2>
              <p>Производство, чел.-ч: <b>{num(planned.plan.productionManHours, 2)}</b></p>
              <p>Сборка, чел.-ч: <b>{num(planned.plan.assemblyManHours, 2)}</b></p>
              <p>Календарь производства (сумма участков): {num(planned.plan.productionTotal.calendarHours, 2)} ч</p>
              <p>Календарь сборки: {num(planned.plan.assemblyCalendarHours, 2)} ч</p>
              <p className="muted mt-2">Справочно всего по заказу: {num(planned.plan.grandManHours, 2)} чел.-ч, {num(planned.plan.grandCalendarHours, 2)} календ. ч</p>
              <form action={updateAssemblyPeopleAction} className="mt-3 flex gap-2 items-end">
                <label>Сборщиков<input name="assemblyPeople" type="number" min={1} defaultValue={planned.settings.assemblyPeople} /></label>
                <button className="btn btn-secondary" type="submit">Применить</button>
              </form>
            </div>
          </div>
          <SectionTable title="ИТОГО Производство" rows={planned.plan.production} total={planned.plan.productionTotal} />
          <div className="mt-4">
            <SectionTable title="ИТОГО Финальная сборка" rows={[planned.plan.assembly]} total={planned.plan.assembly} />
          </div>
        </>
      ) : null}
    </div>
  );
}

function SectionTable({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { name: string; machines: number; baseMin: number; setupMin: number; manHours: number; machineHours: number; calendarHours: number; bottleneck: boolean; note?: string }[];
  total: { manHours: number; machineHours: number; calendarHours: number };
}) {
  return (
    <div className="card overflow-auto">
      <h2 className="font-bold mb-2">{title}</h2>
      <table>
        <thead>
          <tr>
            <th>Участок</th><th>Станков</th><th>База, мин</th><th>ПЗВ, мин</th>
            <th>Чел.-ч</th><th>Станко-ч</th><th>Календ., ч</th><th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{r.name}{r.note ? <div className="muted text-xs">{r.note}</div> : null}</td>
              <td>{r.machines}</td>
              <td>{num(r.baseMin, 1)}</td>
              <td>{num(r.setupMin, 1)}</td>
              <td>{num(r.manHours, 2)}</td>
              <td>{num(r.machineHours, 2)}</td>
              <td>{num(r.calendarHours, 2)}</td>
              <td>{r.bottleneck ? <span className="badge badge-warn">узкое место</span> : null}</td>
            </tr>
          ))}
          <tr>
            <td><b>{title}</b></td>
            <td></td><td></td><td></td>
            <td><b>{num(total.manHours, 2)}</b></td>
            <td><b>{num(total.machineHours, 2)}</b></td>
            <td><b>{num(total.calendarHours, 2)}</b></td>
            <td></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
