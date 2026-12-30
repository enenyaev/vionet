import { prisma } from "@/lib/prisma";
import { saveNormsAction } from "@/app/actions";
import { getSession, canEditNorms } from "@/lib/auth";
import { Forbidden, PageTitle } from "@/components/ui";

const FIELDS: { key: string; label: string }[] = [
  { key: "correction", label: "Коэффициент корректировки" },
  { key: "shiftHours", label: "Смена, ч" },
  { key: "scrapPct", label: "Отход раскроя, %" },
  { key: "overheadPct", label: "Накладные, %" },
  { key: "kppShare", label: "Доля реза на КПП (0…1)" },
  { key: "kppExtraMin", label: "КПП доп., мин/шкаф" },
  { key: "weldMinPerProduct", label: "Сварка и зачистка шкафа, мин/изд." },
  { key: "paintHangShare", label: "Доля покраски на навеску" },
  { key: "paintHangPeople", label: "Людей на навеске" },
  { key: "paintSprayPeople", label: "Людей на напылении" },
  { key: "paintMinPerM2", label: "Покраска, мин/м²" },
  { key: "colorChangeMin", label: "Смена цвета, мин" },
  { key: "paintKgPerM2", label: "Краска, кг/м²" },
  { key: "bendSec", label: "Время одного гиба, с" },
  { key: "bendPlaceSec", label: "Установка детали на гибку, с" },
  { key: "bendLargeCoeff", label: "Коэфф. крупногабарита" },
  { key: "bendLargeThresholdMm", label: "Порог крупногабарита, мм" },
  { key: "laser1ThickMaxMm", label: "Лазер №1 до толщины, мм" },
  { key: "setupLaserMin", label: "ПЗВ лазер, мин" },
  { key: "setupKppMin", label: "ПЗВ КПП, мин" },
  { key: "setupBendMin", label: "ПЗВ гибка, мин" },
  { key: "setupWeldMin", label: "ПЗВ сварка, мин" },
  { key: "setupPaintMin", label: "ПЗВ покраска, мин" },
  { key: "setupAssemblyMin", label: "ПЗВ сборка, мин" },
  { key: "laser1Count", label: "Лазер №1, шт" },
  { key: "laser2Count", label: "Лазер №2, шт" },
  { key: "kppCount", label: "КПП, шт" },
  { key: "bendCount", label: "Листогибы, шт" },
  { key: "weldCount", label: "Посты сварки, шт" },
  { key: "paintPosts", label: "Посты покраски, шт" },
  { key: "assemblyPosts", label: "Посты сборки, шт" },
  { key: "assemblyPeople", label: "Сборщиков" },
  { key: "rateLaser", label: "Ставка лазер, ₽/ч" },
  { key: "rateKpp", label: "Ставка КПП, ₽/ч" },
  { key: "rateBend", label: "Ставка гибка, ₽/ч" },
  { key: "rateWeld", label: "Ставка сварка, ₽/ч" },
  { key: "ratePaint", label: "Ставка покраска, ₽/ч" },
  { key: "rateAssembly", label: "Ставка сборка, ₽/ч" },
];

export default async function NormsPage() {
  const user = await getSession();
  if (!user || !canEditNorms(user.role)) return <Forbidden />;
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: "main" } });
  const lasers = await prisma.laserNorm.findMany({ orderBy: [{ machine: "asc" }, { thicknessMm: "asc" }] });
  const rec = settings as unknown as Record<string, number>;
  return (
    <div>
      <PageTitle
        title="Оборудование и нормативы"
        subtitle="Стартовые нормы из расчётной модели. Точные значения загружаются по мере хронометража."
      />
      <form action={saveNormsAction} className="grid gap-4">
        <div className="card">
          <h2 className="font-bold mb-3">Скорости лазеров</h2>
          <div className="grid-2">
            {(["LASER1", "LASER2"] as const).map((m) => (
              <div key={m}>
                <h3 className="font-semibold mb-2">{m === "LASER1" ? "Лазер №1 — 2 кВт" : "Лазер №2 — 3 кВт"}</h3>
                <table>
                  <thead><tr><th>Толщина</th><th>м/мин</th><th>врезка+переход, с</th></tr></thead>
                  <tbody>
                    {[0.5, 1, 1.5, 2, 3].map((th) => {
                      const row = lasers.find((l) => l.machine === m && l.thicknessMm === th);
                      return (
                        <tr key={th}>
                          <td>{th.toString().replace(".", ",")} мм</td>
                          <td><input name={`${m}_${th}_speed`} defaultValue={row?.speedMPerMin ?? 0} /></td>
                          <td><input name={`${m}_${th}_pierce`} defaultValue={row?.pierceSec ?? 0} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
        <div className="card grid-3">
          {FIELDS.map((f) => (
            <label key={f.key}>{f.label}
              <input name={f.key} defaultValue={rec[f.key]} step="0.01" />
            </label>
          ))}
        </div>
        <button className="btn" type="submit">Сохранить и пересчитать планы</button>
      </form>
    </div>
  );
}
