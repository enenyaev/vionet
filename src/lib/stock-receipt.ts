import type { StockKind } from "@prisma/client";
import { canWarehouse } from "./auth";
import { prisma } from "./prisma";
import type { ParsedReceiptRow, StockKindCode } from "./stock-import";
import type { Role } from "./types";

export class ReceiptImportError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ReceiptImportError";
    this.status = status;
  }
}

export type ReceiptPreviewRow = ParsedReceiptRow & {
  match: "existing" | "new";
  existingName: string | null;
  existingSku: string | null;
};

function sameName(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export async function previewReceiptRows(rows: ParsedReceiptRow[]): Promise<ReceiptPreviewRow[]> {
  const stock = await prisma.stockItem.findMany();
  return rows.map((row) => {
    const bySku = stock.find((item) => item.sku === row.sku);
    const byName = stock.find((item) => sameName(item.name, row.name));
    const existing = bySku ?? byName ?? null;
    return {
      ...row,
      sku: existing?.sku ?? row.sku,
      match: existing ? "existing" : "new",
      existingName: existing?.name ?? null,
      existingSku: existing?.sku ?? null,
    };
  });
}

export async function commitReceiptRows(
  rows: ParsedReceiptRow[],
  actor: { role: Role } | null,
  comment = "Массовый приход из файла",
) {
  if (!actor || !canWarehouse(actor.role)) {
    throw new ReceiptImportError("Недостаточно прав", 403);
  }
  if (!rows.length) throw new ReceiptImportError("Нет строк для проведения");

  let updated = 0;
  let created = 0;

  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      if (!row.name.trim()) throw new ReceiptImportError("В строке нет наименования");
      if (!Number.isFinite(row.qty) || row.qty <= 0) {
        throw new ReceiptImportError(`Некорректное количество у «${row.name}»`);
      }
      const stock = await tx.stockItem.findMany();
      const existing =
        stock.find((item) => item.sku === row.sku) ??
        stock.find((item) => sameName(item.name, row.name)) ??
        null;
      if (existing) {
        await tx.stockItem.update({
          where: { id: existing.id },
          data: {
            qty: existing.qty + row.qty,
            price: row.price && row.price > 0 ? row.price : existing.price,
          },
        });
        await tx.stockMove.create({
          data: {
            itemId: existing.id,
            type: "RECEIPT",
            qty: row.qty,
            comment,
          },
        });
        updated += 1;
      } else {
        let sku = row.sku.trim();
        if (!sku) throw new ReceiptImportError(`Не удалось назначить артикул для «${row.name}»`);
        if (stock.some((item) => item.sku === sku)) {
          sku = `${sku}-${created + updated + 1}`;
        }
        const item = await tx.stockItem.create({
          data: {
            sku,
            kind: row.kind as StockKind,
            name: row.name.trim(),
            unit: row.unit.trim() || "шт",
            qty: row.qty,
            price: row.price && row.price > 0 ? row.price : 0,
          },
        });
        await tx.stockMove.create({
          data: {
            itemId: item.id,
            type: "RECEIPT",
            qty: row.qty,
            comment,
          },
        });
        created += 1;
      }
    }
  });

  return {
    posted: updated + created,
    updated,
    created,
    message: `Проведено ${updated + created} позиций: обновлено ${updated}, создано ${created}`,
  };
}

export type { StockKindCode };
