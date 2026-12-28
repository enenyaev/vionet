import { prisma } from "@/lib/prisma";
import { finishTaskAction, startTaskAction } from "@/app/actions";
import { getSession, canShop } from "@/lib/auth";
import { PageTitle } from "@/components/ui";
import { STAGE_LABEL, TASK_LABEL, num } from "@/lib/format";

const PROD = ["LASER1", "LASER2", "KPP", "BEND", "WELD", "PAINT_HANG", "PAINT_SPRAY"] as const;

export default async function ProductionPage() {
  const user = await getSession();
  const tasks = await prisma.productionTask.findMany({
    where: { planMin: { gt: 0 } },
    include: { order: { include: { client: true } } },
    orderBy: { title: "asc" },
  });
  const canAct = Boolean(user && canShop(user.role));
  return (
    <div>
      <PageTitle title="Производство" subtitle="Очередь по участкам металлообработки. Финальная сборка — отдельный блок ниже." />
      <div className="grid gap-3 mb-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        {PROD.map((stage) => (
          <Column key={stage} title={STAGE_LABEL[stage]} tasks={tasks.filter((t) => t.stage === stage)} canAct={canAct} />
        ))}
      </div>
      <h2 className="text-xl font-bold mb-3">Финальная сборка после покраски</h2>
      <Column title={STAGE_LABEL.ASSEMBLY} tasks={tasks.filter((t) => t.stage === "ASSEMBLY")} canAct={canAct} />
    </div>
  );
}

function Column({
  title,
  tasks,
  canAct,
}: {
  title: string;
  tasks: {
    id: string;
    title: string;
    status: string;
    planMin: number;
    factMin: number | null;
    order: { number: string; client: { name: string } };
  }[];
  canAct: boolean;
}) {
  return (
    <div className="card">
      <h3 className="font-bold mb-3">{title}</h3>
      <div className="grid gap-2">
        {tasks.length === 0 ? <div className="muted text-sm">Нет задач</div> : null}
        {tasks.map((t) => (
          <div key={t.id} className="border border-[var(--line)] rounded-xl p-3">
            <div className="font-semibold">{t.order.number}</div>
            <div className="muted text-sm">{t.order.client.name}</div>
            <div className="text-sm mt-1">План {num(t.planMin, 0)} мин · {TASK_LABEL[t.status]}</div>
            {canAct && t.status === "QUEUED" ? (
              <form action={startTaskAction} className="mt-2">
                <input type="hidden" name="taskId" value={t.id} />
                <button className="btn w-full" type="submit">Взять в работу</button>
              </form>
            ) : null}
            {canAct && t.status === "IN_PROGRESS" ? (
              <form action={finishTaskAction} className="mt-2 grid gap-2">
                <input type="hidden" name="taskId" value={t.id} />
                <input name="factMin" placeholder="Факт, мин — или пусто по таймеру" />
                <button className="btn btn-ok w-full" type="submit">Завершить</button>
              </form>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
