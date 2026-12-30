import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, canEditOrders } from "@/lib/auth";
import { Forbidden, PageTitle } from "@/components/ui";
import { OrderEditForm } from "@/components/OrderEditForm";

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSession();
  if (!user || !canEditOrders(user.role)) return <Forbidden />;
  const [order, clients] = await Promise.all([
    prisma.order.findUnique({
      where: { id },
      include: { items: { include: { product: true }, orderBy: { product: { code: "asc" } } } },
    }),
    prisma.client.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!order) notFound();
  return (
    <div>
      <PageTitle
        title={`Редактирование ${order.number}`}
        subtitle="Клиент выбирается из уже заведённых в разделе «Клиенты»."
        actions={<Link className="btn btn-secondary" href={`/orders/${order.id}`}>К карточке заказа</Link>}
      />
      <OrderEditForm order={order} clients={clients} items={order.items} />
    </div>
  );
}
