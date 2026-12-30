"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import {
  canEditNorms,
  canEditOrders,
  canEditProducts,
  canShop,
  canTelegram,
  canWarehouse,
  clearSessionCookie,
  getSession,
  loginWithPassword,
  setSessionCookie,
} from "@/lib/auth";
import { codeFromFilename, parseDxf, qtyFromFilename, thicknessFromFilename } from "@/lib/dxf";
import { planOrder, orderNeed, orderShortages } from "@/lib/planning";
import {
  isOrderStatus,
  OrderUpdateError,
  parseDueDate,
  requireExistingClient,
  updateOrderRecord,
} from "@/lib/orders";
import { ClientDeleteError, deleteClientRecord } from "@/lib/clients";
import { ProductUpdateError, requireUniqueProductCode, updateProductRecord } from "@/lib/products";
import { sendTelegram } from "@/lib/telegram";
import type { OrderStatus } from "@prisma/client";
import type { PartRoute, ProductionStage, Role } from "@/lib/types";

function num(form: FormData, key: string, fallback = 0) {
  const v = form.get(key);
  if (v == null || v === "") return fallback;
  return Number(String(v).replace(",", "."));
}

function str(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

export async function loginAction(form: FormData) {
  const login = str(form, "login");
  const password = str(form, "password");
  const user = await loginWithPassword(login, password);
  if (!user) redirect("/login?error=1");
  await setSessionCookie(user);
  redirect("/");
}

export async function demoLoginAction(form: FormData) {
  const login = str(form, "login");
  const user = await loginWithPassword(login, "demo");
  if (!user) redirect("/login?error=1");
  await setSessionCookie(user);
  redirect("/");
}

export async function logoutAction() {
  await clearSessionCookie();
  redirect("/login");
}

export async function createClientAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) throw new Error("Недостаточно прав");
  await prisma.client.create({
    data: {
      name: str(form, "name"),
      inn: str(form, "inn") || null,
      phone: str(form, "phone") || null,
      email: str(form, "email") || null,
      comment: str(form, "comment") || null,
    },
  });
  revalidatePath("/clients");
}

export async function deleteClientAction(form: FormData) {
  const user = await getSession();
  let errorMessage: string | null = null;
  try {
    await deleteClientRecord(str(form, "clientId"), user);
  } catch (error) {
    errorMessage = error instanceof ClientDeleteError ? error.message : "Не удалось удалить клиента";
  }
  if (errorMessage) redirect(`/clients?error=${encodeURIComponent(errorMessage)}`);
  revalidatePath("/clients");
  revalidatePath("/orders");
  redirect("/clients?deleted=1");
}

export async function createOrderAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) throw new Error("Недостаточно прав");
  const count = await prisma.order.count();
  const number = str(form, "number") || `З-2026-${String(count + 16).padStart(3, "0")}`;
  const due = str(form, "dueDate");
  const client = await requireExistingClient(str(form, "clientId"));
  const order = await prisma.order.create({
    data: {
      number,
      clientId: client.id,
      invoice1c: str(form, "invoice1c") || null,
      dueDate: due ? new Date(due) : null,
      comment: str(form, "comment") || null,
      status: "DRAFT",
      items: {
        create: [
          {
            productId: str(form, "productId"),
            qty: Math.max(1, num(form, "qty", 1)),
            salePrice: num(form, "salePrice"),
          },
        ],
      },
    },
  });
  revalidatePath("/orders");
  redirect(`/orders/${order.id}`);
}

