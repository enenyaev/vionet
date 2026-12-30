import { updateOrderAction } from "@/app/actions";
import { STATUS_LABEL } from "@/lib/format";

type ClientOption = { id: string; name: string };
type ItemRow = {
  id: string;
  qty: number;
  salePrice: number;
  product: { code: string; name: string };
};

export function OrderEditForm({
  order,
  clients,
  items,
}: {
  order: {
    id: string;
    number: string;
    clientId: string;
    invoice1c: string | null;
    dueDate: Date | null;
    comment: string | null;
    status: string;
    launchedAt: Date | null;
  };
  clients: ClientOption[];
  items: ItemRow[];
}) {
  const canEditItems = order.status === "DRAFT" && !order.launchedAt;
  const canEditStatus = !order.launchedAt;
  const dueValue = order.dueDate ? order.dueDate.toISOString().slice(0, 10) : "";

  return (
    <form action={updateOrderAction} className="card grid gap-3 mb-4">
      <input type="hidden" name="orderId" value={order.id} />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-bold">Редактирование заказа</h2>
          <p className="muted text-sm mt-1">
            Клиент выбирается из справочника «Клиенты». Номер, срок, счёт 1С и комментарий можно править в любой момент.
          </p>
        </div>
        <button className="btn" type="submit">Сохранить изменения</button>
      </div>
      <div className="grid-2">
        <label>
          Номер заказа
          <input name="number" required defaultValue={order.number} />
        </label>
        <label>
          Клиент
          <select name="clientId" required defaultValue={order.clientId}>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid-2">
        <label>
          Номер счёта / заказа в 1С
          <input name="invoice1c" defaultValue={order.invoice1c ?? ""} placeholder="СЧ-000160" />
        </label>
        <label>
          Плановый срок отгрузки
          <input name="dueDate" type="date" defaultValue={dueValue} />
        </label>
      </div>
      {canEditStatus ? (
        <label>
          Статус
          <select name="status" defaultValue={order.status}>
            {(["DRAFT", "CONFIRMED", "CANCELLED"] as const).map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
            {!["DRAFT", "CONFIRMED", "CANCELLED"].includes(order.status) ? (
              <option value={order.status}>{STATUS_LABEL[order.status]}</option>
            ) : null}
          </select>
        </label>
      ) : (
        <p className="muted text-sm">
          Статус «{STATUS_LABEL[order.status]}» ведётся производством и здесь не меняется.
        </p>
      )}
      <label>
        Комментарий
        <textarea name="comment" rows={3} defaultValue={order.comment ?? ""} />
      </label>
      {canEditItems ? (
        <div className="overflow-auto">
          <h3 className="font-semibold mb-2">Позиции черновика</h3>
          <p className="muted text-sm mb-2">
            Количество и цену можно править, пока заказ не подтверждён и не запущен. Состав изделий и блок «ожидают КД» не меняются.
          </p>
          <table>
            <thead>
              <tr>
                <th>Изделие</th>
                <th>Кол-во</th>
                <th>Цена продажи, ₽/шт</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    {item.product.name}
                    <div className="muted text-xs">Артикул {item.product.code}</div>
                    <input type="hidden" name="itemId" value={item.id} />
                  </td>
                  <td>
                    <input name={`qty_${item.id}`} type="number" min={1} step={1} defaultValue={item.qty} />
                  </td>
                  <td>
                    <input name={`salePrice_${item.id}`} type="number" min={0} step="0.01" defaultValue={item.salePrice} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted text-sm">
          После подтверждения или запуска состав и количества позиций не редактируются, чтобы не сбить резерв и расчёт производства.
        </p>
      )}
    </form>
  );
}
