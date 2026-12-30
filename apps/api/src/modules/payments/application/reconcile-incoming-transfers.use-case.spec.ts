import Decimal from "decimal.js";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { IncomingTransferLog } from "../infrastructure/bsc-provider.client";
import { BscRpcClient } from "../infrastructure/bsc-rpc.client";
import { PaymentRepository } from "../domain/payment.repository";
import { OpenSignedOrder, PaymentWatcherRepository } from "../domain/payment-watcher.repository";
import { ReconcileIncomingTransfersUseCase } from "./reconcile-incoming-transfers.use-case";

const TOKEN = "0x55d398326f99059fF775485246999027B3197955";
const WALLET = "0x1111111111111111111111111111111111111111";
const NOW = new Date("2027-01-01T12:00:00Z");
const HASH = "0x" + "a".repeat(64);

const openOrder = (over: Partial<OpenSignedOrder> = {}): OpenSignedOrder => ({
  orderId: "order-1", status: "RESERVADA", wallet: WALLET, currency: "USDT_BEP20", payableAmount: 4.0137, totalValue: 4, paymentTxHash: null,
  createdAt: new Date("2027-01-01T11:50:00Z"), expiresAt: new Date("2027-01-01T12:05:00Z"), ...over,
});
const incoming = (over: Partial<IncomingTransferLog> = {}): IncomingTransferLog => ({
  txHash: HASH, logIndex: 2, tokenContract: TOKEN, from: "0x2222222222222222222222222222222222222222", to: WALLET,
  amount: new Decimal("4.0137"), blockNumber: 900n, blockTimestamp: Math.floor(new Date("2027-01-01T11:55:00Z").getTime() / 1000), ...over,
});
const scanOk = (transfers: IncomingTransferLog[]) => ({
  kind: "ok" as const, fromBlock: 891n, toBlock: 905n, transfers, crossChecked: true, calls: { ankr: 2, chainstack: 2 },
});

function setup(opts: { orders?: OpenSignedOrder[]; scan?: unknown; usage?: { provider: string; calls: number; capAlertedAt: Date | null }[]; hasIncoming?: boolean; closed?: { orderId: string; status: string; expiresAt: Date }[] } = {}) {
  const watcherRepository = {
    getCursor: jest.fn().mockResolvedValue(890n), setCursor: jest.fn(),
    findOpenSignedOrders: jest.fn().mockResolvedValue(opts.orders ?? [openOrder()]),
    hasIncoming: jest.fn().mockResolvedValue(opts.hasIncoming ?? false), saveIncoming: jest.fn().mockResolvedValue(true),
    listOrphans: jest.fn(), addUsage: jest.fn().mockResolvedValue(10), getUsage: jest.fn().mockResolvedValue(opts.usage ?? []),
    markCapAlerted: jest.fn().mockResolvedValue(true), findClosedOrdersWithAmount: jest.fn().mockResolvedValue(opts.closed ?? []),
  } as unknown as jest.Mocked<PaymentWatcherRepository>;
  const paymentRepository = {
    recordPaymentSubmission: jest.fn().mockResolvedValue({ status: "recorded" }),
    finalizePaymentDecision: jest.fn().mockResolvedValue(true),
  } as unknown as jest.Mocked<PaymentRepository>;
  const bscRpcClient = { scanIncomingTransfers: jest.fn().mockResolvedValue(opts.scan ?? scanOk([incoming()])) } as unknown as jest.Mocked<BscRpcClient>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as jest.Mocked<RecordAuditEventUseCase>;
  const notification = { sendSecurityAlert: jest.fn() } as unknown as jest.Mocked<NotificationPort>;
  const useCase = new ReconcileIncomingTransfersUseCase(watcherRepository, paymentRepository, bscRpcClient, recordAuditEvent, notification);
  return { useCase, watcherRepository, paymentRepository, bscRpcClient, recordAuditEvent, notification };
}

