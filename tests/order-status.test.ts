import { describe, expect, it } from "vitest";
import { isClosedStatus, isDraftStatus, isInWorkStatus } from "../src/lib/order-status";

describe("разделение статусов заказов", () => {
  it("относит к работе подтверждённые и запущенные заказы, но не черновики", () => {
    expect(isDraftStatus("DRAFT")).toBe(true);
    expect(isInWorkStatus("DRAFT")).toBe(false);
    expect(isInWorkStatus("CONFIRMED")).toBe(true);
    expect(isInWorkStatus("IN_PRODUCTION")).toBe(true);
    expect(isInWorkStatus("ASSEMBLY")).toBe(true);
    expect(isInWorkStatus("READY")).toBe(true);
    expect(isInWorkStatus("SHIPPED")).toBe(false);
    expect(isClosedStatus("SHIPPED")).toBe(true);
    expect(isClosedStatus("CANCELLED")).toBe(true);
  });
});