export async function updateOrderAction(form: FormData) {
  const user = await getSession();
  const orderId = str(form, "orderId");
  let errorMessage: string | null = null;
  try {
    const statusRaw = str(form, "status");
    const itemIds = form.getAll("itemId").map((v) => String(v));
    await updateOrderRecord(
      orderId,
      {
        number: str(form, "number"),
        clientId: str(form, "clientId"),
        invoice1c: str(form, "invoice1c") || null,
        dueDate: parseDueDate(str(form, "dueDate") || null),
        comment: str(form, "comment") || null,
        status: statusRaw && isOrderStatus(statusRaw) ? (statusRaw as OrderStatus) : undefined,
        items: itemIds.map((id) => ({
          id,
          qty: Math.round(num(form, `qty_${id}`, 0)),
          salePrice: num(form, `salePrice_${id}`, 0),
        })),
      },
      user,
    );
  } catch (error) {
    errorMessage = error instanceof OrderUpdateError ? error.message : "Не удалось сохранить заказ";
  }
  if (errorMessage) redirect(`/orders/${orderId}?error=${encodeURIComponent(errorMessage)}`);
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath("/warehouse");
  redirect(`/orders/${orderId}?saved=1`);
}

export async function addOrderCommentAction(form: FormData) {
  const user = await getSession();
  if (!user) throw new Error("Требуется вход");
  await prisma.orderComment.create({
    data: {
      orderId: str(form, "orderId"),
      userId: user.id,
      text: str(form, "text"),
    },
  });
  revalidatePath(`/orders/${str(form, "orderId")}`);
}

export async function confirmOrderAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) throw new Error("Недостаточно прав");
  const id = str(form, "orderId");
  await prisma.order.update({ where: { id }, data: { status: "CONFIRMED" } });
  revalidatePath(`/orders/${id}`);
}

export async function launchOrderAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) {
    throw new Error("Недостаточно прав");
  }
  const id = str(form, "orderId");
  const order = await prisma.order.findUniqueOrThrow({
    where: { id },
    include: { items: { include: { product: true } } },
  });
  const shortages = await orderShortages(id);
  if (shortages.length) {
    await sendTelegram(
      "MATERIAL_SHORTAGE",
      `Дефицит материала по заказу ${order.number}`,
      shortages.map((s) => `${s.name}: не хватает ${s.deficit} ${s.unit}`).join("\n"),
    );
  }
  const need = await orderNeed(id);
  for (const line of need) {
    const item = await prisma.stockItem.findUnique({ where: { sku: line.sku } });
    if (!item) continue;
    await prisma.stockItem.update({
      where: { id: item.id },
      data: { reserved: item.reserved + line.qty },
    });
    await prisma.stockMove.create({
      data: {
        itemId: item.id,
        orderId: id,
        type: "RESERVE",
        qty: line.qty,
        comment: `Резерв под ${order.number}`,
      },
    });
  }

  const packed = order.items.length ? await planOrder(id) : null;
  const planned = packed;
  const laser1 = packed?.itemPlans.some((x) => x.orderPlan.partTimes.some((p) => p.laser1Min > 0));
  const laser2 = packed?.itemPlans.some((x) => x.orderPlan.partTimes.some((p) => p.laser2Min > 0));
  const kpp = (planned?.plan.production.find((s) => s.key === "kpp")?.baseMin ?? 0) > 0;
  const laser2Cal = packed?.itemPlans.reduce((s, x) => {
    const laser = x.orderPlan.production.find((sec) => sec.key === "laser");
    return s + (x.orderPlan.partTimes.some((p) => p.laser2Min > 0) ? (laser?.calendarMin ?? 0) : 0);
  }, 0) ?? 0;

  const tasks: { stage: ProductionStage; title: string; planMin: number }[] = [];
  if (laser1 !== false) {
    tasks.push({
      stage: "LASER1",
      title: `${order.number}: Лазер №1 — 2 кВт`,
      planMin: planned?.plan.production.find((s) => s.key === "laser")?.calendarMin ?? 0,
    });
  }
  if (laser2) {
    tasks.push({
      stage: "LASER2",
      title: `${order.number}: Лазер №2 — 3 кВт`,
      planMin: laser2Cal,
    });
  }
  if (kpp) {
    tasks.push({
      stage: "KPP",
      title: `${order.number}: КПП`,
      planMin: planned?.plan.production.find((s) => s.key === "kpp")?.calendarMin ?? 0,
    });
  }
  tasks.push(
    {
      stage: "BEND",
      title: `${order.number}: Гибка`,
      planMin: planned?.plan.production.find((s) => s.key === "bend")?.calendarMin ?? 0,
    },
    {
      stage: "WELD",
      title: `${order.number}: Сварка, запрессовка и зачистка`,
      planMin: planned?.plan.production.find((s) => s.key === "weld")?.calendarMin ?? 0,
    },
    {
      stage: "PAINT_HANG",
      title: `${order.number}: Покраска, навеска`,
      planMin: planned?.plan.production.find((s) => s.key === "paint_hang")?.calendarMin ?? 0,
    },
    {
      stage: "PAINT_SPRAY",
      title: `${order.number}: Покраска, напыление`,
      planMin: planned?.plan.production.find((s) => s.key === "paint_spray")?.calendarMin ?? 0,
    },
    {
      stage: "ASSEMBLY",
      title: `${order.number}: Финальная сборка`,
      planMin: planned?.plan.assembly.calendarMin ?? 0,
    },
  );

  await prisma.productionTask.deleteMany({ where: { orderId: id } });
  for (const t of tasks) {
    await prisma.productionTask.create({
      data: { orderId: id, stage: t.stage, title: t.title, planMin: t.planMin },
    });
  }
  await prisma.order.update({
    where: { id },
    data: { status: "IN_PRODUCTION", stage: "LASER1", launchedAt: new Date() },
  });
  await sendTelegram(
    "NEW_ORDER",
    `Новый заказ в цех: ${order.number}`,
    `${order.items.map((i) => `${i.product.name} × ${i.qty}`).join(", ")}`,
  );
  revalidatePath(`/orders/${id}`);
  revalidatePath("/production");
  revalidatePath("/warehouse");
}

