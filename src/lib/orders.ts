import type { OrderStatus, Prisma } from "@prisma/client";
import { canEditOrders } from "./auth";
import { prisma } from "./prisma";
import type { Role } from "./types";

export class OrderUpdateError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "OrderUpdateError";
    this.status = status;
  }
}

export type OrderItemPatch = {
  id: string;
  qty: number;
  salePrice: number;
};

export type OrderUpdateInput = {
  number: string;
  clientId: string;
  invoice1c: string | null;
  dueDate: Date | null;
  comment: string | null;
  status?: OrderStatus;
  items?: OrderItemPatch[];
};

const MANUAL_STATUSES: OrderStatus[] = ["DRAFT", "CONFIRMED", "CANCELLED"];

const ORDER_STATUSES: OrderStatus[] = [
  "DRAFT",
  "CONFIRMED",
  "IN_PRODUCTION",
  "ASSEMBLY",
  "READY",
  "SHIPPED",
  "CANCELLED",
];

export function isOrderStatus(value: string): value is OrderStatus {
  return ORDER_STATUSES.includes(value as OrderStatus);
}

export function parseDueDate(value: string | null | undefined): Date | null {
  if (value == null || value.trim() === "") return null;
  const raw = value.trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00.000Z`) : new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new OrderUpdateError("Некорректная дата срока отгрузки");
  }
  return date;
}

export async function updateOrderRecord(
  orderId: string,
  input: OrderUpdateInput,
  actor: { role: Role } | null,
) {
  if (!actor || !canEditOrders(actor.role)) {
    throw new OrderUpdateError("Недостаточно прав", 403);
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) throw new OrderUpdateError("Заказ не найден", 404);

  const number = input.number.trim();
  if (!number) throw new OrderUpdateError("Укажите номер заказа");

  const clientId = input.clientId.trim();
  if (!clientId) throw new OrderUpdateError("Выберите клиента из справочника");
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) throw new OrderUpdateError("Клиент не найден в справочнике");

  const clash = await prisma.order.findFirst({
    where: { number, NOT: { id: orderId } },
    select: { id: true },
  });
  if (clash) throw new OrderUpdateError("Заказ с таким номером уже есть");

  let status = order.status;
  if (input.status && input.status !== order.status) {
    if (order.launchedAt) {
      throw new OrderUpdateError("Статус запущенного заказа меняется ходом производства");
    }
    if (!MANUAL_STATUSES.includes(input.status)) {
      throw new OrderUpdateError("Этот статус нельзя выставить вручную");
    }
    status = input.status;
  }

  const itemPatches = input.items ?? [];
  if (itemPatches.length) {
    if (order.status !== "DRAFT" || order.launchedAt) {
      throw new OrderUpdateError("Количество и цену позиций можно менять только в черновике");
    }
    for (const patch of itemPatches) {
      const existing = order.items.find((item) => item.id === patch.id);
      if (!existing) throw new OrderUpdateError("Позиция заказа не найдена");
      if (!Number.isInteger(patch.qty) || patch.qty < 1) {
        throw new OrderUpdateError("Количество должно быть целым числом от 1");
      }
      if (!Number.isFinite(patch.salePrice) || patch.salePrice < 0) {
        throw new OrderUpdateError("Цена продажи не может быть отрицательной");
      }
    }
  }

  const data: Prisma.OrderUpdateInput = {
    number,
    client: { connect: { id: client.id } },
    invoice1c: input.invoice1c?.trim() ? input.invoice1c.trim() : null,
    dueDate: input.dueDate,
    comment: input.comment?.trim() ? input.comment.trim() : null,
    status,
  };

  await prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id: orderId }, data });
    for (const patch of itemPatches) {
      await tx.orderItem.update({
        where: { id: patch.id },
        data: { qty: patch.qty, salePrice: patch.salePrice },
      });
    }
  });

  return prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { client: true, items: { include: { product: true } } },
  });
}

export async function requireExistingClient(clientId: string) {
  const id = clientId.trim();
  if (!id) throw new OrderUpdateError("Выберите клиента из справочника");
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client) throw new OrderUpdateError("Клиент не найден в справочнике");
  return client;
}
