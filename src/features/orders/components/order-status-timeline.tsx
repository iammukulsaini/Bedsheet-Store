import { Check, PackageX, RotateCcw } from "lucide-react";
import type { OrderStatus } from "@/generated/prisma/enums";
import { ORDER_STATUS_LABELS } from "@/features/orders/constants";

const PROGRESS_STEPS: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
];

export function OrderStatusTimeline({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED" || status === "RETURNED") {
    return (
      <div className="timeline-terminal-banner" role="status">
        {status === "CANCELLED" ? (
          <PackageX size={18} aria-hidden="true" />
        ) : (
          <RotateCcw size={18} aria-hidden="true" />
        )}
        <div>
          <strong>Order {ORDER_STATUS_LABELS[status]}</strong>
          <span>
            {status === "CANCELLED"
              ? "This order was cancelled and any reserved inventory was released."
              : "This order has been marked as returned."}
          </span>
        </div>
      </div>
    );
  }

  const activeIndex = PROGRESS_STEPS.indexOf(status);

  return (
    <ol className="order-timeline" aria-label="Order progress">
      {PROGRESS_STEPS.map((step, index) => {
        const done = index < activeIndex;
        const current = index === activeIndex;
        return (
          <li
            key={step}
            className={`timeline-step ${done ? "timeline-step-done" : ""} ${
              current ? "timeline-step-current" : ""
            }`}
            aria-current={current ? "step" : undefined}
          >
            <span className="timeline-dot" aria-hidden="true">
              {done || current ? <Check size={12} /> : index + 1}
            </span>
            <span className="timeline-label">{ORDER_STATUS_LABELS[step]}</span>
          </li>
        );
      })}
    </ol>
  );
}
