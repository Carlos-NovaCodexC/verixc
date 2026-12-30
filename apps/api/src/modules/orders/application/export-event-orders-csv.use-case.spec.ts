import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderRepository } from "../domain/order.repository";
import { ExportEventOrdersCsvUseCase } from "./export-event-orders-csv.use-case";

describe("ExportEventOrdersCsvUseCase", () => {
  it("devuelve el CSV y deja constancia en auditoría de quién exportó", async () => {
    const repo = { listForExport: jest.fn().mockResolvedValue([{
      orderId: "o1", createdAt: new Date("2026-12-30T10:00:00Z"), publicName: "Ana", whatsapp: "+57 1", telegram: null, status: "APROBADA",
      numbers: [1], totalValue: 2, payableAmount: 2.0001, currency: "USDT_BEP20", paymentTxHash: null,
    }]) } as unknown as OrderRepository;
    const audit = { execute: jest.fn() } as unknown as jest.Mocked<RecordAuditEventUseCase>;
    const csv = await new ExportEventOrdersCsvUseCase(repo, audit).execute("e1", "admin-1", "1.1.1.1", "ua");
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(audit.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "ORDERS_EXPORTED", actorUserId: "admin-1", entityId: "e1" }));
  });
});
