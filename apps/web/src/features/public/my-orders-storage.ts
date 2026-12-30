const KEY = "verixc.myOrders";
const MAX_ORDERS = 30;

export interface StoredOrder {
  accessToken: string;
  eventName: string;
}

/** Órdenes guardadas en el dispositivo (solo token de acceso y nombre del evento). Nunca lanza. */
export function listMyOrders(): StoredOrder[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (o): o is StoredOrder => typeof o?.accessToken === "string" && typeof o?.eventName === "string",
    );
  } catch {
    return [];
  }
}

export function saveMyOrder(order: StoredOrder): void {
  try {
    const rest = listMyOrders().filter((o) => o.accessToken !== order.accessToken);
    const next = [order, ...rest].slice(0, MAX_ORDERS);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Navegación privada o almacenamiento bloqueado: la función es opcional.
  }
}
