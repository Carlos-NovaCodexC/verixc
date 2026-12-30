export type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION" | "EXCLUIDA_DEVOLUCION";

export type Currency = "USDT_BEP20" | "USDC_BEP20";

export function calculateConversionRate(approvedCount: number, totalCount: number): number {
  if (!totalCount) return 0;
  return approvedCount / totalCount;
}

export function sumRevenueByCurrency(
  totalValueByStatusAndCurrency: Partial<Record<OrderStatus, Partial<Record<Currency, number>>>>,
): Record<Currency, number> {
  const approved = totalValueByStatusAndCurrency.APROBADA ?? {};
  return {
    USDT_BEP20: approved.USDT_BEP20 ?? 0,
    USDC_BEP20: approved.USDC_BEP20 ?? 0,
  };
}

export function summarizeOrderStatuses(rawCountsByStatus: Partial<Record<OrderStatus, number>>): Record<OrderStatus, number> {
  return {
    RESERVADA: rawCountsByStatus.RESERVADA ?? 0,
    PAGO_EN_VERIFICACION: rawCountsByStatus.PAGO_EN_VERIFICACION ?? 0,
    APROBADA: rawCountsByStatus.APROBADA ?? 0,
    RECHAZADA: rawCountsByStatus.RECHAZADA ?? 0,
    EXPIRADA: rawCountsByStatus.EXPIRADA ?? 0,
    CANCELADA: rawCountsByStatus.CANCELADA ?? 0,
    REQUIERE_REVISION: rawCountsByStatus.REQUIERE_REVISION ?? 0,
    EXCLUIDA_DEVOLUCION: rawCountsByStatus.EXCLUIDA_DEVOLUCION ?? 0,
  };
}

export interface PrizeDeliverySummary {
  delivered: number;
  pending: number;
}

export function summarizePrizeDeliveries(deliveredCount: number, pendingCount: number): PrizeDeliverySummary {
  return {
    delivered: deliveredCount || 0,
    pending: pendingCount || 0,
  };
}
