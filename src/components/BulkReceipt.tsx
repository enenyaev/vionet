"use client";

import { useMemo, useState } from "react";
import { FilePick } from "@/components/FilePick";

type PreviewRow = {
  rowNumber: number;
  sku: string;
  name: string;
  qty: number;
  unit: string;
  price: number | null;
  kind: "METAL" | "PAINT" | "HARDWARE";
  match: "existing" | "new";
  existingName: string | null;
};

function kindLabel(kind: PreviewRow["kind"]) {
  if (kind === "METAL") return "металл";
  if (kind === "PAINT") return "краска";
  return "метизы";
}

export function BulkReceipt() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [skipped, setSkipped] = useState(0);

  const chosen = useMemo(
    () => rows.filter((_, idx) => selected[idx] !== false),
    [rows, selected],
  );

  async function onPreview(form: HTMLFormElement) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = new FormData(form);
      const res = await fetch("/api/warehouse/receipt/preview", { method: "POST", body: data });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Не удалось разобрать файл");
      const nextRows = (json.rows ?? []) as PreviewRow[];
      setRows(nextRows);
      setSelected(Object.fromEntries(nextRows.map((_, idx) => [idx, true])));
      setSkipped((json.skipped ?? []).length);
      if (!nextRows.length) setError("В файле не найдено строк для прихода");
    } catch (e) {
      setRows([]);
      setError(e instanceof Error ? e.message : "Не удалось разобрать файл");
    } finally {
      setBusy(false);
    }
  }

  async function onCommit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/warehouse/receipt/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: chosen }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Не удалось провести приход");
      setResult(json.message);
      setRows([]);
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось провести приход");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card grid gap-3 mb-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-bold">Массовый приход из файла</h2>
          <p className="muted text-sm mt-1">
            Загрузите .xlsx, .xls или .csv. Система найдёт заголовки даже если таблица начинается не с первой строки.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn btn-secondary" href="/api/warehouse/receipt/template?format=xlsx">Скачать шаблон .xlsx</a>
          <a className="btn btn-ghost" href="/api/warehouse/receipt/template?format=csv">Шаблон .csv</a>
        </div>
      </div>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void onPreview(event.currentTarget);
        }}
      >
        <FilePick name="file" accept=".xlsx,.xls,.csv" />
        <button className="btn btn-secondary" type="submit" disabled={busy}>
          {busy ? "Читаем файл…" : "Показать предпросмотр"}
        </button>
      </form>
      {error ? <div className="badge badge-bad">{error}</div> : null}
      {result ? <div className="badge badge-ok">{result}</div> : null}
      {rows.length ? (
        <div className="overflow-auto">
          <p className="muted text-sm mb-2">
            Распознано {rows.length} поз. {skipped ? `Пропущено служебных строк: ${skipped}.` : ""} Снимите галочку, если строку не нужно проводить.
          </p>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>Артикул</th>
                <th>Наименование</th>
                <th>Кол-во</th>
                <th>Цена</th>
                <th>Тип</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={`${row.sku}-${idx}`}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selected[idx] !== false}
                      onChange={(e) => setSelected((prev) => ({ ...prev, [idx]: e.target.checked }))}
                    />
                  </td>
                  <td>{row.sku}</td>
                  <td>{row.name}</td>
                  <td>
                    {row.qty} {row.unit}
                  </td>
                  <td>{row.price ?? "—"}</td>
                  <td>{kindLabel(row.kind)}</td>
                  <td>
                    {row.match === "existing" ? (
                      <span className="badge badge-info">Прибавить к существующей</span>
                    ) : (
                      <span className="badge badge-ok">Новая позиция</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn mt-3" type="button" disabled={busy || !chosen.length} onClick={() => void onCommit()}>
            Провести приход ({chosen.length} поз.)
          </button>
        </div>
      ) : null}
    </div>
  );
}