export async function saveNormsAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditNorms(user.role)) throw new Error("Недостаточно прав");
  const keys = [
    "correction",
    "shiftHours",
    "scrapPct",
    "overheadPct",
    "metalDensity",
    "paintKgPerM2",
    "kppShare",
    "kppExtraMin",
    "weldMinPerProduct",
    "paintHangShare",
    "paintHangPeople",
    "paintSprayPeople",
    "paintMinPerM2",
    "colorChangeMin",
    "bendSec",
    "bendPlaceSec",
    "bendLargeCoeff",
    bendLargeThresholdMmKey(),
    "laser1Count",
    "laser2Count",
    "kppCount",
    "bendCount",
    "weldCount",
    "paintPosts",
    "assemblyPosts",
    "assemblyPeople",
    "laserPeople",
    "kppPeople",
    "bendPeople",
    "weldPeople",
    "setupLaserMin",
    "setupKppMin",
    "setupBendMin",
    "setupWeldMin",
    "setupPaintMin",
    "setupAssemblyMin",
    "rateLaser",
    "rateKpp",
    "rateBend",
    "rateWeld",
    "ratePaint",
    "rateAssembly",
    "laser1ThickMaxMm",
  ] as const;
  const data: Record<string, number> = {};
  for (const k of keys) data[k] = num(form, k);
  await prisma.settings.update({ where: { id: "main" }, data });

  for (const machine of ["LASER1", "LASER2"] as const) {
    for (const th of [0.5, 1, 1.5, 2, 3]) {
      const speed = num(form, `${machine}_${th}_speed`);
      const pierce = num(form, `${machine}_${th}_pierce`);
      await prisma.laserNorm.upsert({
        where: { machine_thicknessMm: { machine, thicknessMm: th } },
        update: { speedMPerMin: speed, pierceSec: pierce },
        create: { machine, thicknessMm: th, speedMPerMin: speed, pierceSec: pierce },
      });
    }
  }
  revalidatePath("/norms");
  revalidatePath("/costing");
  revalidatePath("/products");
}

function bendLargeThresholdMmKey() {
  return "bendLargeThresholdMm" as const;
}

