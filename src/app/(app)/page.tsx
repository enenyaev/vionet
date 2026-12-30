import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { activeCoverage, draftCoverage, draftShopLoad, inWorkShopLoad } from "@/lib/planning";
import { IN_WORK_STATUSES } from "@/lib/order-status";
import { PageTitle, Stat } from "@/components/ui";
import { ShortageTable } from "@/components/ShortageTable";
import { num, STATUS_LABEL } from "@/lib/format";

export default async function DashboardPage() {
  const [orders, tasks, coverage, draftStock, inWork, drafts] = await Promise.all([
    prisma.order.findMany({ include: { client: true, items: true }, orderBy: { createdAt: "desc" } }),
    prisma.productionTask.count({
      where: {
        status: { not: "DONE" },
        order: { status: { in: [...IN_WORK_STATUSES] } },
      },
    }),
    activeCoverage(),
    draftCoverage(),
    inWorkShopLoad(),
    draftShopLoad(),
  ]);
  const shortages = coverage.rows.filter((row) => !row.ok);
  const draftShortages = draftStock.rows.filter((row) => !row.ok);
  const inWorkHint = inWork.orders.length
    ? inWork.orders.map((o) => o.number).join(", ")
    : "нет заказов в работе";

  return (
    <div>
      <PageTitle
        title="Сводка цеха"
        subtitle="Загрузка и дефицит считаются по заказам в работе. Черновики и просчёты показаны отдельно."
      />
      <div className="grid-4 mb-5">
        <Stat label="В работе" value={inWork.orders.length} hint={inWorkHint} />
        <Stat
          label="Черновики / просчёты"
          value={drafts.orders.length}
          hint={drafts.orders.length ? drafts.orders.map((o) => o.number).join(", ") : "черновиков нет"}
        />
        <Stat label="Задачи в очереди" value={tasks} hint="только по заказам в работе" />
        <Stat
          label="Дефицит позиций"
          value={shortages.length}
          hint={shortages.length ? "под заказы в работе" : "склад закрывает заказы в работе"}
        />
      </div>

      {inWork.plan ? (
        <div className="grid-2 mb-5">
          <div className="card">
            <h2 className="font-bold mb-2">Итого производство</h2>
            <p className="muted text-sm mb-2">По заказам в работе: {inWorkHint}</p>
            <p>Человеко-часы: <b>{num(inWork.plan.productionManHours, 2)}</b></p>
            <p>Календарное время суммы участков: <b>{num(inWork.plan.productionTotal.calendarHours, 2)} ч</b></p>
            <p>Узкое место: <span className="badge badge-warn">{inWork.plan.bottleneckName}</span></p>
            <p className="muted mt-2">Календарь узкого места: {num(inWork.plan.bottleneckHours, 2)} ч</p>
          </div>
          <div className="card">
            <h2 className="font-bold mb-2">Финальная сборка, отдельно</h2>
            <p className="muted text-sm mb-2">По заказам в работе: {inWorkHint}</p>
            <p>Человеко-часы: <b>{num(inWork.plan.assemblyManHours, 2)}</b></p>
            <p>Календарное время: <b>{num(inWork.plan.assemblyCalendarHours, 2)} ч</b></p>
            <p className="muted mt-2">Объём: {num(inWork.itemQty, 0)} шт.</p>
          </div>
        </div>
      ) : (
        <div className="card mb-5">
          <h2 className="font-bold mb-2">Нет запущенных заказов в работе</h2>
          <p className="muted">
            Сейчас нет заказов со статусом «Подтверждён», «В производстве», «Финальная сборка» или «Готов к отгрузке».
            Черновики в загрузку цеха не входят.
          </p>
        </div>
      )}

      <div className="card mb-5">
        <h2 className="font-bold mb-2">Черновики / просчёты</h2>
        {drafts.orders.length ? (
          <>
            <p>Черновиков: <b>{drafts.orders.length}</b> · объём {num(drafts.itemQty, 0)} шт.</p>
            {drafts.plan ? (
              <>
                <p>Просчёт производства: <b>{num(drafts.plan.productionManHours, 2)}</b> чел.-ч, календарь {num(drafts.plan.productionTotal.calendarHours, 2)} ч</p>
                <p>Просчёт финальной сборки: <b>{num(drafts.plan.assemblyManHours, 2)}</b> чел.-ч, календарь {num(drafts.plan.assemblyCalendarHours, 2)} ч</p>
              </>
            ) : (
              <p className="muted">У черновиков пока нет изделий с КД для просчёта.</p>
            )}
            <p className="muted text-sm mt-2">
              {drafts.orders.map((o) => o.number).join(", ")}. Эти заказы не входят в текущую загрузку цеха и в дефицит склада по умолчанию.
            </p>
          </>
        ) : (
          <p className="muted">Черновиков и просчётов сейчас нет.</p>
        )}
      </div>

      <ShortageTable
        title="Дефицит материалов под заказы в работе"
        hint={
          coverage.orders.length
            ? `Учитываются заказы в работе: ${coverage.orders.map((o) => o.number).join(", ")}. Черновики не входят.`
            : "Нет заказов в работе. Черновики в этот дефицит не входят."
        }
        rows={coverage.rows}
        needLabel="Потребность заказов в работе"
        emptyText="Нет потребности заказов в работе в материалах."
      />

      {draftStock.orders.length ? (
        <ShortageTable
          title="Просчёт дефицита по черновикам"
          hint={`Справочно по черновикам ${draftStock.orders.map((o) => o.number).join(", ")}. На картину цеха и склада по умолчанию не влияет. Позиций с нехваткой: ${draftShortages.length}.`}
          rows={draftStock.rows}
          needLabel="Потребность черновиков"
          emptyText="У черновиков нет рассчитанной потребности в материалах."
        />
      ) : null}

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
