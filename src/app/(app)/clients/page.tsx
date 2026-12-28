import { prisma } from "@/lib/prisma";
import { createClientAction } from "@/app/actions";
import { getSession, canEditOrders } from "@/lib/auth";
import { Forbidden, PageTitle } from "@/components/ui";

export default async function ClientsPage() {
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) return <Forbidden />;
  const clients = await prisma.client.findMany({ include: { orders: true }, orderBy: { name: "asc" } });
  return (
    <div>
      <PageTitle title="Клиенты" />
      <div className="grid-2">
        <div className="card overflow-auto">
          <table>
            <thead><tr><th>Клиент</th><th>ИНН</th><th>Контакты</th><th>Заказов</th></tr></thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.inn || "—"}</td>
                  <td>{c.phone || c.email || "—"}</td>
                  <td>{c.orders.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={createClientAction} className="card grid gap-3">
          <h2 className="font-bold">Новый клиент</h2>
          <label>Название<input name="name" required /></label>
          <label>ИНН<input name="inn" /></label>
          <label>Телефон<input name="phone" /></label>
          <label>Email<input name="email" /></label>
          <label>Комментарий<textarea name="comment" rows={3} /></label>
          <button className="btn" type="submit">Сохранить</button>
        </form>
      </div>
    </div>
  );
}
