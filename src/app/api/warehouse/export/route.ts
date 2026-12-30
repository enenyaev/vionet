import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { activeCoverage, draftCoverage } from "@/lib/planning";
import { prisma } from "@/lib/prisma";
import {
  buildCoverageExportRows,
  buildCoverageExportXlsx,
  buildWarehouseExportXlsx,
  buildWarehouseStockRows,
  isCoverageExportView,
  parseWarehouseExportView,
  parseWarehouseView,
  warehouseExportFilename,
} from "@/lib/warehouse-view";

const WAREHOUSE_ROLES = new Set(["DIRECTOR", "WAREHOUSE", "MANAGER"]);

export async function GET(req: Request) {
  const user = await getSession();
  if (!user || !WAREHOUSE_ROLES.has(user.role)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  const view = parseWarehouseExportView(new URL(req.url).searchParams.get("view"));
  const filename = warehouseExportFilename(view);
  let buffer: Buffer;
  if (isCoverageExportView(view)) {
    const [items, coverage] = await Promise.all([
      prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
      view === "deficit-drafts" ? draftCoverage() : activeCoverage(),
    ]);
    const rows = buildCoverageExportRows(coverage.rows, items);
    buffer = buildCoverageExportXlsx(rows, view);
  } else {
    const stockView = parseWarehouseView(view);
    const [items, coverage] = await Promise.all([
      prisma.stockItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
      activeCoverage(),
    ]);
    const rows = buildWarehouseStockRows(items, coverage.rows, stockView);
    buffer = buildWarehouseExportXlsx(rows, stockView);
  }
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
