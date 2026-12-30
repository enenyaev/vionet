import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { updateAssemblyOpAction, updatePartAction, updateProductAction, updateProductNormsAction, uploadDxfAction } from "@/app/actions";
import { getSession, canEditProducts, canSeeCost } from "@/lib/auth";
import { planProduct } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { money, num, num3 } from "@/lib/format";
import { FilePick } from "@/components/FilePick";

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const user = await getSession();
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      parts: { orderBy: { sortOrder: "asc" } },
      assemblyOps: { orderBy: { seq: "asc" } },
      hardware: true,
    },
  });
  if (!product) notFound();
  const planned = await planProduct(product.id, 1, 86500);
  const editable = Boolean(user && canEditProducts(user.role));
  const weldRate = product.weldMinPerProduct;
  const usesCabinetWeld = weldRate == null;
  const showPaintScenario = product.paintAreaIfAll08psM2 - planned.plan.paintAreaM2 > 0.0001;

  return (
    <div>
      <PageTitle
        title={product.name}
        subtitle={`Артикул ${product.code} · ${product.dimensions} · ${product.material} · ${product.ral}`}
      />
      {saved ? <div className="badge badge-ok mb-4">Изделие сохранено</div> : null}
      {error ? <div className="badge badge-bad mb-4">{error}</div> : null}
      {product.notes ? <p className="muted mb-4">{product.notes}</p> : null}
      {editable ? (
        <form action={updateProductAction} className="card grid gap-3 mb-4">
          <input type="hidden" name="productId" value={product.id} />
          <h2 className="font-bold">Редактирование изделия</h2>
          <div className="grid-2">
            <label>Артикул<input name="code" required defaultValue={product.code} /></label>
            <label>Название<input name="name" required defaultValue={product.name} /></label>
          </div>
          <div className="grid-2">
            <label>Габарит<input name="dimensions" defaultValue={product.dimensions} /></label>
            <label>Материал<input name="material" defaultValue={product.material} /></label>
          </div>
          <div className="grid-2">
            <label>RAL<input name="ral" defaultValue={product.ral} /></label>
            <label>Краска, кг/изделие<input name="paintKg" type="number" step="0.01" defaultValue={product.paintKg} /></label>
          </div>
          <label>Примечание<textarea name="notes" rows={3} defaultValue={product.notes ?? ""} /></label>
          <div className="grid-2">
            <label>Сварка, мин/изд. (пусто = норма шкафа)
              <input name="weldMinPerProduct" defaultValue={product.weldMinPerProduct ?? ""} />
            </label>
            <label>Запрессовка, мин/изд.
              <input name="pressMinPerProduct" defaultValue={product.pressMinPerProduct} />
            </label>
          </div>
          <div className="grid-2">
            <label>Пометка сварки
              <select name="weldNormEstimated" defaultValue={product.weldNormEstimated ? "1" : "0"}>
                <option value="1">оценка, можно уточнить</option>
                <option value="0">подтверждённая норма</option>
              </select>
            </label>
            <label>Пометка сборки
              <select name="assemblyNormEstimated" defaultValue={product.assemblyNormEstimated ? "1" : "0"}>
                <option value="1">оценка, можно уточнить</option>
                <option value="0">подтверждённая норма</option>
              </select>
            </label>
          </div>
          <label>Площадь покраски, если красить все детали из 08пс, м²
            <input name="paintAreaIfAll08psM2" type="number" step="0.001" defaultValue={product.paintAreaIfAll08psM2} />
          </label>
          <p className="muted text-sm">Детали, DXF и позиции заказов остаются привязанными к этому изделию. Меняются только карточка и артикул.</p>
          <button className="btn" type="submit">Сохранить изделие</button>
        </form>
      ) : null}
      <div className="grid-4 mb-4">
        <div className="card"><div className="muted">Деталей</div><b>{planned.plan.partsCount}</b></div>
        <div className="card"><div className="muted">Длина реза</div><b>{num(planned.plan.cutLengthM, 1)} м</b></div>
        <div className="card"><div className="muted">Гибы</div><b>{planned.plan.bends}</b></div>
        <div className="card">
          <div className="muted">Покраска по КД</div>
          <b>{num(planned.plan.paintAreaM2, 2)} м²</b>
          {showPaintScenario ? (
            <div className="muted text-sm mt-1">если красить все детали из 08пс: {num(product.paintAreaIfAll08psM2, 2)} м²</div>
          ) : (
            <div className="muted text-sm mt-1">площадь с двух сторон у окрашиваемых деталей</div>
          )}
        </div>
      </div>

      <div className="grid-2 mb-4">
        <div className="card">
          <h2 className="font-bold mb-2">Производство: сварка и запрессовка</h2>
          <p>Сварка: <b>{usesCabinetWeld ? `${num(planned.settings.weldMinPerProduct, 1)} мин/изд. (норма шкафа)` : `${num(weldRate ?? 0, 1)} мин/изд.`}</b></p>
          <p>Запрессовка: <b>{num(product.pressMinPerProduct, 1)} мин/изд.</b></p>
          {product.weldNormEstimated ? <p className="mt-2"><span className="badge badge-warn">норма оценочная</span></p> : null}
          {editable ? (
            <form action={updateProductNormsAction} className="grid gap-2 mt-3">
              <input type="hidden" name="productId" value={product.id} />
              <label>Сварка, мин/изд. (пусто = норма шкафа)
                <input name="weldMinPerProduct" defaultValue={weldRate ?? ""} />
              </label>
              <label>Запрессовка, мин/изд.
                <input name="pressMinPerProduct" defaultValue={product.pressMinPerProduct} />
              </label>
              <label>Пометка сварки
                <select name="weldNormEstimated" defaultValue={product.weldNormEstimated ? "1" : "0"}>
                  <option value="1">оценка, можно уточнить</option>
                  <option value="0">подтверждённая норма</option>
                </select>
              </label>
              <label>Пометка сборки
                <select name="assemblyNormEstimated" defaultValue={product.assemblyNormEstimated ? "1" : "0"}>
                  <option value="1">оценка, можно уточнить</option>
                  <option value="0">подтверждённая норма</option>
                </select>
              </label>
              <button className="btn btn-secondary" type="submit">Сохранить нормы изделия</button>
            </form>
          ) : null}
        </div>
        <div className="card">
          <h2 className="font-bold mb-2">Финальная сборка, отдельно</h2>
          <p>Человеко-минуты на изделие: <b>{num(planned.plan.assemblyOpsMin, 1)}</b></p>
          <p className="muted text-sm mt-2">Сборка не входит в итог производства.</p>
          {product.assemblyNormEstimated ? <p className="mt-2"><span className="badge badge-warn">норма оценочная</span></p> : null}
        </div>
      </div>

      {editable ? (
        <form action={uploadDxfAction} className="card mb-4 grid gap-3">
          <h2 className="font-bold">Загрузка DXF</h2>
          <p className="muted text-sm">Один файл или пачка. Парсер снимает габарит развёртки, площадь заготовки, длину реза, контуры/врезки и площадь окраски с двух сторон.</p>
          <input type="hidden" name="productId" value={product.id} />
          <FilePick name="files" accept=".dxf,.DXF" multiple />
          <button className="btn" type="submit">Разобрать и добавить в спецификацию</button>
        </form>
      ) : null}

      <div className="card overflow-auto mb-4">
        <h2 className="font-bold mb-2">Детали из КД и DXF</h2>
        <table>
          <thead>
            <tr>
              <th>№</th><th>Наименование</th><th>t, мм</th><th>Кол-во</th><th>Развёртка</th>
              <th>Заготовка, м²</th><th>Рез, м</th><th>Врезки</th><th>Гибы</th><th>Покраска</th><th>Маршрут</th>
            </tr>
          </thead>
          <tbody>
            {product.parts.map((p) => (
              <tr key={p.id}>
                <td>{p.code}</td>
                <td>
                  <div>{p.name}</div>
                  <div className="muted text-xs">{p.dxfFile}</div>
                  {p.bendsSource ? <div className="muted text-xs">{p.bendsSource}</div> : null}
                </td>
                <td>{p.thicknessMm}</td>
                <td>{p.qtyPerProduct}</td>
                <td className="nowrap">{num(p.widthMm, 1)} × {num(p.heightMm, 1)}</td>
                <td>{num3(p.blankAreaM2)}</td>
                <td>{num3(p.cutLengthM)}</td>
                <td>{p.pierces}</td>
                <td>{p.bends}</td>
                <td>
                  {p.painted || p.paintAreaM2 > 0 ? (
                    <>
                      <span className="badge badge-ok">красить</span>
                      <div className="muted text-xs mt-1">{p.coating || product.ral} · {num3(p.paintAreaM2)} м²</div>
                    </>
                  ) : (
                    <>
                      <span className="badge">без покраски в КД</span>
                      <div className="muted text-xs mt-1">{p.coating || "покрытие не указано"}</div>
                    </>
                  )}
                </td>
                <td>
                  {editable ? (
                    <form action={updatePartAction} className="grid gap-1 min-w-[160px]">
                      <input type="hidden" name="partId" value={p.id} />
                      <input type="hidden" name="productId" value={product.id} />
                      <input type="hidden" name="qtyPerProduct" value={p.qtyPerProduct} />
                      <input type="hidden" name="bends" value={p.bends} />
                      <input type="hidden" name="thicknessMm" value={p.thicknessMm} />
                      <input type="hidden" name="inCalc" value={p.inCalc ? "1" : "0"} />
                      <input type="hidden" name="painted" value={p.painted ? "1" : "0"} />
                      <select name="route" defaultValue={p.route}>
                        <option value="AUTO">Авто по толщине</option>
                        <option value="LASER1">Лазер №1</option>
                        <option value="LASER2">Лазер №2</option>
                        <option value="KPP">КПП</option>
                      </select>
                      <label className="text-xs">Окраска, м²
                        <input name="paintAreaM2" defaultValue={p.paintAreaM2} />
                      </label>
                      <button className="btn btn-ghost" type="submit">Сохранить</button>
                    </form>
                  ) : p.route}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid-2">
        <div className="card overflow-auto">
          <h2 className="font-bold mb-2">Финальная сборка после покраски</h2>
          <table>
            <thead><tr><th>№</th><th>Операция</th><th>Кол-во</th><th>Норма, мин</th><th>Чел.-мин</th></tr></thead>
            <tbody>
              {product.assemblyOps.map((op) => (
                <tr key={op.id}>
                  <td>{op.seq}</td>
                  <td>{op.name}<div className="muted text-xs">{op.basis}</div></td>
                  <td>
                    {editable ? (
                      <form action={updateAssemblyOpAction} className="grid gap-1 min-w-[120px]">
                        <input type="hidden" name="opId" value={op.id} />
                        <input type="hidden" name="productId" value={product.id} />
                        <input name="qty" defaultValue={op.qty} />
                        <input name="normMin" defaultValue={op.normMin} />
                        <span className="muted text-xs">{op.unit}</span>
                        <button className="btn btn-ghost" type="submit">Сохранить</button>
                      </form>
                    ) : (
                      <>{op.qty} {op.unit}</>
                    )}
                  </td>
                  <td>{op.normMin}</td>
                  <td>{num(op.qty * op.normMin, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2">Итого: <b>{num(planned.plan.assemblyOpsMin, 1)}</b> чел.-мин на изделие</p>
        </div>
        <div className="card overflow-auto">
          <h2 className="font-bold mb-2">Метизы и фурнитура</h2>
          <table>
            <thead><tr><th>Позиция</th><th>КД</th><th>Факт</th>{user && canSeeCost(user.role) ? <th>Цена</th> : null}</tr></thead>
            <tbody>
              {product.hardware.map((h) => (
                <tr key={h.id}>
                  <td>{h.name}<div className="muted text-xs">{h.comment}</div></td>
                  <td>{h.qtyKd ?? "—"} {h.unit}</td>
                  <td>{h.qtyFact ?? "—"}</td>
                  {user && canSeeCost(user.role) ? <td>{money(h.price)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
