import { prisma } from "@/lib/prisma";
import { finishTaskAction, startTaskAction } from "@/app/actions";
import { getSession, canShop } from "@/lib/auth";
import { Forbidden, PageTitle } from "@/components/ui";
import { STAGE_LABEL, TASK_LABEL, num } from "@/lib/format";

export default async function ShopPage() {
  const user = await getSession();
  if (!user || !canShop(user.role)) return <Forbidden />;
  const stageOrder = ["LASER1", "LASER2", "KPP", "BEND", "WELD", "PAINT_HANG", "PAINT_SPRAY", "ASSEMBLY"];
  const tasks = (await prisma.productionTask.findMany({
    where: { status: { not: "DONE" }, planMin: { gt: 0 } },
    include: { order: true },
  })).sort((a, b) => {
    if (a.status !== b.status) return a.status === "IN_PROGRESS" ? -1 : 1;
    return stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage);
  });
  return (
    <div>
      <PageTitle title="Экран цеха" subtitle="Крупные кнопки для планшета и телефона мастера." />
      <div className="grid gap-3">
        {tasks.map((t) => (
          <div key={t.id} className="card">
            <div className="text-sm muted">{STAGE_LABEL[t.stage]} · {TASK_LABEL[t.status]}</div>
            <div className="text-2xl font-bold mt-1">{t.order.number}</div>
            <div className="muted">{t.title}</div>
            <div className="mt-1">План {num(t.planMin, 0)} мин</div>
            {t.status === "QUEUED" ? (
              <form action={startTaskAction} className="mt-3">
                <input type="hidden" name="taskId" value={t.id} />
                <button className="btn btn-lg" type="submit">Начал</button>
              </form>
            ) : (
              <form action={finishTaskAction} className="mt-3 grid gap-2">
                <input type="hidden" name="taskId" value={t.id} />
                <input name="factMin" placeholder="Факт, минуты" className="text-lg" />
                <button className="btn btn-ok btn-lg" type="submit">Закончил</button>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
