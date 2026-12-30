import { num } from "@/lib/format";
import type { MaterialCoverageRow } from "@/lib/planning";

function kindLabel(kind: string | null) {
  if (kind === "METAL") return "металл";
  if (kind === "PAINT") return "краска";
  if (kind === "HARDWARE") return "метизы";
  return null;
}

function materialMeta(row: MaterialCoverageRow) {
  return [
    row.sku,
    kindLabel(row.kind),
    row.grade,
    row.thicknessMm != null ? `${String(row.thicknessMm).replace(".", ",")} мм` : null,
    row.format,
    row.ral,
    row.unit,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ShortageTable({
  title,
  hint,
  rows,
  needLabel,
  emptyText,
  exportHref,
}: {
  title: string;
  hint?: string;
  rows: MaterialCoverageRow[];
  needLabel: string;
  emptyText: string;
  exportHref?: string;
}) {
  const shortageCount = rows.filter((row) => !row.ok).length;
  return (
    <div className="card overflow-auto mb-4">
      <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
        <div>
          <h2 className="font-bold">{title}</h2>
          {hint ? <p className="muted text-sm mt-1">{hint}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rows.length ? (
            shortageCount ? (
              <span className="badge badge-bad">нехватка по {shortageCount} поз.</span>
            ) : (
              <span className="badge badge-ok">Ок / в наличии</span>
            )
          ) : null}
          {exportHref ? (
            <a className="btn btn-secondary" href={exportHref}>
              Выгрузить в Excel
            </a>
          ) : null}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{emptyText}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Материал / позиция</th>
              <th>Текущее наличие</th>
              <th>{needLabel}</th>
              <th>Дефицит</th>
              <th>Статус</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.sku} className={row.ok ? undefined : "shortage-row"}>
                <td>
                  {row.name}
                  <div className="muted text-xs">{materialMeta(row)}</div>
                </td>
                <td>
                  {num(row.available, 2)} {row.unit}
                  {Math.abs(row.stockQty - row.available) > 1e-9 ? (
                    <div className="muted text-xs">на складе {num(row.stockQty, 2)}</div>
                  ) : null}
                </td>
                <td>
                  {num(row.qty, 2)} {row.unit}
                </td>
                <td className={row.ok ? undefined : "text-[var(--bad)] font-bold"}>
                  {row.ok ? "—" : `${num(row.deficit, 2)} ${row.unit}`}
                </td>
                <td>
                  {row.ok ? (
                    <span className="badge badge-ok">Ок / в наличии</span>
                  ) : (
                    <span className="badge badge-bad">нехватка</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
