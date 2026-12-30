export function money(n: number) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(n || 0);
}

export function num(n: number, digits = 1) {
  return new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(n || 0);
}

export function num2(n: number) {
  return num(n, 2);
}

export function num3(n: number) {
  return num(n, 3);
}

export function dateRu(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("ru-RU").format(new Date(d));
}

export function dtRu(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(d));
}

export const ROLE_LABEL: Record<string, string> = {
  DIRECTOR: "Руководитель",
  MANAGER: "Менеджер",
  ENGINEER: "Конструктор / технолог",
  WAREHOUSE: "Склад / снабжение",
  MASTER: "Мастер / цех",
};

export const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Черновик",
  CONFIRMED: "Подтверждён",
  IN_PRODUCTION: "В производстве",
  ASSEMBLY: "Финальная сборка",
  READY: "Готов к отгрузке",
  SHIPPED: "Отгружен",
  CANCELLED: "Отменён",
};

export const STAGE_LABEL: Record<string, string> = {
  LASER1: "Лазер №1 — 2 кВт",
  LASER2: "Лазер №2 — 3 кВт",
  KPP: "КПП",
  BEND: "Гибка",
  WELD: "Сварка, запрессовка и зачистка",
  PAINT_HANG: "Покраска: навеска",
  PAINT_SPRAY: "Покраска: напыление",
  ASSEMBLY: "Финальная сборка",
  DONE: "Готово",
};

export const TASK_LABEL: Record<string, string> = {
  QUEUED: "В очереди",
  IN_PROGRESS: "В работе",
  DONE: "Завершено",
};
