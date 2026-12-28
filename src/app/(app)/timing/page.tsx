import { prisma } from "@/lib/prisma";
import { addTimeLogAction, applyFactNormAction } from "@/app/actions";
import { getSession, canEditNorms } from "@/lib/auth";
import { PageTitle } from "@/components/ui";
import { STAGE_LABEL, num, dtRu } from "@/lib/format";
import { recommendNorm } from "@/lib/calc";

export default async function TimingPage() {
  const user = await getSession();
  const [logs, orders, settings] = await Promise.all([
    prisma.timeLog.findMany({ include: { user: true, order: true }, orderBy: { createdAt: "desc" } }),
    prisma.order.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.settings.findUniqueOrThrow({ where: { id: "main" } }),
  ]);
  return (
    <div>
      <PageTitle
        title="Хронометраж (план / факт)"
        subtitle="Точные расчёты загружаются по мере появления данных. Факт можно принять как новую норму."
      />
      <form action={addTimeLogAction} className="card grid-3 mb-4">
        <label>Заказ
          <select name="orderId">
            <option value="">без заказа</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}
          </select>
        </label>
        <label>Участок
          <select name="stage" defaultValue="LASER1">
            {Object.entries(STAGE_LABEL).filter(([k]) => k !== "DONE").map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>Станок / пост<input name="machine" /></label>
        <label>Деталь<input name="partCode" /></label>
        <label>Операция<input name="operation" /></label>
        <label>Кол-во<input name="qty" /></label>
        <label>Толщина, мм<input name="thicknessMm" /></label>
        <label>Длина реза, м<input name="cutLengthM" /></label>
        <label>Гибы<input name="bends" /></label>
        <label>Площадь окраски, м²<input name="paintAreaM2" /></label>
        <label>План, мин<input name="planMin" /></label>
        <label>Факт, мин<input name="factMin" required /></label>
        <label className="md:col-span-3">Комментарий<input name="comment" /></label>
        <button className="btn" type="submit">Записать замер</button>
      </form>

      <div className="card overflow-auto">
        <table>
          <thead>
            <tr>
              <th>Когда</th><th>Участок</th><th>План</th><th>Факт</th><th>Отклонение</th><th>Рекомендация</th><th></th>
            </tr>
          </thead>
          <tbody>
            {logs.map((l) => {
              const rec = recommendNorm(l.planMin ?? 0, l.factMin);
              return (
                <tr key={l.id}>
                  <td>{dtRu(l.createdAt)}<div className="muted text-xs">{l.user.name} {l.order?.number || ""}</div></td>
                  <td>{STAGE_LABEL[l.stage]}<div className="muted text-xs">{l.partCode} {l.operation}</div></td>
                  <td>{l.planMin != null ? num(l.planMin, 1) : "—"}</td>
                  <td>{num(l.factMin, 1)}</td>
                  <td>{l.planMin ? `${num(rec.deltaPct, 0)}%` : "—"}</td>
                  <td>
                    {rec.action === "keep" ? "норма близка к факту" : rec.action === "increase" ? "увеличить норму" : "снизить норму"}
                    {l.appliedAsNorm ? <div className="badge badge-ok mt-1">принято</div> : null}
                  </td>
                  <td>
                    {user && canEditNorms(user.role) && !l.appliedAsNorm ? (
                      <form action={applyFactNormAction}>
                        <input type="hidden" name="logId" value={l.id} />
                        <button className="btn btn-secondary" type="submit">Применить факт как норму</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted text-sm mt-3">
          Текущие ориентиры: гиб {settings.bendSec} с, покраска {settings.paintMinPerM2} мин/м², сварка {settings.weldMinPerProduct} мин/шкаф.
        </p>
      </div>
    </div>
  );
}
