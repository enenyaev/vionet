export function PageTitle({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold">{title}</h1>
        {subtitle ? <p className="muted mt-1">{subtitle}</p> : null}
      </div>
      {actions}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="card">
      <div className="muted text-sm">{label}</div>
      <div className="text-2xl font-bold mt-1">{value}</div>
      {hint ? <div className="muted text-sm mt-1">{hint}</div> : null}
    </div>
  );
}

export function Forbidden() {
  return (
    <div className="card">
      <h1 className="text-xl font-bold">Недостаточно прав</h1>
      <p className="muted mt-2">Этот раздел недоступен для вашей роли.</p>
    </div>
  );
}
