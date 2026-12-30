import { AnalyticsRepository } from "../domain/analytics.repository";
import { GetAnalyticsOverviewUseCase } from "./get-analytics-overview.use-case";

describe("GetAnalyticsOverviewUseCase", () => {
  it("arma los KPIs globales a partir de los datos crudos del repositorio", async () => {
    const repository = {
      getOverviewData: jest.fn().mockResolvedValue({
        ordersByStatus: { APROBADA: 6, EXPIRADA: 3, RESERVADA: 1 },
        totalValueByStatusAndCurrency: { APROBADA: { USDT_BEP20: 120, USDC_BEP20: 40 } },
        drawsCompletedCount: 4,
        prizeDeliveredCount: 3,
        prizePendingCount: 1,
      }),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new GetAnalyticsOverviewUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual({
      totalOrders: 10,
      conversionRate: 0.6,
      revenueByCurrency: { USDT_BEP20: 120, USDC_BEP20: 40 },
      ordersByStatus: {
        RESERVADA: 1, PAGO_EN_VERIFICACION: 0, APROBADA: 6, RECHAZADA: 0, EXPIRADA: 3, CANCELADA: 0, REQUIERE_REVISION: 0, EXCLUIDA_DEVOLUCION: 0,
      },
      drawsCompleted: 4,
      prizeDeliveries: { delivered: 3, pending: 1 },
    });
  });

  it("no produce NaN cuando no hay ninguna orden", async () => {
    const repository = {
      getOverviewData: jest.fn().mockResolvedValue({
        ordersByStatus: {},
        totalValueByStatusAndCurrency: {},
        drawsCompletedCount: 0,
        prizeDeliveredCount: 0,
        prizePendingCount: 0,
      }),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new GetAnalyticsOverviewUseCase(repository);

    const result = await useCase.execute();

    expect(result.totalOrders).toBe(0);
    expect(result.conversionRate).toBe(0);
    expect(result.revenueByCurrency).toEqual({ USDT_BEP20: 0, USDC_BEP20: 0 });
  });
});
