import { prisma } from "@/lib/prisma";
import { receiptAction, scrapAction } from "@/app/actions";
import { getSession, canWarehouse } from "@/lib/auth";
import { activeCoverage, draftCoverage } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { ShortageTable } from "@/components/ShortageTable";
import { BulkReceipt } from "@/components/BulkReceipt";
import { money, num } from "@/lib/format";

export default async function WarehousePage() {
  const user = await getSession();
  const [items, moves, coverage, drafts] = await Promise.all([
    prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    prisma.stockMove.findMany({ include: { item: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    activeCoverage(),
    draftCoverage(),
  ]);
  const canEdit = Boolean(user && canWarehouse(user.role));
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
      />
      {drafts.orders.length ? (
        <ShortageTable
          title="Просчёт дефицита по черновикам"
          hint={`Справочный блок по черновикам ${drafts.orders.map((o) => o.number).join(", ")}. Он не меняет основной дефицит склада.`}
          rows={drafts.rows}
          needLabel="Потребность черновиков"
          emptyText="У черновиков нет рассчитанной потребности в материалах."
        />
      ) : null}

      <div className="card overflow-auto mb-4">
        <table>
          <thead>
            <tr><th>Позиция</th><th>Тип</th><th>Остаток</th><th>Резерв</th><th>Доступно</th><th>Цена</th></tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const avail = i.qty - i.reserved;
              const low = avail < i.minQty;
              return (
                <tr key={i.id}>
                  <td>{i.name}<div className="muted text-xs">{i.sku} {i.thicknessMm ? `· ${i.thicknessMm} мм` : ""} {i.format || ""} {i.ral || ""}</div></td>
                  <td>{i.kind === "METAL" ? "металл" : i.kind === "PAINT" ? "краска" : "метизы"}</td>
                  <td>{num(i.qty, 2)} {i.unit}</td>
                  <td>{num(i.reserved, 2)}</td>
                  <td className={low ? "text-[var(--bad)] font-bold" : ""}>{num(avail, 2)}</td>
                  <td>{money(i.price)}</td>
                </tr>
              );
            })}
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
              <label>Цена<input name="price" type="number" step="0.01" /></label>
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