export async function updatePartAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditProducts(user.role)) throw new Error("Недостаточно прав");
  const id = str(form, "partId");
  await prisma.part.update({
    where: { id },
    data: {
      qtyPerProduct: num(form, "qtyPerProduct"),
      bends: Math.round(num(form, "bends")),
      inCalc: str(form, "inCalc") === "1",
      route: str(form, "route") as PartRoute,
      thicknessMm: num(form, "thicknessMm"),
      paintAreaM2: str(form, "paintAreaM2") ? num(form, "paintAreaM2") : undefined,
      painted: str(form, "painted") ? str(form, "painted") === "1" : undefined,
    },
  });
  revalidatePath(`/products/${str(form, "productId")}`);
}

export async function updateProductNormsAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditProducts(user.role)) throw new Error("Недостаточно прав");
  const productId = str(form, "productId");
  const weldRaw = str(form, "weldMinPerProduct");
  await prisma.product.update({
    where: { id: productId },
    data: {
      weldMinPerProduct: weldRaw === "" ? null : num(form, "weldMinPerProduct"),
      pressMinPerProduct: num(form, "pressMinPerProduct"),
      weldNormEstimated: str(form, "weldNormEstimated") === "1",
      assemblyNormEstimated: str(form, "assemblyNormEstimated") === "1",
    },
  });
  revalidatePath(`/products/${productId}`);
  revalidatePath("/orders");
  revalidatePath("/costing");
}

export async function updateAssemblyOpAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditProducts(user.role)) throw new Error("Недостаточно прав");
  await prisma.assemblyOp.update({
    where: { id: str(form, "opId") },
    data: {
      qty: num(form, "qty", 1),
      normMin: num(form, "normMin"),
    },
  });
  revalidatePath(`/products/${str(form, "productId")}`);
  revalidatePath("/orders");
  revalidatePath("/costing");
}

export async function uploadDxfAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditProducts(user.role)) throw new Error("Недостаточно прав");
  const productId = str(form, "productId");
  const files = form.getAll("files") as File[];
  const product = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    include: { parts: true },
  });
  const dir = path.join(process.cwd(), "uploads", "dxf", productId);
  await mkdir(dir, { recursive: true });
  let sort = product.parts.length;
  for (const file of files) {
    if (!file || !file.name) continue;
    const text = await file.text();
    const parsed = parseDxf(text);
    const filename = file.name;
    await writeFile(path.join(dir, filename), text, "utf8");
    const thickness = thicknessFromFilename(filename) ?? 1.5;
    const qty = qtyFromFilename(filename) ?? 1;
    const code = codeFromFilename(filename) ?? String(sort + 1).padStart(3, "0");
    sort += 1;
    await prisma.part.create({
      data: {
        productId,
        code,
        name: filename.replace(/\.dxf$/i, ""),
        material: product.material,
        thicknessMm: thickness,
        qtyPerProduct: qty,
        dxfFile: filename,
        widthMm: parsed.widthMm,
        heightMm: parsed.heightMm,
        blankAreaM2: parsed.blankAreaM2,
        netAreaM2: parsed.netAreaM2,
        cutLengthM: parsed.cutLengthM,
        closedContours: parsed.closedContours,
        openCuts: parsed.openCuts,
        pierces: parsed.pierces,
        bends: 0,
        paintAreaM2: parsed.paintAreaM2,
        inCalc: true,
        notes: parsed.warnings.join("; ") || "Геометрия снята парсером DXF",
        sortOrder: sort,
      },
    });
    await prisma.attachment.create({
      data: {
        productId,
        filename,
        path: path.join("uploads", "dxf", productId, filename),
        mime: "application/dxf",
      },
    });
  }
  revalidatePath(`/products/${productId}`);
}

export async function createProductAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditProducts(user.role)) throw new Error("Недостаточно прав");
  let productId: string | null = null;
  let errorMessage: string | null = null;
  try {
    const code = await requireUniqueProductCode(str(form, "code"));
    const product = await prisma.product.create({
      data: {
        code,
        name: str(form, "name"),
        dimensions: str(form, "dimensions"),
        material: str(form, "material") || "Оцинкованная сталь",
        ral: str(form, "ral") || "RAL 7035",
        paintKg: num(form, "paintKg"),
        notes: str(form, "notes") || null,
      },
    });
    productId = product.id;
  } catch (error) {
    errorMessage = error instanceof ProductUpdateError ? error.message : "Не удалось создать изделие";
  }
  if (errorMessage) redirect(`/products?error=${encodeURIComponent(errorMessage)}`);
  redirect(`/products/${productId}`);
}

