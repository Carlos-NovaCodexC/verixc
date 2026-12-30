import Decimal from "decimal.js";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { PaymentRepository } from "../domain/payment.repository";
import { BscRpcClient } from "../infrastructure/bsc-rpc.client";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SubmitPaymentHashUseCase } from "./submit-payment-hash.use-case";

const VALID_HASH = "0x" + "a".repeat(64);
const WALLET = "0xReceivingWallet0000000000000000000000";
const TOKEN = "0x55d398326f99059fF775485246999027B3197955";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana",
  whatsapp: "+1", telegram: null, email: null, quantity: 1, unitPrice: 10, totalValue: 10, payableAmount: null, excessAmount: null,
  currency: "USDT_BEP20" as const, status: "RESERVADA" as const, expiresAt: new Date(Date.now() + 60_000),
  ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(), numbers: [{ number: 5 }],
};

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(Date.now() + 24 * 60 * 60_000), selectionMethod: "BLOCKCHAIN" as const,
  digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: WALLET, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const orderRepository = {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(baseOrder),
    listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
  } as unknown as jest.Mocked<OrderRepository>;
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const paymentRepository = {
    incrementSubmissionAttempts: jest.fn().mockResolvedValue(1),
    recordPaymentSubmission: jest.fn().mockResolvedValue({ status: "recorded" }),
    finalizePaymentDecision: jest.fn().mockResolvedValue(true),
    recordLatePaymentSubmission: jest.fn().mockResolvedValue({ status: "recorded" }),
    reviewPayment: jest.fn().mockResolvedValue(true), approveReviewedPayment: jest.fn().mockResolvedValue({ status: "approved" }), listReviewQueue: jest.fn(), listRefundQueue: jest.fn(), getPaymentStatus: jest.fn(),
  } as jest.Mocked<PaymentRepository>;
  const bscRpcClient = { getConfirmedTransfer: jest.fn() } as unknown as jest.Mocked<BscRpcClient>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { orderRepository, eventRepository, paymentRepository, bscRpcClient, recordAuditEvent };
}

function makeUseCase(deps: ReturnType<typeof makeDeps>) {
  return new SubmitPaymentHashUseCase(
    deps.orderRepository, deps.eventRepository, deps.paymentRepository, deps.bscRpcClient, deps.recordAuditEvent,
  );
}

function confirmedTransfer(overrides: Partial<{ to: string; tokenContract: string; amount: Decimal }> = {}) {
  return {
    kind: "confirmed" as const,
    blockNumber: 100n,
    to: WALLET,
    tokenContract: TOKEN,
    amount: new Decimal("10"),
    ...overrides,
  };
}

const validInput = { accessToken: "token-1", txHash: VALID_HASH, ip: "1.2.3.4", userAgent: "vitest" };

