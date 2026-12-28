import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, canEditOrders, canSeeCost, canShop } from "@/lib/auth";
import {
  addOrderCommentAction,
  confirmOrderAction,
  issueOrderMaterialsAction,
  launchOrderAction,
  uploadOrderFileAction,
} from "@/app/actions";
import { planProduct, orderShortages } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { dateRu, dtRu, money, num, STAGE_LABEL, STATUS_LABEL, TASK_LABEL } from "@/lib/format";
import { FilePick } from "@/components/FilePick";

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSession();
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      client: true,
      items: { include: { product: true } },
      comments: { include: { user: true }, orderBy: { createdAt: "desc" } },
      attachments: true,
      tasks: { orderBy: { title: "asc" } },
    },
  });
  if (!order) notFound();
  const item = order.items[0];
  const planned = item ? await planProduct(item.productId, item.qty, item.salePrice) : null;
  const shortages = await orderShortages(order.id);

  return (
    <div>
      <PageTitle
        title={order.number}
        subtitle={`${order.client.name} · ${STATUS_LABEL[order.status]} · ${STAGE_LABEL[order.stage]}`}
      />
      <div className="grid-3 mb-4">
        <div className="card"><div className="muted">Счёт / заказ в 1С</div><b>{order.invoice1c || "не указан"}</b></div>
        <div className="card"><div className="muted">Срок отгрузки</div><b>{dateRu(order.dueDate)}</b></div>
        <div className="card"><div className="muted">Тираж</div><b>{item ? `${item.product.name} × ${item.qty}` : "—"}</b></div>
      </div>

      {shortages.length ? (
        <div className="card mb-4">
          <h2 className="font-bold mb-2">Дефицит под этот заказ</h2>
          {shortages.map((s) => (
            <div key={s.sku} className="badge badge-bad mr-2 mb-2">{s.name}: −{num(s.deficit, 2)} {s.unit}</div>
          ))}
        </div>
      ) : null}

      {planned ? (
        <div className="grid-2 mb-4">
          <div className="card">
            <h2 className="font-bold mb-2">Производство</h2>
            <p>Человеко-часы: {num(planned.plan.productionManHours, 2)}</p>
            <p>Узкое место: {planned.plan.bottleneckName}</p>
            <p>Календарь узкого места: {num(planned.plan.bottleneckHours, 2)} ч</p>
          </div>
          <div className="card">
            <h2 className="font-bold mb-2">Финальная сборка</h2>
            <p>Человеко-часы: {num(planned.plan.assemblyManHours, 2)}</p>
            <p>Календарь: {num(planned.plan.assemblyCalendarHours, 2)} ч</p>
            {user && canSeeCost(user.role) ? (
              <p className="mt-2">Себестоимость партии: <b>{money(planned.cost.batchCost)}</b>, маржа {num(planned.cost.marginPct, 1)}%</p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 mb-4">
        {user && canEditOrders(user.role) && order.status === "DRAFT" ? (
          <form action={confirmOrderAction}><input type="hidden" name="orderId" value={order.id} /><button className="btn btn-secondary">Подтвердить</button></form>
        ) : null}
        {user && canEditOrders(user.role) && ["DRAFT", "CONFIRMED"].includes(order.status) ? (
          <form action={launchOrderAction}><input type="hidden" name="orderId" value={order.id} /><button className="btn">Запустить в производство</button></form>
        ) : null}
        {user && canShop(user.role) && order.launchedAt ? (
          <form action={issueOrderMaterialsAction}><input type="hidden" name="orderId" value={order.id} /><button className="btn btn-secondary">Списать материалы по спецификации</button></form>
        ) : null}
      </div>

      <div className="grid-2">
        <div className="card">
          <h2 className="font-bold mb-2">Очередь участков</h2>
          <table>
            <thead><tr><th>Задача</th><th>План, мин</th><th>Факт</th><th>Статус</th></tr></thead>
            <tbody>
              {order.tasks.filter((t) => t.planMin > 0).map((t) => (
                <tr key={t.id}>
                  <td>{t.title}</td>
                  <td>{num(t.planMin, 1)}</td>
                  <td>{t.factMin != null ? num(t.factMin, 1) : "—"}</td>
                  <td className="nowrap">{TASK_LABEL[t.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card grid gap-3">
          <h2 className="font-bold">Комментарии и КД</h2>
          <form action={addOrderCommentAction} className="grid gap-2">
            <input type="hidden" name="orderId" value={order.id} />
            <textarea name="text" rows={3} placeholder="Комментарий к заказу" />
            <button className="btn btn-secondary" type="submit">Добавить комментарий</button>
          </form>
          {order.comments.map((c) => (
            <div key={c.id} className="border-t border-[var(--line)] pt-2">
              <div className="text-sm muted">{c.user.name} · {dtRu(c.createdAt)}</div>
              <div>{c.text}</div>
            </div>
          ))}
          <form action={uploadOrderFileAction} className="grid gap-2">
            <input type="hidden" name="orderId" value={order.id} />
            <FilePick name="file" />
            <button className="btn btn-ghost" type="submit">Прикрепить КД / DXF</button>
          </form>
          <ul className="text-sm">
            {order.attachments.map((a) => <li key={a.id}>{a.filename}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