export async function updateProductAction(form: FormData) {
  const user = await getSession();
  const productId = str(form, "productId");
  let errorMessage: string | null = null;
  try {
    const weldRaw = str(form, "weldMinPerProduct");
    await updateProductRecord(
      productId,
      {
        code: str(form, "code"),
        name: str(form, "name"),
        dimensions: str(form, "dimensions"),
        material: str(form, "material"),
        ral: str(form, "ral"),
        paintKg: num(form, "paintKg"),
        notes: str(form, "notes") || null,
        weldMinPerProduct: weldRaw === "" ? null : num(form, "weldMinPerProduct"),
        pressMinPerProduct: num(form, "pressMinPerProduct"),
        weldNormEstimated: str(form, "weldNormEstimated") === "1",
        assemblyNormEstimated: str(form, "assemblyNormEstimated") === "1",
        paintAreaIfAll08psM2: num(form, "paintAreaIfAll08psM2"),
      },
      user,
    );
  } catch (error) {
    errorMessage = error instanceof ProductUpdateError ? error.message : "Не удалось сохранить изделие";
  }
  if (errorMessage) redirect(`/products/${productId}?error=${encodeURIComponent(errorMessage)}`);
  revalidatePath("/products");
  revalidatePath(`/products/${productId}`);
  revalidatePath("/orders");
  revalidatePath("/costing");
  redirect(`/products/${productId}?saved=1`);
}

export async function receiptAction(form: FormData) {
  const user = await getSession();
  if (!user || !canWarehouse(user.role)) throw new Error("Недостаточно прав");
  const sku = str(form, "sku");
  const qty = num(form, "qty");
  const price = num(form, "price");
  const item = await prisma.stockItem.findUnique({ where: { sku } });
  if (item) {
    await prisma.stockItem.update({
      where: { id: item.id },
      data: { qty: item.qty + qty, price: price || item.price },
    });
    await prisma.stockMove.create({
      data: { itemId: item.id, type: "RECEIPT", qty, comment: str(form, "comment") || "Приход" },
    });
  } else {
    const created = await prisma.stockItem.create({
      data: {
        sku,
        kind: str(form, "kind") as "METAL" | "PAINT" | "HARDWARE",
        name: str(form, "name"),
        unit: str(form, "unit") || "шт",
        grade: str(form, "grade") || null,
        thicknessMm: str(form, "thicknessMm") ? num(form, "thicknessMm") : null,
        format: str(form, "format") || null,
        ral: str(form, "ral") || null,
        qty,
        price,
      },
    });
    await prisma.stockMove.create({
      data: { itemId: created.id, type: "RECEIPT", qty, comment: "Первичный приход" },
    });
  }
  revalidatePath("/warehouse");
}

export async function scrapAction(form: FormData) {
  const user = await getSession();
  if (!user || !canWarehouse(user.role)) throw new Error("Недостаточно прав");
  const item = await prisma.stockItem.findUniqueOrThrow({ where: { sku: str(form, "sku") } });
  const qty = num(form, "qty");
  await prisma.stockItem.update({
    where: { id: item.id },
    data: { qty: item.qty - qty },
  });
  await prisma.stockMove.create({
    data: {
      itemId: item.id,
      type: "SCRAP",
      qty,
      comment: str(form, "comment") || "Брак / дорезка",
    },
  });
  revalidatePath("/warehouse");
}

