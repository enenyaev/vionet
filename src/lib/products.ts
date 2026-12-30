import { canEditProducts } from "./auth";
import { prisma } from "./prisma";
import type { Role } from "./types";

export class ProductUpdateError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ProductUpdateError";
    this.status = status;
  }
}

export type ProductUpdateInput = {
  code: string;
  name: string;
  dimensions: string;
  material: string;
  ral: string;
  paintKg: number;
  notes: string | null;
  weldMinPerProduct: number | null;
  pressMinPerProduct: number;
  weldNormEstimated: boolean;
  assemblyNormEstimated: boolean;
  paintAreaIfAll08psM2: number;
};

export async function updateProductRecord(
  productId: string,
  input: ProductUpdateInput,
  actor: { role: Role } | null,
) {
  if (!actor || !canEditProducts(actor.role)) {
    throw new ProductUpdateError("Недостаточно прав", 403);
  }
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: { parts: { select: { id: true } }, orderItems: { select: { id: true } } },
  });
  if (!product) throw new ProductUpdateError("Изделие не найдено", 404);

  const code = input.code.trim();
  const name = input.name.trim();
  if (!code) throw new ProductUpdateError("Укажите артикул изделия");
  if (!name) throw new ProductUpdateError("Укажите название изделия");

  const clash = await prisma.product.findFirst({
    where: { code, NOT: { id: productId } },
    select: { id: true, name: true },
  });
  if (clash) {
    throw new ProductUpdateError(`Артикул «${code}» уже занят изделием «${clash.name}»`);
  }

  if (!Number.isFinite(input.paintKg) || input.paintKg < 0) {
    throw new ProductUpdateError("Расход краски не может быть отрицательным");
  }
  if (!Number.isFinite(input.pressMinPerProduct) || input.pressMinPerProduct < 0) {
    throw new ProductUpdateError("Норма запрессовки не может быть отрицательной");
  }
  if (input.weldMinPerProduct != null && (!Number.isFinite(input.weldMinPerProduct) || input.weldMinPerProduct < 0)) {
    throw new ProductUpdateError("Норма сварки не может быть отрицательной");
  }
  if (!Number.isFinite(input.paintAreaIfAll08psM2) || input.paintAreaIfAll08psM2 < 0) {
    throw new ProductUpdateError("Площадь покраски не может быть отрицательной");
  }

  const updated = await prisma.product.update({
    where: { id: productId },
    data: {
      code,
      name,
      dimensions: input.dimensions.trim(),
      material: input.material.trim() || "Оцинкованная сталь",
      ral: input.ral.trim() || "RAL 7035",
      paintKg: input.paintKg,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      weldMinPerProduct: input.weldMinPerProduct,
      pressMinPerProduct: input.pressMinPerProduct,
      weldNormEstimated: input.weldNormEstimated,
      assemblyNormEstimated: input.assemblyNormEstimated,
      paintAreaIfAll08psM2: input.paintAreaIfAll08psM2,
    },
    include: { parts: { select: { id: true } }, orderItems: { select: { id: true } } },
  });

  if (updated.parts.length !== product.parts.length || updated.orderItems.length !== product.orderItems.length) {
    throw new ProductUpdateError("Не удалось сохранить изделие без изменения деталей или заказов", 500);
  }
  return updated;
}

export async function requireUniqueProductCode(code: string) {
  const value = code.trim();
  if (!value) throw new ProductUpdateError("Укажите артикул изделия");
  const clash = await prisma.product.findUnique({ where: { code: value } });
  if (clash) throw new ProductUpdateError(`Артикул «${value}» уже занят изделием «${clash.name}»`);
  return value;
}
