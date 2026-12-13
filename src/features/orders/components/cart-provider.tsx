"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { CartClientItem } from "@/features/orders/types";

const CART_STORAGE_KEY = "maison_loom_cart_v1";
const CART_CHANGE_EVENT = "maison-loom-cart-change";

interface CartContextValue {
  items: CartClientItem[];
  totalCount: number;
  addItem: (variantId: string, quantity: number, maxStock?: number) => void;
  setQuantity: (variantId: string, quantity: number, maxStock?: number) => void;
  removeItem: (variantId: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

function subscribeToCart(callback: () => void) {
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(CART_CHANGE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(CART_CHANGE_EVENT, handler);
  };
}

function getCartSnapshot(): string {
  try {
    return window.localStorage.getItem(CART_STORAGE_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function getServerCartSnapshot(): string {
  return "[]";
}

function parseCartItems(raw: string): CartClientItem[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CartClientItem =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as CartClientItem).variantId === "string" &&
          Number.isInteger((entry as CartClientItem).quantity) &&
          (entry as CartClientItem).quantity > 0
      )
      .map((entry) => ({
        variantId: entry.variantId,
        quantity: Math.min(50, entry.quantity),
      }));
  } catch {
    return [];
  }
}

function writeCartItems(items: CartClientItem[]) {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event(CART_CHANGE_EVENT));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const rawCart = useSyncExternalStore(
    subscribeToCart,
    getCartSnapshot,
    getServerCartSnapshot
  );

  const items = useMemo(() => parseCartItems(rawCart), [rawCart]);

  const totalCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const addItem = useCallback(
    (variantId: string, quantity: number, maxStock?: number) => {
      const current = parseCartItems(getCartSnapshot());
      const qtyToAdd = Math.max(1, Math.min(50, Math.floor(quantity)));
      const existing = current.find((item) => item.variantId === variantId);
      const cap = maxStock !== undefined ? Math.max(1, Math.min(50, maxStock)) : 50;

      const next = existing
        ? current.map((item) =>
            item.variantId === variantId
              ? { ...item, quantity: Math.min(cap, item.quantity + qtyToAdd) }
              : item
          )
        : [...current, { variantId, quantity: Math.min(cap, qtyToAdd) }];

      writeCartItems(next);
    },
    []
  );

  const setQuantity = useCallback(
    (variantId: string, quantity: number, maxStock?: number) => {
      const current = parseCartItems(getCartSnapshot());
      const floorQty = Math.floor(quantity);
      if (floorQty <= 0) {
        writeCartItems(current.filter((item) => item.variantId !== variantId));
        return;
      }
      const cap = maxStock !== undefined ? Math.max(1, Math.min(50, maxStock)) : 50;
      const clamped = Math.min(cap, floorQty);
      const next = current.map((item) =>
        item.variantId === variantId ? { ...item, quantity: clamped } : item
      );
      writeCartItems(next);
    },
    []
  );

  const removeItem = useCallback((variantId: string) => {
    const current = parseCartItems(getCartSnapshot());
    writeCartItems(current.filter((item) => item.variantId !== variantId));
  }, []);

  const clearCart = useCallback(() => {
    writeCartItems([]);
  }, []);

  const value = useMemo(
    () => ({
      items,
      totalCount,
      addItem,
      setQuantity,
      removeItem,
      clearCart,
    }),
    [items, totalCount, addItem, setQuantity, removeItem, clearCart]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within CartProvider.");
  }
  return ctx;
}
