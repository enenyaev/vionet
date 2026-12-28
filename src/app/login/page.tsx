import { demoLoginAction, loginAction } from "@/app/actions";

const DEMOS = [
  { login: "director", role: "Руководитель", hint: "всё, себестоимость и нормативы" },
  { login: "manager", role: "Менеджер", hint: "заказы, клиенты, сроки" },
  { login: "engineer", role: "Конструктор / технолог", hint: "изделия, DXF, нормы" },
  { login: "warehouse", role: "Склад / снабжение", hint: "приход, остатки, дефицит" },
  { login: "master", role: "Мастер / цех", hint: "очередь участков, без себестоимости" },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_0.9fr]">
      <section className="hidden lg:flex flex-col justify-between p-12 bg-[var(--nav)] text-[#f4efe6]">
        <div>
          <div className="text-xs tracking-[0.18em] uppercase text-[#c9bba6]">Производство шкафов</div>
          <h1 className="text-4xl font-bold mt-4 max-w-lg">CRM металлообработки и финальной сборки</h1>
          <p className="mt-4 max-w-md text-[#d8cfc0]">
            Два контура: лазер, КПП, гибка, сварка, покраска — и отдельно сборка после окраски.
            Нормативы калибруются хронометражем по мере появления факта.
          </p>
        </div>
        <p className="text-sm text-[#c9bba6]">Типовое изделие в базе: Shkaf_1400_700_650, RAL 7035</p>
      </section>
      <section className="p-6 lg:p-12 flex items-center">
        <div className="w-full max-w-md mx-auto">
          <h2 className="text-2xl font-bold">Вход</h2>
          <p className="muted mt-1 mb-5">Логин и пароль или быстрый выбор демо-роли.</p>
          {error ? <div className="badge badge-bad mb-3">Неверный логин или пароль</div> : null}
          <form action={loginAction} className="card grid gap-3">
            <label>Логин<input name="login" defaultValue="director" /></label>
            <label>Пароль<input name="password" type="password" defaultValue="demo" /></label>
            <button className="btn" type="submit">Войти</button>
          </form>
          <div className="mt-5 grid gap-2">
            {DEMOS.map((d) => (
              <form action={demoLoginAction} key={d.login}>
                <input type="hidden" name="login" value={d.login} />
                <button className="btn btn-secondary w-full justify-between" type="submit">
                  <span>{d.role}</span>
                  <span className="muted text-xs">{d.hint}</span>
                </button>
              </form>
            ))}
          </div>
          <p className="muted text-sm mt-4">Пароль всех демо-пользователей: demo</p>
        </div>
      </section>
    </div>
  );
}
