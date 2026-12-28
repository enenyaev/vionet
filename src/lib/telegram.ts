import { prisma } from "./prisma";
import type { NotifyEvent } from "@prisma/client";

export async function sendTelegram(event: NotifyEvent, title: string, body: string) {
  const settings = await prisma.settings.findUnique({ where: { id: "main" } });
  const enabled =
    event === "TEST" ||
    (event === "NEW_ORDER" && settings?.notifyNewOrder) ||
    (event === "MATERIAL_SHORTAGE" && settings?.notifyShortage) ||
    (event === "STAGE_DELAY" && settings?.notifyDelay) ||
    (event === "READY_TO_SHIP" && settings?.notifyReady);

  if (!enabled) {
    await prisma.notificationLog.create({
      data: { event, title, body, status: "skipped" },
    });
    return { ok: true, mode: "skipped" as const };
  }

  const token = settings?.telegramToken?.trim();
  const chatId = settings?.telegramChatId?.trim();
  const text = `${title}\n\n${body}`;

  if (!token || !chatId) {
    await prisma.notificationLog.create({
      data: { event, title, body, status: "local" },
    });
    return { ok: true, mode: "local" as const };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    const json = (await res.json()) as { ok?: boolean; description?: string };
    if (!res.ok || !json.ok) {
      await prisma.notificationLog.create({
        data: {
          event,
          title,
          body,
          status: "error",
          error: json.description || `HTTP ${res.status}`,
        },
      });
      return { ok: false, mode: "telegram" as const, error: json.description };
    }
    await prisma.notificationLog.create({
      data: { event, title, body, status: "sent" },
    });
    return { ok: true, mode: "telegram" as const };
  } catch (e) {
    const error = e instanceof Error ? e.message : "network";
    await prisma.notificationLog.create({
      data: { event, title, body, status: "error", error },
    });
    return { ok: false, mode: "telegram" as const, error };
  }
}
