import {
  calculateConversionRate,
  summarizeOrderStatuses,
  summarizePrizeDeliveries,
  sumRevenueByCurrency,
} from "./analytics-calculations";

describe("calculateConversionRate", () => {
  it("devuelve 0 cuando no hay órdenes, sin NaN ni Infinity", () => {
    expect(calculateConversionRate(0, 0)).toBe(0);
  });

  it("devuelve 1 cuando el 100% de las órdenes están aprobadas", () => {
    expect(calculateConversionRate(10, 10)).toBe(1);
  });

  it("devuelve 0 cuando ninguna orden está aprobada", () => {
    expect(calculateConversionRate(0, 10)).toBe(0);
  });

  it("calcula una proporción realista", () => {
    expect(calculateConversionRate(3, 12)).toBe(0.25);
  });
});

describe("sumRevenueByCurrency", () => {
  it("excluye RESERVADA del ingreso", () => {
    expect(sumRevenueByCurrency({ RESERVADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye PAGO_EN_VERIFICACION del ingreso", () => {
    expect(sumRevenueByCurrency({ PAGO_EN_VERIFICACION: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye RECHAZADA del ingreso", () => {
    expect(sumRevenueByCurrency({ RECHAZADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye EXPIRADA del ingreso", () => {
    expect(sumRevenueByCurrency({ EXPIRADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye CANCELADA del ingreso", () => {
    expect(sumRevenueByCurrency({ CANCELADA: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("excluye REQUIERE_REVISION del ingreso", () => {
    expect(sumRevenueByCurrency({ REQUIERE_REVISION: { USDT_BEP20: 500 } })).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });

  it("cuenta solo APROBADA, separado correctamente por moneda", () => {
    const result = sumRevenueByCurrency({
      APROBADA: { USDT_BEP20: 300, USDC_BEP20: 150 },
      RECHAZADA: { USDT_BEP20: 999 },
    });
    expect(result).toEqual({ USDT_BEP20: 300, USDC_BEP20: 150 });
  });

  it("devuelve 0 en ambas monedas sin ninguna orden aprobada", () => {
    expect(sumRevenueByCurrency({})).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });
});

describe("summarizeOrderStatuses", () => {
  it("devuelve los 8 estados en cero cuando no hay órdenes", () => {
    expect(summarizeOrderStatuses({})).toEqual({
      RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 0, RECHAZADA: 0, EXPIRADA: 0, CANCELADA: 0, REQUIERE_REVISION: 0, EXCLUIDA_DEVOLUCION: 0,
    });
  });

  it("normaliza un resultado disperso a los 8 estados completos", () => {
    expect(summarizeOrderStatuses({ APROBADA: 5, EXPIRADA: 2 })).toEqual({
      RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 5, RECHAZADA: 0, EXPIRADA: 2, CANCELADA: 0, REQUIERE_REVISION: 0, EXCLUIDA_DEVOLUCION: 0,
    });
  });
});

describe("summarizePrizeDeliveries", () => {
  it("devuelve 0/0 cuando no hay ganadores", () => {
    expect(summarizePrizeDeliveries(0, 0)).toEqual({ delivered: 0, pending: 0 });
  });

  it("refleja entregados y pendientes por separado", () => {
    expect(summarizePrizeDeliveries(3, 1)).toEqual({ delivered: 3, pending: 1 });
  });

  it("nunca produce NaN/undefined ante entradas no numéricas", () => {
    expect(summarizePrizeDeliveries(undefined as unknown as number, undefined as unknown as number)).toEqual({
      delivered: 0, pending: 0,
    });
  });
});
