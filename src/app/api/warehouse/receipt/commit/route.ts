import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { parseKind, type ParsedReceiptRow, type StockKindCode } from "@/lib/stock-import";
import { commitReceiptRows, ReceiptImportError } from "@/lib/stock-receipt";

function asRow(value: unknown): ParsedReceiptRow {
  const row = value as Record<string, unknown>;
  const kind = (["METAL", "PAINT", "HARDWARE"] as StockKindCode[]).includes(row.kind as StockKindCode)
    ? (row.kind as StockKindCode)
    : parseKind(row.kind);
  return {
    rowNumber: Number(row.rowNumber ?? 0),
    sku: String(row.sku ?? "").trim(),
    name: String(row.name ?? "").trim(),
    qty: Number(row.qty),
    unit: String(row.unit ?? "шт").trim() || "шт",
    price: row.price == null || row.price === "" ? null : Number(row.price),
    kind,
  };
}

export async function POST(req: Request) {
  const user = await getSession();
  try {
    const body = (await req.json()) as { rows?: unknown[] };
    const rows = Array.isArray(body.rows) ? body.rows.map(asRow) : [];
    const result = await commitReceiptRows(rows, user);
    revalidatePath("/warehouse");
    revalidatePath("/");
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ReceiptImportError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Не удалось провести приход" }, { status: 500 });
  }
}
