import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import type { Role } from "./types";
import {
  decodeSessionNode,
  encodeSession,
  type SessionUser,
} from "./session";

const COOKIE = "crm_session";

export type { SessionUser };

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  return decodeSessionNode(jar.get(COOKIE)?.value);
}

export async function requireSession(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) throw new Error("Требуется вход");
  return user;
}

export async function setSessionCookie(user: SessionUser) {
  const jar = await cookies();
  jar.set(COOKIE, encodeSession(user), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export async function loginWithPassword(login: string, password: string) {
  const user = await prisma.user.findUnique({ where: { login } });
  if (!user || !user.active) return null;
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return null;
  return {
    id: user.id,
    login: user.login,
    name: user.name,
    role: user.role as Role,
  } satisfies SessionUser;
}

export function canSeeCost(role: Role) {
  return role === "DIRECTOR" || role === "MANAGER";
}

export function canEditNorms(role: Role) {
  return role === "DIRECTOR" || role === "ENGINEER";
}

export function canEditOrders(role: Role) {
  return role === "DIRECTOR" || role === "MANAGER";
}

export function canEditProducts(role: Role) {
  return role === "DIRECTOR" || role === "ENGINEER";
}

export function canWarehouse(role: Role) {
  return role === "DIRECTOR" || role === "WAREHOUSE";
}

export function canShop(role: Role) {
  return role === "DIRECTOR" || role === "MASTER" || role === "ENGINEER";
}

export function canTelegram(role: Role) {
  return role === "DIRECTOR";
}

export const NAV: {
  href: string;
  label: string;
  roles: Role[];
}[] = [
  { href: "/", label: "Сводка", roles: ["DIRECTOR", "MANAGER", "ENGINEER", "WAREHOUSE", "MASTER"] },
  { href: "/orders", label: "Заказы", roles: ["DIRECTOR", "MANAGER", "ENGINEER", "MASTER"] },
  { href: "/clients", label: "Клиенты", roles: ["DIRECTOR", "MANAGER"] },
  { href: "/products", label: "Изделия и DXF", roles: ["DIRECTOR", "ENGINEER", "MANAGER", "MASTER"] },
  { href: "/costing", label: "Себестоимость", roles: ["DIRECTOR", "MANAGER"] },
  { href: "/warehouse", label: "Склад", roles: ["DIRECTOR", "WAREHOUSE", "MANAGER"] },
  { href: "/production", label: "Производство", roles: ["DIRECTOR", "MASTER", "ENGINEER", "MANAGER"] },
  { href: "/shop", label: "Экран цеха", roles: ["DIRECTOR", "MASTER", "ENGINEER"] },
  { href: "/norms", label: "Оборудование и нормативы", roles: ["DIRECTOR", "ENGINEER"] },
  { href: "/timing", label: "Хронометраж", roles: ["DIRECTOR", "ENGINEER", "MASTER"] },
  { href: "/telegram", label: "Telegram", roles: ["DIRECTOR"] },
];
