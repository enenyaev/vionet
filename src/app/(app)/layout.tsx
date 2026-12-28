import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getSession, NAV } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  if (!user) redirect("/login");
  const nav = NAV.filter((item) => item.roles.includes(user.role)).map(({ href, label }) => ({
    href,
    label,
  }));
  return (
    <AppShell user={user} nav={nav}>
      {children}
    </AppShell>
  );
}
