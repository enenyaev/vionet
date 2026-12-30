import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  isOrderStatus,
  OrderUpdateError,
  parseDueDate,
  updateOrderRecord,
  type OrderItemPatch,
} from "@/lib/orders";
import { prisma } from "@/lib/prisma";
import type { OrderStatus } from "@prisma/client";

function jsonError(error: unknown) {
  if (error instanceof OrderUpdateError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json({ error: "Не удалось обновить заказ" }, { status: 500 });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    include: { client: true, items: { include: { product: true } } },
  });
  if (!order) return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  return NextResponse.json({ order });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  const { id } = await params;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const current = await prisma.order.findUnique({ where: { id } });
    if (!current) throw new OrderUpdateError("Заказ не найден", 404);

    const statusRaw = typeof body.status === "string" ? body.status : undefined;
    if (statusRaw && !isOrderStatus(statusRaw)) {
      throw new OrderUpdateError("Неизвестный статус заказа");
    }

    let items: OrderItemPatch[] | undefined;
    if (Array.isArray(body.items)) {
      items = body.items.map((row) => {
        const item = row as Record<string, unknown>;
        return {
          id: String(item.id ?? ""),
          qty: Number(item.qty),
          salePrice: Number(item.salePrice ?? 0),
        };
      });
    }

    const order = await updateOrderRecord(
      id,
      {
        number: typeof body.number === "string" ? body.number : current.number,
        clientId: typeof body.clientId === "string" ? body.clientId : current.clientId,
        invoice1c:
          body.invoice1c === undefined
            ? current.invoice1c
            : body.invoice1c == null
              ? null
              : String(body.invoice1c),
        dueDate:
          body.dueDate === undefined
            ? current.dueDate
            : parseDueDate(body.dueDate == null ? null : String(body.dueDate)),
        comment:
          body.comment === undefined
            ? current.comment
            : body.comment == null
              ? null
              : String(body.comment),
        status: statusRaw as OrderStatus | undefined,
        items,
      },
      user,
    );
    return NextResponse.json({ order });
  } catch (error) {
    return jsonError(error);
  }
}
