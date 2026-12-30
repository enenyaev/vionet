"use client";

import Link from "next/link";
import { STATUS_LABEL } from "@/lib/format";
import {
  warehousePageHref,
  type WarehouseOrderSelection,
  type WarehouseView,
} from "@/lib/warehouse-view";

export type WarehousePickerOrder = {
  id: string;
  number: string;
  status: string;
  clientName: string;
};

function nextSelection(current: WarehouseOrderSelection, orderId: string): WarehouseOrderSelection {
  if (current.mode === "all") return { mode: "selected", orderIds: [orderId] };
  const has = current.orderIds.includes(orderId);
  const orderIds = has
    ? current.orderIds.filter((id) => id !== orderId)
    : [...current.orderIds, orderId];
  if (!orderIds.length) return { mode: "all", orderIds: [] };
  return { mode: "selected", orderIds };
}

export function WarehouseOrderPicker({
  orders,
  view,
  selection,
}: {
  orders: WarehousePickerOrder[];
  view: WarehouseView;
  selection: WarehouseOrderSelection;
}) {
  const allActive = selection.mode === "all";
  return (
    <div className="mb-3">
      <div className="muted text-sm mb-2">Заказы для потребности и дефицита</div>
      <div className="order-chips">
        <Link
          href={warehousePageHref(view, { mode: "all", orderIds: [] })}
          className={`order-chip ${allActive ? "is-on" : ""}`}
        >
          Все
        </Link>
        {orders.map((order) => {
          const selected = selection.mode === "selected" && selection.orderIds.includes(order.id);
          return (
            <Link
              key={order.id}
              href={warehousePageHref(view, nextSelection(selection, order.id))}
              className={`order-chip ${selected ? "is-on" : ""}`}
              title={order.clientName}
            >
              {order.number} ({STATUS_LABEL[order.status] ?? order.status})
              <span className="muted"> · {order.clientName}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