export async function issueOrderMaterialsAction(form: FormData) {
  const user = await getSession();
  if (!user || !(canWarehouse(user.role) || canShop(user.role))) {
    throw new Error("Недостаточно прав");
  }
  const orderId = str(form, "orderId");
  const need = await orderNeed(orderId);
  for (const line of need) {
    const item = await prisma.stockItem.findUnique({ where: { sku: line.sku } });
    if (!item) continue;
    await prisma.stockItem.update({
      where: { id: item.id },
      data: {
        qty: item.qty - line.qty,
        reserved: Math.max(0, item.reserved - line.qty),
      },
    });
    await prisma.stockMove.create({
      data: {
        itemId: item.id,
        orderId,
        type: "ISSUE",
        qty: line.qty,
        comment: "Списание в изделие по спецификации",
      },
    });
  }
  revalidatePath("/warehouse");
  revalidatePath(`/orders/${orderId}`);
}

export async function startTaskAction(form: FormData) {
  const user = await getSession();
  if (!user || !canShop(user.role)) throw new Error("Недостаточно прав");
  const id = str(form, "taskId");
  const task = await prisma.productionTask.update({
    where: { id },
    data: {
      status: "IN_PROGRESS",
      startedAt: new Date(),
      assignee: user.name,
    },
  });
  await prisma.order.update({
    where: { id: task.orderId },
    data: { stage: task.stage },
  });
  revalidatePath("/production");
  revalidatePath("/shop");
}

export async function finishTaskAction(form: FormData) {
  const user = await getSession();
  if (!user || !canShop(user.role)) throw new Error("Недостаточно прав");
  const id = str(form, "taskId");
  const manual = str(form, "factMin");
  const task = await prisma.productionTask.findUniqueOrThrow({ where: { id } });
  const ended = new Date();
  let factMin = manual ? Number(manual.replace(",", ".")) : 0;
  if (!factMin && task.startedAt) {
    factMin = Math.max(1, Math.round((ended.getTime() - task.startedAt.getTime()) / 60000));
  }
  await prisma.productionTask.update({
    where: { id },
    data: { status: "DONE", finishedAt: ended, factMin },
  });
  await prisma.timeLog.create({
    data: {
      orderId: task.orderId,
      userId: user.id,
      stage: task.stage,
      planMin: task.planMin,
      factMin,
      startedAt: task.startedAt,
      endedAt: ended,
      operation: task.title,
    },
  });
  const left = await prisma.productionTask.count({
    where: { orderId: task.orderId, status: { not: "DONE" }, stage: { not: "ASSEMBLY" } },
  });
  const assemblyLeft = await prisma.productionTask.count({
    where: { orderId: task.orderId, stage: "ASSEMBLY", status: { not: "DONE" } },
  });
  if (task.stage === "ASSEMBLY" && assemblyLeft === 0) {
    await prisma.order.update({
      where: { id: task.orderId },
      data: { status: "READY", stage: "DONE" },
    });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: task.orderId } });
    await sendTelegram("READY_TO_SHIP", `Готово к отгрузке: ${order.number}`, "Финальная сборка завершена.");
  } else if (left === 0) {
    await prisma.order.update({
      where: { id: task.orderId },
      data: { status: "ASSEMBLY", stage: "ASSEMBLY" },
    });
  }
  revalidatePath("/production");
  revalidatePath("/shop");
  revalidatePath("/timing");
}

export async function addTimeLogAction(form: FormData) {
  const user = await getSession();
  if (!user) throw new Error("Требуется вход");
  await prisma.timeLog.create({
    data: {
      orderId: str(form, "orderId") || null,
      userId: user.id,
      stage: str(form, "stage") as ProductionStage,
      machine: str(form, "machine") || null,
      partCode: str(form, "partCode") || null,
      operation: str(form, "operation") || null,
      qty: str(form, "qty") ? num(form, "qty") : null,
      thicknessMm: str(form, "thicknessMm") ? num(form, "thicknessMm") : null,
      cutLengthM: str(form, "cutLengthM") ? num(form, "cutLengthM") : null,
      pierces: str(form, "pierces") ? Math.round(num(form, "pierces")) : null,
      bends: str(form, "bends") ? Math.round(num(form, "bends")) : null,
      paintAreaM2: str(form, "paintAreaM2") ? num(form, "paintAreaM2") : null,
      planMin: str(form, "planMin") ? num(form, "planMin") : null,
      factMin: num(form, "factMin"),
      comment: str(form, "comment") || null,
    },
  });
  revalidatePath("/timing");
}

