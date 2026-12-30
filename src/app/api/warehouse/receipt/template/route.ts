import { NextResponse } from "next/server";
import { getSession, canWarehouse } from "@/lib/auth";
import { buildReceiptTemplateCsv, buildReceiptTemplateXlsx } from "@/lib/stock-import";

export async function GET(req: Request) {
  const user = await getSession();
  if (!user || !canWarehouse(user.role)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";
  if (format === "csv") {
    return new NextResponse(buildReceiptTemplateCsv(), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="prihod-sklad-shablon.csv"',
      },
    });
  }
  const buffer = buildReceiptTemplateXlsx();
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="prihod-sklad-shablon.xlsx"',
    },
  });
}
