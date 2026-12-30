import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { receiptAction, scrapAction } from "@/app/actions";
import { getSession, canWarehouse } from "@/lib/auth";
import { listWarehouseOrders, warehouseCoverage } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { BulkReceipt } from "@/components/BulkReceipt";
import { WarehouseOrderPicker } from "@/components/WarehouseOrderPicker";
import { money, num, STATUS_LABEL } from "@/lib/format";
import {
  buildWarehouseStockRows,
  kindLabel,
  parseWarehouseOrderSelection,
  parseWarehouseView,
  warehouseExportHref,
  warehousePageHref,
  warehouseTotals,
  warehouseViewTitle,
} from "@/lib/warehouse-view";

export default async function WarehousePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; orders?: string; orderIds?: string }>;
}) {
  const user = await getSession();
  const params = await searchParams;
  const view = parseWarehouseView(params.view);
  const selection = parseWarehouseOrderSelection(params);
  const [items, moves, orders] = await Promise.all([
    prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    prisma.stockMove.findMany({ include: { item: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    listWarehouseOrders(),
  ]);
  const coverage = await warehouseCoverage(selection.mode === "selected" ? selection.orderIds : undefined);
  const canEdit = Boolean(user && canWarehouse(user.role));
  const stockRows = buildWarehouseStockRows(items, coverage.rows, view);
  const totals = warehouseTotals(stockRows);
  const selectedOrders = coverage.orders;
  const orderHint = selection.mode === "all"
    ? selectedOrders.length
      ? `Потребность и дефицит по всем открытым заказам, включая черновики: ${selectedOrders.map((order) => order.number).join(", ")}.`
      : "Сейчас нет открытых заказов, потребность и дефицит равны нулю."
    : selectedOrders.length
      ? `Потребность и дефицит по выбранным заказам: ${selectedOrders.map((order) => `${order.number} (${STATUS_LABEL[order.status] ?? order.status})`).join(", ")}.`
      : "Выбранные заказы не найдены среди открытых. Нажмите «Все» или выберите заказ заново.";
  return (
    <div>
      <PageTitle title="Склад" subtitle="Приход → резерв при запуске заказа → расход в изделие. Дефицит подсвечивается автоматически." />

      <div className="card overflow-auto mb-4">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div>
            <h2 className="font-bold">Позиции склада</h2>
            <p className="muted text-sm mt-1">
              Цены указаны за единицу с НДС. В видах «Итого» и «В наличии» сумма = наличие × цена. В виде «Только дефицит» сумма = дефицит × цена.
            </p>
          </div>
          <a className="btn btn-secondary" href={warehouseExportHref(view, selection)}>Выгрузить в Excel</a>
        </div>
        <WarehouseOrderPicker
          orders={orders.map((order) => ({
            id: order.id,
            number: order.number,
            status: order.status,
            clientName: order.client.name,
          }))}
          view={view}
          selection={selection}
        />
        <p className="muted text-sm mb-3">{orderHint}</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {([
            ["all", "Итого (весь склад)"],
            ["stock", "В наличии"],
            ["deficit", "Только дефицит"],
          ] as const).map(([key, label]) => (
            <Link
              key={key}
              href={warehousePageHref(key, selection)}
              className={`btn ${view === key ? "" : "btn-secondary"}`}
            >
              {label}
            </Link>
          ))}
        </div>
        <p className="muted text-sm mb-2">{warehouseViewTitle(view)} · {stockRows.length} поз.</p>
        {view === "deficit" && stockRows.length === 0 ? (
          <p className="muted">По выбранным заказам нет позиций с дефицитом.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Наименование / артикул</th>
                <th>Категория</th>
                <th>Ед. изм.</th>
                <th>Текущее наличие</th>
                <th>Потребность</th>
                <th>Дефицит</th>
                <th>Цена за ед. (с НДС)</th>
                <th>Сумма (с НДС)</th>
              </tr>
            </thead>
            <tbody>
              {stockRows.map((row) => (
                <tr key={row.sku} className={row.deficit > 0 ? "shortage-row" : undefined}>
                  <td>
                    {row.name}
                    <div className="muted text-xs">
                      {row.sku}
                      {row.thicknessMm ? ` · ${row.thicknessMm} мм` : ""}
                      {row.format ? ` · ${row.format}` : ""}
                      {row.ral ? ` · ${row.ral}` : ""}
                    </div>
                  </td>
                  <td>{kindLabel(row.kind)}</td>
                  <td>{row.unit}</td>
                  <td>{num(row.qty, 2)}</td>
                  <td>{num(row.need, 2)}</td>
                  <td className={row.deficit > 0 ? "text-[var(--bad)] font-bold" : ""}>
                    {row.deficit > 0 ? num(row.deficit, 2) : "—"}
                  </td>
                  <td>{money(row.price)}</td>
                  <td>{money(row.sum)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={7}><b>Итого с НДС</b></td>
                <td><b>{money(totals.viewSum)}</b></td>
              </tr>
              {view !== "deficit" ? (
                <tr>
                  <td colSpan={7}>Сумма дефицита к закупке с НДС</td>
                  <td>{money(totals.deficitSum)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        )}
      </div>

      {canEdit ? <BulkReceipt /> : null}

      {canEdit ? (
        <div className="grid-2 mb-4">
          <form action={receiptAction} className="card grid gap-3">
            <h2 className="font-bold">Приход</h2>
            <label>Артикул / SKU<input name="sku" required placeholder="MET-OC-15" /></label>
            <label>Наименование<input name="name" placeholder="если новая позиция" /></label>
            <div className="grid-2">
              <label>Тип
                <select name="kind" defaultValue="METAL">
                  <option value="METAL">Металл</option>
                  <option value="PAINT">Краска</option>
                  <option value="HARDWARE">Метизы</option>
                </select>
              </label>
              <label>Ед.<input name="unit" defaultValue="лист" /></label>
            </div>
            <div className="grid-2">
              <label>Толщина, мм<input name="thicknessMm" /></label>
              <label>Формат<input name="format" placeholder="1250×2500" /></label>
            </div>
            <label>RAL<input name="ral" /></label>
            <div className="grid-2">
              <label>Количество<input name="qty" type="number" step="0.01" required /></label>
              <label>Цена за ед. (с НДС)<input name="price" type="number" step="0.01" /></label>
            </div>
            <button className="btn" type="submit">Оприходовать</button>
          </form>
          <form action={scrapAction} className="card grid gap-3">
            <h2 className="font-bold">Списание на брак / дорезку</h2>
            <label>SKU
              <select name="sku">{items.map((i) => <option key={i.id} value={i.sku}>{i.name}</option>)}</select>
            </label>
            <label>Количество<input name="qty" type="number" step="0.01" required /></label>
            <label>Комментарий<input name="comment" /></label>
            <button className="btn btn-secondary" type="submit">Списать</button>
          </form>
        </div>
      ) : null}

      <div className="card overflow-auto">
        <h2 className="font-bold mb-2">Последние движения</h2>
        <table>
          <thead><tr><th>Когда</th><th>Позиция</th><th>Тип</th><th>Кол-во</th><th>Комментарий</th></tr></thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id}>
                <td>{m.createdAt.toLocaleString("ru-RU")}</td>
                <td>{m.item.name}</td>
                <td>{m.type}</td>
                <td>{num(m.qty, 2)}</td>
                <td>{m.comment}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
