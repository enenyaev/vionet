import { canEditOrders } from "./auth";
import { prisma } from "./prisma";
import type { Role } from "./types";

export class ClientDeleteError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ClientDeleteError";
    this.status = status;
  }
}

export async function deleteClientRecord(clientId: string, actor: { role: Role } | null) {
  if (!actor || !canEditOrders(actor.role)) {
    throw new ClientDeleteError("Недостаточно прав", 403);
  }
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: { _count: { select: { orders: true } } },
  });
  if (!client) throw new ClientDeleteError("Клиент не найден", 404);
  if (client._count.orders > 0) {
    throw new ClientDeleteError(
      `Нельзя удалить клиента: к нему привязаны заказы (${client._count.orders} шт.). Сначала переназначьте клиента в этих заказах.`,
    );
  }
  await prisma.client.delete({ where: { id: client.id } });
  return client;
}
