import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { receiptAction, scrapAction } from "@/app/actions";
import { getSession, canWarehouse } from "@/lib/auth";
import { activeCoverage, draftCoverage } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { ShortageTable } from "@/components/ShortageTable";
import { BulkReceipt } from "@/components/BulkReceipt";
import { money, num } from "@/lib/format";
import {
  buildWarehouseStockRows,
  kindLabel,
  parseWarehouseView,
  warehouseTotals,
  warehouseViewTitle,
} from "@/lib/warehouse-view";

export default async function WarehousePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await getSession();
  const { view: viewRaw } = await searchParams;
  const view = parseWarehouseView(viewRaw);
  const [items, moves, coverage, drafts] = await Promise.all([
    prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    prisma.stockMove.findMany({ include: { item: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    activeCoverage(),
    draftCoverage(),
  ]);
  const canEdit = Boolean(user && canWarehouse(user.role));
  const stockRows = buildWarehouseStockRows(items, coverage.rows, view);
  const totals = warehouseTotals(stockRows);
  const orderHint = coverage.orders.length
    ? `По умолчанию учитываются заказы в работе (подтверждён, в производстве, финальная сборка, готов к отгрузке): ${coverage.orders.map((o) => o.number).join(", ")}. Черновики, включая KROSSY-KD, в этот дефицит не входят.`
    : "Сейчас нет заказов в работе. Черновики в общий дефицит склада не входят.";
  return (
    <div>
      <PageTitle title="Склад" subtitle="Приход → резерв при запуске заказа → расход в изделие. Дефицит подсвечивается автоматически." />
      <ShortageTable
        title="Дефицит материалов на складе"
        hint={orderHint}
        rows={coverage.rows}
        needLabel="Потребность заказов в работе"
        emptyText="Нет потребности заказов в работе в материалах."
        exportHref="/api/warehouse/export?view=deficit-in-work"
      />
      {drafts.orders.length ? (
        <ShortageTable
          title="Просчёт дефицита по черновикам"
          hint={`Справочный блок по черновикам ${drafts.orders.map((o) => o.number).join(", ")}. Он не меняет основной дефицит склада.`}
          rows={drafts.rows}
          needLabel="Потребность черновиков"
          emptyText="У черновиков нет рассчитанной потребности в материалах."
          exportHref="/api/warehouse/export?view=deficit-drafts"
        />
      ) : null}

      <div className="card overflow-auto mb-4">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div>
            <h2 className="font-bold">Позиции склада</h2>
            <p className="muted text-sm mt-1">
              Цены указаны за единицу с НДС. В видах «Итого» и «В наличии» сумма = наличие × цена. В виде «Только дефицит» сумма = дефицит × цена.
            </p>
          </div>
          <a className="btn btn-secondary" href={`/api/warehouse/export?view=${view}`}>Выгрузить в Excel</a>
        </div>
        <div className="flex flex-wrap gap-2 mb-3">
          {([
            ["all", "Итого (весь склад)"],
            ["stock", "В наличии"],
            ["deficit", "Только дефицит"],
          ] as const).map(([key, label]) => (
            <Link
              key={key}
              href={key === "all" ? "/warehouse" : `/warehouse?view=${key}`}
              className={`btn ${view === key ? "" : "btn-secondary"}`}
            >
              {label}
            </Link>
          ))}
        </div>
        <p className="muted text-sm mb-2">{warehouseViewTitle(view)} · {stockRows.length} поз.</p>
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