describe("ReconcileIncomingTransfersUseCase", () => {
  beforeAll(() => {
    process.env.BSC_NETWORK = "testnet";
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = TOKEN;
    process.env.PAYMENT_WATCHER_MONTHLY_CALL_CAP = "1000";
  });

  it("sin órdenes abiertas con monto firmado: no consulta la cadena (no gasta llamadas)", async () => {
    const { useCase, bscRpcClient } = setup({ orders: [] });
    expect((await useCase.execute(NOW)).status).toBe("idle");
    expect(bscRpcClient.scanIncomingTransfers).not.toHaveBeenCalled();
  });

  it("transferencia con el monto exacto: aprueba la orden sola, la marca conciliada, audita y avanza el cursor", async () => {
    const { useCase, paymentRepository, watcherRepository, recordAuditEvent } = setup();
    const result = await useCase.execute(NOW);

    expect(result).toMatchObject({ status: "ok", matched: 1, orphans: 0 });
    expect(paymentRepository.recordPaymentSubmission).toHaveBeenCalledWith("order-1", HASH);
    expect(paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", expect.objectContaining({
      status: "APROBADA", paymentTokenContract: TOKEN, paymentBlockNumber: 900n,
    }));
    expect(watcherRepository.saveIncoming).toHaveBeenCalledWith(expect.objectContaining({ txHash: HASH, logIndex: 2, status: "MATCHED", orderId: "order-1" }));
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "PAYMENT_AUTO_APPROVED", entityId: "order-1" }));
    expect(watcherRepository.setCursor).toHaveBeenCalledWith(905n);
  });

  it("consulta la cadena con la wallet y el token de las órdenes abiertas y el cursor guardado", async () => {
    const { useCase, bscRpcClient } = setup();
    await useCase.execute(NOW);
    expect(bscRpcClient.scanIncomingTransfers).toHaveBeenCalledWith(expect.objectContaining({ tokens: [TOKEN], toAddresses: [WALLET], cursor: 890n }));
  });

  it("monto distinto al firmado: NO aprueba; queda como transferencia huérfana para el operador", async () => {
    const { useCase, paymentRepository, watcherRepository } = setup({ scan: scanOk([incoming({ amount: new Decimal("4.5") })]) });
    const result = await useCase.execute(NOW);
    expect(result).toMatchObject({ matched: 0, orphans: 1 });
    expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
    expect(watcherRepository.saveIncoming).toHaveBeenCalledWith(expect.objectContaining({ status: "ORPHAN", orderId: null }));
  });

  it("polvo (monto menor al mínimo) sin orden: no se guarda", async () => {
    const { useCase, watcherRepository } = setup({ scan: scanOk([incoming({ amount: new Decimal("0.0001") })]) });
    await useCase.execute(NOW);
    expect(watcherRepository.saveIncoming).not.toHaveBeenCalled();
  });

  it("dos órdenes con el mismo monto (no debería pasar): no adivina, queda huérfana", async () => {
    const { useCase, paymentRepository, watcherRepository } = setup({ orders: [openOrder(), openOrder({ orderId: "order-2" })] });
    await useCase.execute(NOW);
    expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
    expect(watcherRepository.saveIncoming).toHaveBeenCalledWith(expect.objectContaining({ status: "ORPHAN" }));
  });

  it("no concilia una orden de otra wallet ni de otro token con el mismo monto", async () => {
    const { useCase, paymentRepository } = setup({
      orders: [openOrder({ wallet: "0x3333333333333333333333333333333333333333" })],
      scan: scanOk([incoming()]),
    });
    await useCase.execute(NOW);
    expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
  });

  it("transferencia ya vista: se ignora (idempotente)", async () => {
    const { useCase, paymentRepository, watcherRepository } = setup({ hasIncoming: true });
    await useCase.execute(NOW);
    expect(paymentRepository.recordPaymentSubmission).not.toHaveBeenCalled();
    expect(watcherRepository.saveIncoming).not.toHaveBeenCalled();
    expect(watcherRepository.setCursor).toHaveBeenCalledWith(905n);
  });

  it("la orden ya no admite pagos (p. ej. excluida en el congelamiento): queda huérfana, no se aprueba", async () => {
    const { useCase, paymentRepository, watcherRepository } = setup();
    paymentRepository.recordPaymentSubmission.mockResolvedValue({ status: "order-not-submittable" });
    await useCase.execute(NOW);
    expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
    expect(watcherRepository.saveIncoming).toHaveBeenCalledWith(expect.objectContaining({ status: "ORPHAN", note: expect.stringContaining("ya no admite") }));
  });

  it("hash ya registrado en otra orden: huérfana", async () => {
    const { useCase, paymentRepository, watcherRepository } = setup();
    paymentRepository.recordPaymentSubmission.mockResolvedValue({ status: "duplicate-hash" });
    await useCase.execute(NOW);
    expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
    expect(watcherRepository.saveIncoming).toHaveBeenCalledWith(expect.objectContaining({ status: "ORPHAN" }));
  });

  it("si la persona ya pegó este mismo hash (orden en verificación), el vigilante solo termina la validación", async () => {
    const { useCase, paymentRepository } = setup({ orders: [openOrder({ status: "PAGO_EN_VERIFICACION", paymentTxHash: HASH })] });
    await useCase.execute(NOW);
    expect(paymentRepository.recordPaymentSubmission).not.toHaveBeenCalled();
    expect(paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", expect.objectContaining({ status: "APROBADA" }));
  });

  it("orden en verificación con OTRO hash: no se toca (queda en el flujo de hash)", async () => {
    const { useCase, paymentRepository } = setup({ orders: [openOrder({ status: "PAGO_EN_VERIFICACION", paymentTxHash: "0x" + "b".repeat(64) })] });
    await useCase.execute(NOW);
    expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
  });

  it("registra las llamadas hechas a cada proveedor", async () => {
    const { useCase, watcherRepository } = setup();
    await useCase.execute(NOW);
    expect(watcherRepository.addUsage).toHaveBeenCalledWith("2027-01", "ankr", 2);
    expect(watcherRepository.addUsage).toHaveBeenCalledWith("2027-01", "chainstack", 2);
  });

  it.each([["anomaly", { kind: "anomaly", ankrSummary: "a", chainstackSummary: "b", calls: { ankr: 2, chainstack: 2 } }], ["unavailable", { kind: "unavailable", calls: { ankr: 1, chainstack: 1 } }]])(
    "%s: no aprueba nada y NO avanza el cursor", async (status, scan) => {
      const { useCase, watcherRepository, paymentRepository } = setup({ scan });
      expect((await useCase.execute(NOW)).status).toBe(status);
      expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
      expect(watcherRepository.setCursor).not.toHaveBeenCalled();
    },
  );

  it("si falla el procesamiento de una transferencia, el cursor no avanza (se reintenta el ciclo siguiente)", async () => {
    const { useCase, watcherRepository, paymentRepository } = setup();
    paymentRepository.recordPaymentSubmission.mockRejectedValue(new Error("db caída"));
    await expect(useCase.execute(NOW)).rejects.toThrow("db caída");
    expect(watcherRepository.setCursor).not.toHaveBeenCalled();
  });

  it("tope mensual alcanzado: pausa (sin consultar la cadena), avisa una sola vez y deja el pago con hash funcionando", async () => {
    const { useCase, bscRpcClient, notification, recordAuditEvent, watcherRepository } = setup({
      usage: [{ provider: "chainstack", calls: 1000, capAlertedAt: null }, { provider: "ankr", calls: 5, capAlertedAt: null }],
    });
    expect((await useCase.execute(NOW)).status).toBe("paused");
    expect(bscRpcClient.scanIncomingTransfers).not.toHaveBeenCalled();
    expect(notification.sendSecurityAlert).toHaveBeenCalledWith(expect.objectContaining({ type: "PAYMENT_WATCHER_PAUSED", provider: "chainstack", cap: 1000 }));
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "PAYMENT_WATCHER_PAUSED" }));

    watcherRepository.markCapAlerted.mockResolvedValue(false);
    notification.sendSecurityAlert.mockClear();
    await useCase.execute(NOW);
    expect(notification.sendSecurityAlert).not.toHaveBeenCalled();
  });

  describe("hora del bloque vs. la orden (QA E5, crítico)", () => {
    const ts = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

    it("transferencia ANTERIOR a la creación de la orden: no aprueba, queda huérfana", async () => {
      const { useCase, paymentRepository, watcherRepository } = setup({ scan: scanOk([incoming({ blockTimestamp: ts("2027-01-01T11:49:59Z") })]) });
      const result = await useCase.execute(NOW);
      expect(result).toMatchObject({ matched: 0, orphans: 1 });
      expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
      expect(watcherRepository.saveIncoming).toHaveBeenCalledWith(expect.objectContaining({ status: "ORPHAN" }));
    });

    it("transferencia DESPUÉS del vencimiento de la reserva: no aprueba y la nota indica la orden vencida con ese monto", async () => {
      const { useCase, paymentRepository, watcherRepository } = setup({
        scan: scanOk([incoming({ blockTimestamp: ts("2027-01-01T12:05:01Z") })]),
        closed: [{ orderId: "order-old", status: "EXPIRADA", expiresAt: new Date("2027-01-01T12:05:00Z") }],
      });
      const result = await useCase.execute(NOW);
      expect(result).toMatchObject({ matched: 0, orphans: 1 });
      expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
      const saved = watcherRepository.saveIncoming.mock.calls[0][0];
      expect(saved.note).toContain("order-old");
      expect(saved.note).toMatch(/venci/i);
    });

    it("transferencia sin hora de bloque conocida: no se aprueba sola", async () => {
      const { useCase, paymentRepository } = setup({ scan: scanOk([incoming({ blockTimestamp: undefined })]) });
      expect(await useCase.execute(NOW)).toMatchObject({ matched: 0, orphans: 1 });
      expect(paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
    });

    it("en el límite exacto (creación y vencimiento) sí aprueba", async () => {
      for (const iso of ["2027-01-01T11:50:00Z", "2027-01-01T12:05:00Z"]) {
        const { useCase } = setup({ scan: scanOk([incoming({ blockTimestamp: ts(iso) })]) });
        expect(await useCase.execute(NOW)).toMatchObject({ matched: 1 });
      }
    });

    it("orden ya en verificación por hash: solo exige que el pago sea posterior a su creación", async () => {
      const { useCase } = setup({
        orders: [openOrder({ status: "PAGO_EN_VERIFICACION", paymentTxHash: HASH, expiresAt: new Date("2027-01-01T11:52:00Z") })],
        scan: scanOk([incoming({ blockTimestamp: ts("2027-01-01T11:55:00Z") })]),
      });
      expect(await useCase.execute(NOW)).toMatchObject({ matched: 1 });
    });
  });
});
