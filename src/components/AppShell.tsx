"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logoutAction } from "@/app/actions";
import { ROLE_LABEL } from "@/lib/format";
import type { Role } from "@/lib/types";

type NavItem = { href: string; label: string };

export function AppShell({
  user,
  nav,
  children,
}: {
  user: { name: string; role: Role };
  nav: NavItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[250px_1fr]">
      <aside
        className={`${open ? "block" : "hidden"} lg:block bg-[var(--nav)] text-[#f4efe6] p-4 lg:min-h-screen`}
      >
        <div className="mb-6">
          <div className="text-xs tracking-[0.16em] uppercase text-[#c9bba6]">Металлообработка</div>
          <div className="text-xl font-bold mt-1">CRM цеха</div>
        </div>
        <nav className="grid gap-1">
          {nav.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`rounded-xl px-3 py-2 text-sm ${active ? "bg-[#b4532a] text-white" : "hover:bg-white/10"}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-8 text-sm text-[#c9bba6]">
          <div className="text-white font-semibold">{user.name}</div>
          <div>{ROLE_LABEL[user.role]}</div>
          <form action={logoutAction} className="mt-3">
            <button className="btn btn-secondary" type="submit">Выйти</button>
          </form>
        </div>
      </aside>
      <div>
        <header className="lg:hidden flex items-center justify-between p-4 border-b border-[var(--line)] bg-[var(--panel)]">
          <button className="btn btn-secondary" onClick={() => setOpen((v) => !v)}>Меню</button>
          <div className="font-bold">CRM цеха</div>
          <Link href="/shop" className="btn">Цех</Link>
        </header>
        <main className="p-4 lg:p-7 max-w-[1400px]">{children}</main>
      </div>
    </div>
  );
}
