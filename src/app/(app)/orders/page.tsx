import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, canEditOrders } from "@/lib/auth";
import { PageTitle } from "@/components/ui";
import { STATUS_LABEL, STAGE_LABEL, dateRu } from "@/lib/format";

export default async function OrdersPage() {
  const user = await getSession();
  const orders = await prisma.order.findMany({
    include: { client: true, items: { include: { product: true } } },
    orderBy: { createdAt: "desc" },
  });
  return (
    <div>
      <PageTitle
        title="Заказы клиентов"
        subtitle="Оплаты ведутся в 1С. Здесь только справочный номер счёта."
        actions={user && canEditOrders(user.role) ? <Link className="btn" href="/orders/new">Новый заказ</Link> : null}
      />
      <div className="card overflow-auto">
        <table>
          <thead>
            <tr>
              <th>Номер</th><th>Клиент</th><th>Изделия</th><th>1С</th><th>Срок</th><th>Этап</th><th>Статус</th>
              {user && canEditOrders(user.role) ? <th></th> : null}
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/orders/${o.id}`}>{o.number}</Link></td>
                <td>{o.client.name}</td>
                <td>
                  {o.items.length > 3
                    ? `${o.items.length} изд. · ${o.items.reduce((s, i) => s + i.qty, 0).toLocaleString("ru-RU")} шт.`
                    : o.items.map((i) => `${i.product.code} × ${i.qty}`).join(", ")}
                </td>
                <td>{o.invoice1c || "—"}</td>
                <td>{dateRu(o.dueDate)}</td>
                <td>{STAGE_LABEL[o.stage]}</td>
                <td><span className="badge">{STATUS_LABEL[o.status]}</span></td>
                {user && canEditOrders(user.role) ? (
                  <td><Link href={`/orders/${o.id}/edit`}>Изменить</Link></td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