export async function applyFactNormAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditNorms(user.role)) throw new Error("Недостаточно прав");
  const id = str(form, "logId");
  const log = await prisma.timeLog.findUniqueOrThrow({ where: { id } });
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: "main" } });
  if (log.stage === "BEND" && log.bends && log.factMin) {
    const setup = settings.bendPlaceSec / 60;
    const work = Math.max(0.1, log.factMin - setup);
    const sec = (work * 60) / log.bends;
    await prisma.settings.update({ where: { id: "main" }, data: { bendSec: Math.round(sec * 10) / 10 } });
  } else if ((log.stage === "PAINT_SPRAY" || log.stage === "PAINT_HANG") && log.paintAreaM2) {
    const minPer = log.factMin / log.paintAreaM2;
    await prisma.settings.update({
      where: { id: "main" },
      data: { paintMinPerM2: Math.round(minPer * 100) / 100 },
    });
  } else if ((log.stage === "LASER1" || log.stage === "LASER2") && log.cutLengthM && log.factMin) {
    const speed = log.cutLengthM / (log.factMin / 60);
    const machine = log.stage;
    const th = log.thicknessMm ?? 1.5;
    await prisma.laserNorm.updateMany({
      where: { machine, thicknessMm: th },
      data: { speedMPerMin: Math.round(speed * 10) / 10 },
    });
  } else if (log.stage === "WELD") {
    await prisma.settings.update({
      where: { id: "main" },
      data: { weldMinPerProduct: log.factMin },
    });
  }
  await prisma.timeLog.update({ where: { id }, data: { appliedAsNorm: true } });
  revalidatePath("/timing");
  revalidatePath("/norms");
}

export async function saveTelegramAction(form: FormData) {
  const user = await getSession();
  if (!user || !canTelegram(user.role)) throw new Error("Недостаточно прав");
  await prisma.settings.update({
    where: { id: "main" },
    data: {
      telegramToken: str(form, "telegramToken") || null,
      telegramChatId: str(form, "telegramChatId") || null,
      notifyNewOrder: form.get("notifyNewOrder") === "on",
      notifyShortage: form.get("notifyShortage") === "on",
      notifyDelay: form.get("notifyDelay") === "on",
      notifyReady: form.get("notifyReady") === "on",
    },
  });
  revalidatePath("/telegram");
}

export async function testTelegramAction() {
  const user = await getSession();
  if (!user || !canTelegram(user.role)) throw new Error("Недостаточно прав");
  await sendTelegram("TEST", "Проверка CRM металлообработки", "Тестовое уведомление отправлено из настроек.");
  revalidatePath("/telegram");
}

export async function uploadOrderFileAction(form: FormData) {
  const user = await getSession();
  if (!user) throw new Error("Требуется вход");
  const orderId = str(form, "orderId");
  const file = form.get("file") as File;
  if (!file) return;
  const dir = path.join(process.cwd(), "uploads", "orders", orderId);
  await mkdir(dir, { recursive: true });
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, file.name), buf);
  await prisma.attachment.create({
    data: {
      orderId,
      filename: file.name,
      path: path.join("uploads", "orders", orderId, file.name),
      mime: file.type,
    },
  });
  revalidatePath(`/orders/${orderId}`);
}

export async function updateAssemblyPeopleAction(form: FormData) {
  const user = await getSession();
  if (!user || !canEditNorms(user.role)) throw new Error("Недостаточно прав");
  await prisma.settings.update({
    where: { id: "main" },
    data: { assemblyPeople: Math.max(1, Math.round(num(form, "assemblyPeople", 1))) },
  });
  revalidatePath("/costing");
  revalidatePath("/norms");
  revalidatePath("/products");
}

export type { Role };
