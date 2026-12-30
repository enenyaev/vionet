import { prisma } from "@/lib/prisma";
import { createOrderAction } from "@/app/actions";
import { getSession, canEditOrders } from "@/lib/auth";
import { Forbidden, PageTitle } from "@/components/ui";

export default async function NewOrderPage() {
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) return <Forbidden />;
  const [clients, products] = await Promise.all([
    prisma.client.findMany({ orderBy: { name: "asc" } }),
    prisma.product.findMany({ orderBy: { name: "asc" } }),
  ]);
  return (
    <div>
      <PageTitle title="Новый заказ" subtitle="Номер счёта из 1С — справочное поле, без дублирования оплат." />
      <form action={createOrderAction} className="card grid gap-3 max-w-2xl">
        <label>Номер заказа<input name="number" placeholder="З-2026-016" /></label>
        <label>Клиент
          <select name="clientId" required>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Изделие
          <select name="productId" required>
            {products.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <div className="grid-2">
          <label>Тираж, шт<input name="qty" type="number" defaultValue={1} min={1} /></label>
          <label>Цена продажи, ₽/шт<input name="salePrice" type="number" defaultValue={86500} /></label>
        </div>
        <div className="grid-2">
          <label>Номер счёта / заказа в 1С<input name="invoice1c" placeholder="СЧ-000160" /></label>
          <label>Плановый срок отгрузки<input name="dueDate" type="date" /></label>
        </div>
        <label>Комментарий<textarea name="comment" rows={3} /></label>
        <button className="btn" type="submit">Создать черновик</button>
      </form>
    </div>
  );
}
