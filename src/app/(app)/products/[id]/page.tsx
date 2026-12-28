import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { updatePartAction, uploadDxfAction } from "@/app/actions";
import { getSession, canEditProducts, canSeeCost } from "@/lib/auth";
import { planProduct } from "@/lib/planning";
import { PageTitle } from "@/components/ui";
import { money, num, num3 } from "@/lib/format";
import { FilePick } from "@/components/FilePick";

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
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

  return (
    <div>
      <PageTitle
        title={product.name}
        subtitle={`${product.code} · ${product.dimensions} · ${product.material} · ${product.ral}`}
      />
      <div className="grid-4 mb-4">
        <div className="card"><div className="muted">Деталей</div><b>{planned.plan.partsCount}</b></div>
        <div className="card"><div className="muted">Длина реза</div><b>{num(planned.plan.cutLengthM, 1)} м</b></div>
        <div className="card"><div className="muted">Гибы</div><b>{planned.plan.bends}</b></div>
        <div className="card"><div className="muted">Окраска, 2 стороны</div><b>{num(planned.plan.paintAreaM2, 2)} м²</b></div>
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
              <th>Заготовка, м²</th><th>Рез, м</th><th>Врезки</th><th>Гибы</th><th>Маршрут</th>
            </tr>
          </thead>
          <tbody>
            {product.parts.map((p) => (
              <tr key={p.id}>
                <td>{p.code}</td>
                <td>
                  <div>{p.name}</div>
                  <div className="muted text-xs">{p.dxfFile}</div>
                </td>
                <td>{p.thicknessMm}</td>
                <td>{p.qtyPerProduct}</td>
                <td className="nowrap">{num(p.widthMm, 1)} × {num(p.heightMm, 1)}</td>
                <td>{num3(p.blankAreaM2)}</td>
                <td>{num3(p.cutLengthM)}</td>
                <td>{p.pierces}</td>
                <td>{p.bends}</td>
                <td>
                  {editable ? (
                    <form action={updatePartAction} className="grid gap-1 min-w-[160px]">
                      <input type="hidden" name="partId" value={p.id} />
                      <input type="hidden" name="productId" value={product.id} />
                      <input type="hidden" name="qtyPerProduct" value={p.qtyPerProduct} />
                      <input type="hidden" name="bends" value={p.bends} />
                      <input type="hidden" name="thicknessMm" value={p.thicknessMm} />
                      <input type="hidden" name="inCalc" value={p.inCalc ? "1" : "0"} />
                      <select name="route" defaultValue={p.route}>
                        <option value="AUTO">Авто по толщине</option>
                        <option value="LASER1">Лазер №1</option>
                        <option value="LASER2">Лазер №2</option>
                        <option value="KPP">КПП</option>
                      </select>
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
                  <td>{op.qty} {op.unit}</td>
                  <td>{op.normMin}</td>
                  <td>{num(op.qty * op.normMin, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2">Итого: <b>{num(planned.plan.assemblyOpsMin, 1)}</b> чел.-мин на шкаф</p>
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
