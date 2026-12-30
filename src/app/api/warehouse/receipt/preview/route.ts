import { NextResponse } from "next/server";
import { getSession, canWarehouse } from "@/lib/auth";
import { parseReceiptFile } from "@/lib/stock-import";
import { previewReceiptRows } from "@/lib/stock-receipt";

export async function POST(req: Request) {
  const user = await getSession();
  if (!user || !canWarehouse(user.role)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.name) {
      return NextResponse.json({ error: "Выберите файл .xlsx, .xls или .csv" }, { status: 400 });
    }
    const lower = file.name.toLowerCase();
    if (![".xlsx", ".xls", ".csv"].some((ext) => lower.endsWith(ext))) {
      return NextResponse.json({ error: "Поддерживаются только файлы .xlsx, .xls и .csv" }, { status: 400 });
    }
    const parsed = parseReceiptFile(Buffer.from(await file.arrayBuffer()), file.name);
    const rows = await previewReceiptRows(parsed.rows);
    return NextResponse.json({
      filename: file.name,
      headerRow: parsed.headerRow,
      skipped: parsed.skipped,
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось разобрать файл";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
