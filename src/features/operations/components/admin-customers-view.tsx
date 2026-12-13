"use client";

import { useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Eye, LoaderCircle, Search, Users, X } from "lucide-react";
import { ORDER_STATUS_LABELS } from "@/features/orders/constants";
import { PAYMENT_STATUS_LABELS } from "@/features/payments/constants";
import { getCustomerDetailAction } from "@/features/operations/actions/operations-actions";
import type { CustomerDetailDTO, CustomerListRowDTO } from "@/features/operations/types";
import { formatInr } from "@/lib/money";

interface AdminCustomersViewProps {
  customers: CustomerListRowDTO[];
  initialQuery: string;
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

export function AdminCustomersView({ customers, initialQuery }: AdminCustomersViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(initialQuery);
  const [detail, setDetail] = useState<CustomerDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (query.trim()) params.set("q", query.trim());
    else params.delete("q");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  async function openDetail(customerId: string) {
    setLoadingDetail(true);
    setDetailError(null);
    const res = await getCustomerDetailAction(customerId);
    setLoadingDetail(false);
    if (!res.ok) {
      setDetailError(res.error);
      return;
    }
    setDetail(res.data);
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> CUSTOMER LOOKUP &amp; PRIVACY
          </div>
          <h1>
            Customer <em>directory.</em>
          </h1>
          <p className="page-intro">
            Search by name, mobile, email, or order number. Contact PII stays masked in the directory and is revealed only when inspecting a customer record.
          </p>
        </div>
      </div>

      <section className="panel products-panel">
        <form className="panel-heading products-toolbar" onSubmit={handleSearchSubmit}>
          <div className="products-filter-row">
            <label className="search-field" htmlFor="customer-search-input">
              <Search size={15} />
              <input
                id="customer-search-input"
                type="search"
                placeholder="Search name, mobile, email, or order #…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button type="submit" className="secondary-button compact-button">
              Search
            </button>
          </div>
          <span className="sku-cell">
            <Users size={13} aria-hidden="true" /> {customers.length} matching customer(s)
          </span>
        </form>

        {detailError && (
          <div className="form-alert table-alert" role="alert">
            {detailError}
          </div>
        )}

        <div className="catalog-table-wrap">
          <table className="products-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone (Masked)</th>
                <th>Email (Masked)</th>
                <th>Orders</th>
                <th>Total Spent</th>
                <th>Last Order</th>
                <th aria-label="Inspect" />
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <strong>{customer.fullName}</strong>
                  </td>
                  <td>
                    <code>{customer.phoneMasked}</code>
                  </td>
                  <td>{customer.emailMasked ? <code>{customer.emailMasked}</code> : "—"}</td>
                  <td>{customer.orderCount}</td>
                  <td>{formatInr(customer.totalSpentInr)}</td>
                  <td>
                    {customer.lastOrderNumber ? (
                      <div className="product-cell-copy">
                        <strong>{customer.lastOrderNumber}</strong>
                        <span>
                          {customer.lastOrderAt
                            ? dateFormatter.format(new Date(customer.lastOrderAt))
                            : ""}
                        </span>
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="row-actions">
                    <button
                      type="button"
                      className="secondary-button compact-button"
                      disabled={loadingDetail}
                      onClick={() => void openDetail(customer.id)}
                    >
                      {loadingDetail ? (
                        <LoaderCircle size={13} className="auth-spinner" />
                      ) : (
                        <Eye size={13} />
                      )}
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {customers.length === 0 && (
            <div className="empty-search">
              No customers match this query yet. Customers are created automatically when guest orders are placed.
            </div>
          )}
        </div>
      </section>

      {detail && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => setDetail(null)}
        >
          <section
            className="product-dialog product-dialog-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> CUSTOMER DETAIL (REVEALED)
                </div>
                <h2 id="customer-detail-title">{detail.fullName}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close customer detail"
                onClick={() => setDetail(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="catalog-form">
              <div className="review-box-grid">
                <div className="review-box">
                  <div className="section-kicker">CONTACT DETAILS</div>
                  <strong>{detail.fullName}</strong>
                  <p>Mobile: {detail.phone ? `+91 ${detail.phone}` : "—"}</p>
                  <p>Email: {detail.email ?? "Not provided"}</p>
                </div>

                <div className="review-box">
                  <div className="section-kicker">SAVED ADDRESSES</div>
                  {detail.addresses.length > 0 ? (
                    detail.addresses.map((addr) => (
                      <small key={addr.id}>
                        {addr.addressLine1}
                        {addr.addressLine2 ? `, ${addr.addressLine2}` : ""}, {addr.city},{" "}
                        {addr.state} — {addr.postalCode}
                      </small>
                    ))
                  ) : (
                    <small>No saved addresses.</small>
                  )}
                </div>
              </div>

              <div className="review-items-list">
                <div className="section-kicker">ORDER HISTORY ({detail.orders.length})</div>
                {detail.orders.map((order) => (
                  <div key={order.id} className="review-item-row">
                    <div>
                      <strong>{order.orderNumber}</strong>
                      <span>
                        {ORDER_STATUS_LABELS[order.status]} ·{" "}
                        {PAYMENT_STATUS_LABELS[order.paymentStatus]} ·{" "}
                        {dateFormatter.format(new Date(order.createdAt))}
                      </span>
                    </div>
                    <strong>{formatInr(order.total)}</strong>
                  </div>
                ))}
              </div>

              <div className="dialog-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setDetail(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
