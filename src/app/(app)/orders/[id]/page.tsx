import Link from "next/link";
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
import { planOrder, orderCoverage } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { dateRu, dtRu, money, num, STAGE_LABEL, STATUS_LABEL, TASK_LABEL } from "@/lib/format";
import { FilePick } from "@/components/FilePick";
import { OrderEditForm } from "@/components/OrderEditForm";
import { ShortageTable } from "@/components/ShortageTable";

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const user = await getSession();
  const packed = await prisma.order.findUnique({
    where: { id },
    include: {
      comments: { include: { user: true }, orderBy: { createdAt: "desc" } },
      attachments: true,
      tasks: { orderBy: { title: "asc" } },
    },
  });
  if (!packed) notFound();
  const planned = await planOrder(packed.id);
  const { order, itemPlans, plan, cost, settings } = planned;
  const coverage = await orderCoverage(order.id);
  const canEdit = Boolean(user && canEditOrders(user.role));
  const clients = canEdit ? await prisma.client.findMany({ orderBy: { name: "asc" } }) : [];
  const matchedQty = order.items.reduce((s, i) => s + i.qty, 0);
  const pendingQty = order.pendingItems.reduce((s, i) => s + i.qty, 0);
  const partsCount = itemPlans.reduce((s, x) => s + x.planned.plan.partsCount * x.item.qty, 0);
  const cutLengthM = itemPlans.reduce((s, x) => s + x.planned.plan.cutLengthM * x.item.qty, 0);
  const bends = itemPlans.reduce((s, x) => s + x.planned.plan.bends * x.item.qty, 0);
  const paintConfirmed = itemPlans.reduce((s, x) => s + x.planned.plan.paintAreaM2 * x.item.qty, 0);
  const paintAll08 = itemPlans.reduce(
    (s, x) => s + x.item.product.paintAreaIfAll08psM2 * x.item.qty,
    0,
  );
  const showPaintScenario = paintAll08 - paintConfirmed > 0.05;

  return (
    <div>
      <PageTitle
        title={order.number}
        subtitle={`${order.client.name} · ${STATUS_LABEL[order.status]} · ${STAGE_LABEL[order.stage]}`}
        actions={canEdit ? <Link className="btn btn-secondary" href={`/orders/${order.id}/edit`}>Редактировать заказ</Link> : null}
      />
      {saved ? <div className="badge badge-ok mb-4">Изменения сохранены</div> : null}
      {error ? <div className="badge badge-bad mb-4">{error}</div> : null}
      {canEdit ? (
        <OrderEditForm
          order={order}
          clients={clients}
          items={itemPlans.map(({ item }) => ({
            id: item.id,
            qty: item.qty,
            salePrice: item.salePrice,
            product: { code: item.product.code, name: item.product.name },
          }))}
        />
      ) : null}
      <div className="grid-3 mb-4">
        <div className="card"><div className="muted">Счёт / заказ в 1С</div><b>{order.invoice1c || "не указан"}</b></div>
        <div className="card"><div className="muted">Срок отгрузки</div><b>{dateRu(order.dueDate)}</b></div>
        <div className="card">
          <div className="muted">Перечень</div>
          <b>{order.items.length} изд. · {num(matchedQty, 0)} шт.</b>
          {pendingQty ? <div className="muted text-sm mt-1">ещё {num(pendingQty, 0)} шт. ожидают КД</div> : null}
        </div>
      </div>

      {order.comment ? (
        <div className="card mb-4">
          <div className="muted text-sm">Комментарий к заказу</div>
          <p className="mt-1">{order.comment}</p>
        </div>
      ) : null}

      <ShortageTable
        title="Дефицит материалов по заказу"
        hint="Потребность считается по изделиям с КД. Позиции «ожидают КД» в металл и склад не входят. Наличие — доступный остаток с учётом резерва других заказов."
        rows={coverage}
        needLabel="Потребность по заказу"
        emptyText="По этому заказу нет рассчитанной потребности в материалах."
      />

      {itemPlans.length ? (
        <div className="grid-2 mb-4">
          <div className="card">
            <h2 className="font-bold mb-2">Производство</h2>
            <p>Человеко-часы: {num(plan.productionManHours, 2)}</p>
            <p>Узкое место: {plan.bottleneckName}</p>
            <p>Календарь узкого места: {num(plan.bottleneckHours, 2)} ч</p>
            <p className="muted text-sm mt-2">Резка, КПП, гибка, сварка/запрессовка и покраска. Финальная сборка сюда не входит.</p>
          </div>
          <div className="card">
            <h2 className="font-bold mb-2">Финальная сборка</h2>
            <p>Человеко-часы: {num(plan.assemblyManHours, 2)}</p>
            <p>Календарь: {num(plan.assemblyCalendarHours, 2)} ч</p>
            {user && canSeeCost(user.role) ? (
              <p className="mt-2">Себестоимость партии: <b>{money(cost.batchCost)}</b>{cost.salePrice ? `, маржа ${num(cost.marginPct, 1)}%` : ""}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {itemPlans.length ? (
        <div className="grid-4 mb-4">
          <div className="card"><div className="muted">Деталей в расчёте</div><b>{num(partsCount, 0)}</b></div>
          <div className="card"><div className="muted">Длина реза</div><b>{num(cutLengthM, 1)} м</b></div>
          <div className="card"><div className="muted">Гибы</div><b>{num(bends, 0)}</b></div>
          <div className="card">
            <div className="muted">Покраска по КД</div>
            <b>{num(paintConfirmed, 1)} м²</b>
            {showPaintScenario ? (
              <div className="muted text-sm mt-1">если красить все детали из 08пс: {num(paintAll08, 1)} м²</div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="card overflow-auto mb-4">
        <h2 className="font-bold mb-2">Изделия заказа</h2>
        <table>
          <thead>
            <tr>
              <th>Изделие</th><th>Кол-во</th><th>Исходные строки</th><th>Сварка / запрессовка</th><th>Сборка</th><th>Покраска</th>
            </tr>
          </thead>
          <tbody>
            {itemPlans.map(({ item, planned: row }) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/products/${item.productId}`}>{item.product.name}</Link>
                  <div className="muted text-xs">{item.product.code}</div>
                </td>
                <td>{num(item.qty, 0)}</td>
                <td className="muted text-sm">{item.sourceNote || "—"}</td>
                <td>
                  {num((item.product.weldMinPerProduct ?? settings.weldMinPerProduct) + item.product.pressMinPerProduct, 1)} мин/изд.
                  {item.product.weldMinPerProduct == null ? <div className="muted text-xs mt-1">норма шкафа</div> : null}
                  {item.product.weldNormEstimated ? <div className="badge badge-warn mt-1">оценка</div> : null}
                </td>
                <td>
                  {num(row.plan.assemblyOpsMin, 1)} мин/изд.
                  {item.product.assemblyNormEstimated ? <div className="badge badge-warn mt-1">оценка</div> : null}
                </td>
                <td>
                  {row.plan.paintAreaM2 > 0
                    ? `${item.product.ral} · ${num(row.plan.paintAreaM2, 3)} м²/изд.`
                    : "покрытие в КД не указано"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {order.pendingItems.length ? (
        <div className="card overflow-auto mb-4">
          <h2 className="font-bold mb-2">Ожидают КД — {num(pendingQty, 0)} шт.</h2>
          <p className="muted text-sm mb-3">
            Эти позиции есть в исходном перечне, но в архиве нет конструкторской документации.
            Они видны в заказе и не входят в расчёт металла, реза, гибки, сварки, покраски и сборки.
          </p>
          <table>
            <thead>
              <tr><th>Позиция</th><th>Кол-во</th><th>Исходные строки</th><th>Статус</th></tr>
            </thead>
            <tbody>
              {order.pendingItems.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{num(p.qty, 0)}</td>
                  <td>{p.sourceLines || "—"}</td>
                  <td>
                    <span className="badge badge-warn">ожидает КД</span>
                    {p.note ? <div className="muted text-xs mt-1">{p.note}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 mb-4">
        {user && canEditOrders(user.role) && order.status === "DRAFT" ? (
          <form action={confirmOrderAction}><input type="hidden" name="orderId" value={order.id} /><button className="btn btn-secondary">Подтвердить</button></form>
        ) : null}
        {user && canEditOrders(user.role) && ["DRAFT", "CONFIRMED"].includes(order.status) ? (
          <form action={launchOrderAction}><input type="hidden" name="orderId" value={order.id} /><button className="btn">Запустить в производство</button></form>
        ) : null}
        {user && canShop(user.role) && packed.launchedAt ? (
          <form action={issueOrderMaterialsAction}><input type="hidden" name="orderId" value={order.id} /><button className="btn btn-secondary">Списать материалы по спецификации</button></form>
        ) : null}
      </div>

      <div className="grid-2">
        <div className="card">
          <h2 className="font-bold mb-2">Очередь участков</h2>
          <table>
            <thead><tr><th>Задача</th><th>План, мин</th><th>Факт</th><th>Статус</th></tr></thead>
            <tbody>
              {packed.tasks.filter((t) => t.planMin > 0).map((t) => (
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
          {packed.comments.map((c) => (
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
            {packed.attachments.map((a) => <li key={a.id}>{a.filename}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
