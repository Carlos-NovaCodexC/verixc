import { AnalyticsRepository } from "../domain/analytics.repository";
import { ListCampaignAnalyticsUseCase } from "./list-campaign-analytics.use-case";

describe("ListCampaignAnalyticsUseCase", () => {
  it("arma una fila por campaña con su propia moneda y métricas", async () => {
    const repository = {
      listCampaignData: jest.fn().mockResolvedValue([
        {
          campaignId: "c1", campaignName: "Festival Cripto", campaignStatus: "ACTIVA", currency: "USDT_BEP20",
          ordersByStatus: { APROBADA: 2, RECHAZADA: 1 },
          totalValueByStatusAndCurrency: { APROBADA: { USDT_BEP20: 80 } },
          drawsCompletedCount: 1, prizeDeliveredCount: 1, prizePendingCount: 0,
        },
      ]),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new ListCampaignAnalyticsUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual([
      {
        campaignId: "c1", campaignName: "Festival Cripto", campaignStatus: "ACTIVA", currency: "USDT_BEP20",
        totalOrders: 3, conversionRate: 2 / 3,
        ordersByStatus: {
          RESERVADA: 0, PAGO_EN_VERIFICACION: 0, APROBADA: 2, RECHAZADA: 1, EXPIRADA: 0, CANCELADA: 0, REQUIERE_REVISION: 0, EXCLUIDA_DEVOLUCION: 0,
        },
        revenue: 80, drawsCompleted: 1, prizeDeliveries: { delivered: 1, pending: 0 },
      },
    ]);
  });

  it("no produce NaN para una campaña sin órdenes", async () => {
    const repository = {
      listCampaignData: jest.fn().mockResolvedValue([
        {
          campaignId: "c2", campaignName: "Campaña vacía", campaignStatus: "BORRADOR", currency: "USDC_BEP20",
          ordersByStatus: {}, totalValueByStatusAndCurrency: {},
          drawsCompletedCount: 0, prizeDeliveredCount: 0, prizePendingCount: 0,
        },
      ]),
    } as unknown as jest.Mocked<AnalyticsRepository>;
    const useCase = new ListCampaignAnalyticsUseCase(repository);

    const result = await useCase.execute();

    expect(result[0].totalOrders).toBe(0);
    expect(result[0].conversionRate).toBe(0);
    expect(result[0].revenue).toBe(0);
  });
});
