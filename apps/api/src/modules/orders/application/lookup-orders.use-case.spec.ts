import { BadRequestException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderRepository } from "../domain/order.repository";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";
import { LookupOrdersUseCase } from "./lookup-orders.use-case";

function setup(captcha = true) {
  const orderRepository = { findByContact: jest.fn().mockResolvedValue([{ eventName: "E1" }]) } as unknown as jest.Mocked<OrderRepository>;
  const turnstile = { verify: jest.fn().mockResolvedValue(captcha) } as unknown as TurnstileVerificationService;
  const audit = { execute: jest.fn() } as unknown as jest.Mocked<RecordAuditEventUseCase>;
  return { useCase: new LookupOrdersUseCase(orderRepository, turnstile, audit), orderRepository, turnstile, audit };
}
const input = { whatsapp: "+57 300 000 0000", captchaToken: "ok", ip: "1.1.1.1", userAgent: "t" };

describe("LookupOrdersUseCase", () => {
  it("normaliza el WhatsApp a solo dígitos y devuelve las órdenes (sin pedir hash)", async () => {
    const { useCase, orderRepository } = setup();
    expect(await useCase.execute(input)).toEqual([{ eventName: "E1" }]);
    expect(orderRepository.findByContact).toHaveBeenCalledWith("573000000000");
  });

  it.each([["WhatsApp muy corto", { whatsapp: "123" }], ["WhatsApp demasiado largo", { whatsapp: "1".repeat(16) }]])(
    "rechaza %s sin consultar la base", async (_l, patch) => {
      const { useCase, orderRepository } = setup();
      await expect(useCase.execute({ ...input, ...patch })).rejects.toThrow(BadRequestException);
      expect(orderRepository.findByContact).not.toHaveBeenCalled();
    },
  );

  it("CAPTCHA inválido: rechaza sin consultar", async () => {
    const { useCase, orderRepository } = setup(false);
    await expect(useCase.execute(input)).rejects.toThrow("CAPTCHA inválido");
    expect(orderRepository.findByContact).not.toHaveBeenCalled();
  });

  it("audita la consulta sin guardar el WhatsApp ni el hash", async () => {
    const { useCase, audit } = setup();
    await useCase.execute(input);
    const call = audit.execute.mock.calls[0][0];
    expect(call.action).toBe("ORDER_LOOKUP");
    expect(JSON.stringify(call)).not.toContain("3000000000");
  });
});
