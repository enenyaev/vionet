import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, canSeeCost } from "@/lib/auth";
import { activeCoverage, planProduct } from "@/lib/planning";
import { PageTitle, Stat } from "@/components/ui";
import { ShortageTable } from "@/components/ShortageTable";
import { money, num, STATUS_LABEL } from "@/lib/format";

export default async function DashboardPage() {
  const user = await getSession();
  const [orders, tasks, coverage, product] = await Promise.all([
    prisma.order.findMany({ include: { client: true, items: true }, orderBy: { createdAt: "desc" } }),
    prisma.productionTask.findMany({ where: { status: { not: "DONE" } } }),
    activeCoverage(),
    prisma.product.findUnique({ where: { code: "Shkaf_1400_700_650" } }),
  ]);
  const shortages = coverage.rows.filter((row) => !row.ok);
  const plan = product ? await planProduct(product.id, 1, 86500) : null;
  const active = orders.filter((o) => !["SHIPPED", "CANCELLED"].includes(o.status));

  return (
    <div>
      <PageTitle
        title="Сводка цеха"
        subtitle="Производство и финальная сборка считаются раздельно. Узкое место — только внутри производства."
      />
      <div className="grid-4 mb-5">
        <Stat label="Активные заказы" value={active.length} />
        <Stat label="Задачи в очереди" value={tasks.length} />
        <Stat label="Дефицит позиций" value={shortages.length} hint={shortages.length ? "под активные заказы" : "склад закрывает потребность"} />
        {plan && user && canSeeCost(user.role) ? (
          <Stat label="Себестоимость шкафа" value={money(plan.cost.unitCost)} hint={`маржа ${num(plan.cost.marginPct, 1)}% при цене 86 500 ₽`} />
        ) : (
          <Stat label="Узкое место" value={plan?.plan.bottleneckName ?? "—"} hint={plan ? `${num(plan.plan.bottleneckHours, 2)} ч на шкаф` : ""} />
        )}
      </div>

      {plan ? (
        <div className="grid-2 mb-5">
          <div className="card">
            <h2 className="font-bold mb-2">Итого производство, 1 шкаф</h2>
            <p>Человеко-часы: <b>{num(plan.plan.productionManHours, 2)}</b></p>
            <p>Календарное время суммы участков: <b>{num(plan.plan.productionTotal.calendarHours, 2)} ч</b></p>
            <p>Узкое место: <span className="badge badge-warn">{plan.plan.bottleneckName}</span></p>
            <p className="muted mt-2">Шкафов за смену по узкому месту: {num(plan.plan.productsPerShift, 1)}</p>
          </div>
          <div className="card">
            <h2 className="font-bold mb-2">Финальная сборка, отдельно</h2>
            <p>Человеко-часы: <b>{num(plan.plan.assemblyManHours, 2)}</b></p>
            <p>Календарное время: <b>{num(plan.plan.assemblyCalendarHours, 2)} ч</b> при {plan.settings.assemblyPeople} сборщ.</p>
            <p className="muted mt-2">Справочно всего: {num(plan.plan.grandCalendarHours, 2)} ч календарных</p>
          </div>
        </div>
      ) : null}

      <ShortageTable
        title="Общий дефицит материалов"
        hint={
          coverage.orders.length
            ? `Сводка по складу для заказов ${coverage.orders.map((o) => o.number).join(", ")}. Черновики не учитываются.`
            : "Нет подтверждённых или запущенных заказов. Черновики в общий дефицит не входят."
        }
        rows={coverage.rows}
        needLabel="Потребность активных заказов"
        emptyText="Нет потребности активных заказов в материалах."
      />

      <div className="card overflow-auto">
        <div className="flex justify-between mb-3">
          <h2 className="font-bold">Последние заказы</h2>
          <Link href="/orders" className="btn btn-secondary">Все заказы</Link>
        </div>
        <table>
          <thead>
            <tr><th>Номер</th><th>Клиент</th><th>Статус</th><th>Срок</th></tr>
          </thead>
          <tbody>
            {orders.slice(0, 8).map((o) => (
              <tr key={o.id}>
                <td><Link href={`/orders/${o.id}`}>{o.number}</Link></td>
                <td>{o.client.name}</td>
                <td><span className="badge">{STATUS_LABEL[o.status]}</span></td>
                <td>{o.dueDate ? o.dueDate.toLocaleDateString("ru-RU") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
