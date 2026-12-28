import { prisma } from "@/lib/prisma";
import { saveTelegramAction, testTelegramAction } from "@/app/actions";
import { getSession, canTelegram } from "@/lib/auth";
import { Forbidden, PageTitle } from "@/components/ui";
import { dtRu } from "@/lib/format";

export default async function TelegramPage() {
  const user = await getSession();
  if (!user || !canTelegram(user.role)) return <Forbidden />;
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: "main" } });
  const logs = await prisma.notificationLog.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
  return (
    <div>
      <PageTitle
        title="Уведомления в Telegram"
        subtitle="Если токен не задан, события пишутся в журнал в локальном режиме."
      />
      <form action={saveTelegramAction} className="card grid gap-3 max-w-2xl mb-4">
        <label>Bot Token<input name="telegramToken" defaultValue={settings.telegramToken ?? ""} /></label>
        <label>Chat ID<input name="telegramChatId" defaultValue={settings.telegramChatId ?? ""} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" name="notifyNewOrder" defaultChecked={settings.notifyNewOrder} /> Новый заказ в цех</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="notifyShortage" defaultChecked={settings.notifyShortage} /> Дефицит материала</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="notifyDelay" defaultChecked={settings.notifyDelay} /> Отставание по этапу</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="notifyReady" defaultChecked={settings.notifyReady} /> Готово к отгрузке</label>
        <button className="btn" type="submit">Сохранить</button>
      </form>
      <form action={testTelegramAction} className="mb-4">
        <button className="btn btn-secondary" type="submit">Отправить тест</button>
      </form>
      <div className="card overflow-auto">
        <h2 className="font-bold mb-2">Журнал уведомлений</h2>
        <table>
          <thead><tr><th>Когда</th><th>Событие</th><th>Статус</th><th>Текст</th></tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td>{dtRu(l.createdAt)}</td>
                <td>{l.title}</td>
                <td>{l.status}{l.error ? ` · ${l.error}` : ""}</td>
                <td>{l.body}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