describe("SubmitPaymentHashUseCase", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, BSC_USDT_CONTRACT_ADDRESS_TESTNET: TOKEN, BSC_NETWORK: "testnet" };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("lanza NotFoundException si la orden no existe", async () => {
    const deps = makeDeps();
    deps.orderRepository.findByAccessToken.mockResolvedValue(null);
    await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it.each(["APROBADA", "CANCELADA", "PAGO_EN_VERIFICACION"] as const)(
    "lanza ConflictException si la orden está %s (no admite reenvío)",
    async (status) => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue({ ...baseOrder, status });
      await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
      expect(deps.paymentRepository.incrementSubmissionAttempts).not.toHaveBeenCalled();
    },
  );

  it.each(["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"] as const)(
    "permite reenviar cuando la orden está %s",
    async (status) => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue({ ...baseOrder, status });
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
      const result = await makeUseCase(deps).execute(validInput);
      expect(result.orderStatus).toBe("APROBADA");
    },
  );

  it("lanza BadRequestException si el hash no tiene formato válido, sin incrementar intentos", async () => {
    const deps = makeDeps();
    await expect(makeUseCase(deps).execute({ ...validInput, txHash: "no-es-un-hash" })).rejects.toThrow(
      BadRequestException,
    );
    expect(deps.paymentRepository.incrementSubmissionAttempts).not.toHaveBeenCalled();
  });

  it("lanza ConflictException al superar el límite de 5 intentos, sin llamar a BscRpcClient", async () => {
    const deps = makeDeps();
    deps.paymentRepository.incrementSubmissionAttempts.mockResolvedValue(6);
    await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
    expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
  });

  it("rechaza automáticamente un hash duplicado, sin llamar a BscRpcClient", async () => {
    const deps = makeDeps();
    deps.paymentRepository.recordPaymentSubmission.mockResolvedValue({ status: "duplicate-hash" });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "RECHAZADA", outcome: "rechazado", reason: "hash-duplicado" });
    expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", {
      status: "RECHAZADA", rejectionReason: "hash-duplicado",
    });
  });

  it("llama a BscRpcClient con el hash y los criterios esperados (wallet del evento + contrato del token)", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
    await makeUseCase(deps).execute(validInput);
    expect(deps.bscRpcClient.getConfirmedTransfer).toHaveBeenCalledWith(VALID_HASH, {
      to: WALLET,
      tokenContract: TOKEN,
    });
  });

  it("queda pendiente (sin finalizar) cuando la transacción todavía no se encuentra on-chain", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({ kind: "not-found" });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "PAGO_EN_VERIFICACION", outcome: "pendiente", reason: "no-encontrada" });
    expect(deps.paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
  });

  it("queda pendiente cuando el bloque todavía no alcanzó finalidad", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({ kind: "pending-finality" });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result.outcome).toBe("pendiente");
    expect(deps.paymentRepository.finalizePaymentDecision).not.toHaveBeenCalled();
  });

  it("rechaza automáticamente cuando la wallet destino no coincide (no requiere-revision)", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ to: "0xOtraWallet00000000000000000000000000" }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "RECHAZADA", outcome: "rechazado", reason: "wallet-incorrecta" });
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith(
      "order-1", expect.objectContaining({ status: "RECHAZADA", rejectionReason: "wallet-incorrecta" }),
    );
  });

  it("rechaza automáticamente cuando el token no coincide", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ tokenContract: "0xOtroToken000000000000000000000000000" }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "RECHAZADA", outcome: "rechazado", reason: "token-incorrecto" });
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith(
      "order-1", expect.objectContaining({ status: "RECHAZADA", rejectionReason: "token-incorrecto" }),
    );
  });

  it("requiere revisión cuando el monto es insuficiente", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ amount: new Decimal("5") }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "REQUIERE_REVISION", outcome: "requiere-revision", reason: "monto-insuficiente" });
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith(
      "order-1", expect.objectContaining({ status: "REQUIERE_REVISION", rejectionReason: "monto-insuficiente" }),
    );
  });

  it("aprueba con nota de excedente cuando el monto es mayor al esperado", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ amount: new Decimal("15") }));
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "APROBADA", outcome: "aprobado", reason: "monto-excedente" });
  });

  it("pago de más: aprueba, guarda el excedente sobre el monto a pagar y lo deja en la auditoría", async () => {
    const deps = makeDeps();
    deps.orderRepository.findByAccessToken.mockResolvedValue({ ...baseOrder, payableAmount: 10.0042 });
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ amount: new Decimal("12") }));
    await makeUseCase(deps).execute(validInput);
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", expect.objectContaining({ status: "APROBADA", excessAmount: "1.9958" }));
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "PAYMENT_VALIDATED", metadata: expect.objectContaining({ excessAmount: "1.9958" }),
    }));
  });

  it("aprueba con monto exacto y persiste blockNumber/tokenContract/amount", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "APROBADA", outcome: "aprobado", reason: undefined });
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", {
      status: "APROBADA",
      paymentAmountReceived: "10.000000000000000000",
      paymentTokenContract: TOKEN,
      paymentBlockNumber: 100n,
    });
  });

  it("requiere revisión cuando los proveedores RPC no coinciden (anomalía)", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({
      kind: "anomaly", ankrSummary: "bloque 100", chainstackSummary: "bloque 101",
    });
    const result = await makeUseCase(deps).execute(validInput);
    expect(result).toEqual({ orderStatus: "REQUIERE_REVISION", outcome: "requiere-revision", reason: "anomalia-proveedores" });
    expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith(
      "order-1", expect.objectContaining({ status: "REQUIERE_REVISION", rejectionReason: "anomalia-proveedores" }),
    );
  });

  it("registra auditoría en cada transición final", async () => {
    const deps = makeDeps();
    deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
    await makeUseCase(deps).execute(validInput);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "PAYMENT_VALIDATED", entityType: "Order", entityId: "order-1" }),
    );
  });

  it("lanza ConflictException si el evento no tiene wallet receptora configurada (defensivo)", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, receivingWalletAddress: null });
    await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
    expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
  });

  describe("pago tardío: la reserva ya venció (QA E5)", () => {
    const expiredOrder = { ...baseOrder, status: "EXPIRADA" as const, expiresAt: new Date(Date.now() - 60_000) };

    it("valida el hash en la cadena y, si es real y va a la wallet correcta, pasa a REVISIÓN del operador (nunca aprueba solo)", async () => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue(expiredOrder);
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer());
      const result = await makeUseCase(deps).execute(validInput);

      expect(result).toMatchObject({ orderStatus: "REQUIERE_REVISION", outcome: "requiere-revision", reason: "pago-tardio" });
      expect(deps.paymentRepository.recordLatePaymentSubmission).toHaveBeenCalledWith("order-1", VALID_HASH);
      expect(deps.paymentRepository.recordPaymentSubmission).not.toHaveBeenCalled();
      expect(deps.paymentRepository.finalizePaymentDecision).toHaveBeenCalledWith("order-1", expect.objectContaining({ status: "REQUIERE_REVISION", rejectionReason: "pago-tardio" }));
    });

    it("si el hash no es válido (wallet incorrecta) se rechaza igual que en una orden vigente", async () => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue(expiredOrder);
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(confirmedTransfer({ to: "0xOtra000000000000000000000000000000000000" }));
      const result = await makeUseCase(deps).execute(validInput);
      expect(result.outcome).toBe("rechazado");
    });

    it("si el evento ya se congeló o cerró, la orden vencida no admite pagos (409)", async () => {
      const deps = makeDeps();
      deps.orderRepository.findByAccessToken.mockResolvedValue(expiredOrder);
      deps.paymentRepository.recordLatePaymentSubmission.mockResolvedValue({ status: "order-not-submittable" });
      await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
      expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
    });

    it("una orden cancelada o excluida sigue sin admitir comprobante", async () => {
      for (const status of ["CANCELADA", "EXCLUIDA_DEVOLUCION"] as const) {
        const deps = makeDeps();
        deps.orderRepository.findByAccessToken.mockResolvedValue({ ...baseOrder, status });
        await expect(makeUseCase(deps).execute(validInput)).rejects.toThrow(ConflictException);
      }
    });
  });
});
