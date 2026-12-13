export const ADMIN_BASE_PATH = "/store-desk" as const;
export const ADMIN_SIGN_IN_PATH = "/store-desk/sign-in" as const;

export const ADMIN_ROUTES = {
  overview: "/store-desk",
  products: "/store-desk/products",
  orders: "/store-desk/orders",
  fulfilment: "/store-desk/fulfilment",
  payments: "/store-desk/payments",
  inventory: "/store-desk/inventory",
  customers: "/store-desk/customers",
  operations: "/store-desk/operations",
  settings: "/store-desk/settings",
} as const;

export const STOREFRONT_ROUTES = {
  home: "/",
  products: "/products",
  cart: "/cart",
  checkout: "/checkout",
  phonepeReturn: "/checkout/phonepe-return",
  trackOrder: "/track-order",
  privacy: "/privacy",
  terms: "/terms",
  returnsPolicy: "/returns-policy",
  shippingPolicy: "/shipping-policy",
  contact: "/contact",
} as const;

export function storefrontProductPath(slug: string): string {
  return `${STOREFRONT_ROUTES.products}/${slug}`;
}

export function orderConfirmationPath(orderNumber: string, token: string): string {
  return `/orders/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(token)}`;
}

export function resolveShopRedirectPath(pathname: string): string | null {
  if (pathname !== "/shop" && !pathname.startsWith("/shop/")) {
    return null;
  }
  const stripped = pathname.slice("/shop".length).replace(/^\/+/, "");
  return stripped ? `/${stripped}` : "/";
}

export function sanitizeAdminCallbackUrl(raw?: string | string[]): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return ADMIN_BASE_PATH;
  }

  if (
    value === ADMIN_SIGN_IN_PATH ||
    value.startsWith(`${ADMIN_SIGN_IN_PATH}/`) ||
    value.startsWith(`${ADMIN_SIGN_IN_PATH}?`)
  ) {
    return ADMIN_BASE_PATH;
  }

  if (
    value === ADMIN_BASE_PATH ||
    value.startsWith(`${ADMIN_BASE_PATH}/`) ||
    value.startsWith(`${ADMIN_BASE_PATH}?`)
  ) {
    return value;
  }

  return ADMIN_BASE_PATH;
}
