import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { activeCoverage } from "@/lib/planning";
import { prisma } from "@/lib/prisma";
import {
  buildWarehouseExportXlsx,
  buildWarehouseStockRows,
  parseWarehouseView,
} from "@/lib/warehouse-view";

const WAREHOUSE_ROLES = new Set(["DIRECTOR", "WAREHOUSE", "MANAGER"]);

export async function GET(req: Request) {
  const user = await getSession();
  if (!user || !WAREHOUSE_ROLES.has(user.role)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  const view = parseWarehouseView(new URL(req.url).searchParams.get("view"));
  const [items, coverage] = await Promise.all([
    prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    activeCoverage(),
  ]);
  const rows = buildWarehouseStockRows(items, coverage.rows, view);
  const buffer = buildWarehouseExportXlsx(rows, view);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="sklad-${view}.xlsx"`,
    },
  });
}
