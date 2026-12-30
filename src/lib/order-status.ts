import type { OrderStatus } from "@prisma/client";

export const DRAFT_STATUSES = ["DRAFT"] as const satisfies readonly OrderStatus[];

export const IN_WORK_STATUSES = [
  "CONFIRMED",
  "IN_PRODUCTION",
  "ASSEMBLY",
  "READY",
] as const satisfies readonly OrderStatus[];

export const CLOSED_STATUSES = ["SHIPPED", "CANCELLED"] as const satisfies readonly OrderStatus[];

export const OPEN_ORDER_STATUSES = [
  ...DRAFT_STATUSES,
  ...IN_WORK_STATUSES,
] as const satisfies readonly OrderStatus[];

export function isDraftStatus(status: string): boolean {
  return (DRAFT_STATUSES as readonly string[]).includes(status);
}

export function isInWorkStatus(status: string): boolean {
  return (IN_WORK_STATUSES as readonly string[]).includes(status);
}

export function isClosedStatus(status: string): boolean {
  return (CLOSED_STATUSES as readonly string[]).includes(status);
}
