import { BadRequestException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderRepository } from "../domain/order.repository";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";
import { LookupOrdersUseCase } from "./lookup-orders.use-case";

function setup(captcha = true) {
  const orderRepository = { findByContactAndHashTail: jest.fn().mockResolvedValue([{ accessToken: "t1" }]) } as unknown as jest.Mocked<OrderRepository>;
  const turnstile = { verify: jest.fn().mockResolvedValue(captcha) } as unknown as TurnstileVerificationService;
  const audit = { execute: jest.fn() } as unknown as jest.Mocked<RecordAuditEventUseCase>;
  return { useCase: new LookupOrdersUseCase(orderRepository, turnstile, audit), orderRepository, turnstile, audit };
}
const input = { whatsapp: "+57 300 000 0000", hashTail: "7BE410", captchaToken: "ok", ip: "1.1.1.1", userAgent: "t" };

describe("LookupOrdersUseCase", () => {
  it("normaliza el WhatsApp a solo dígitos y el final del hash a minúsculas, y devuelve las órdenes", async () => {
    const { useCase, orderRepository } = setup();
    expect(await useCase.execute(input)).toEqual([{ accessToken: "t1" }]);
    expect(orderRepository.findByContactAndHashTail).toHaveBeenCalledWith("573000000000", "7be410");
  });

  it.each([["WhatsApp muy corto", { whatsapp: "123" }], ["final de hash inválido", { hashTail: "xyz123" }], ["final de hash de otro largo", { hashTail: "7be41" }]])(
    "rechaza %s sin consultar la base", async (_l, patch) => {
      const { useCase, orderRepository } = setup();
      await expect(useCase.execute({ ...input, ...patch })).rejects.toThrow(BadRequestException);
      expect(orderRepository.findByContactAndHashTail).not.toHaveBeenCalled();
    },
  );

  it("CAPTCHA inválido: rechaza sin consultar", async () => {
    const { useCase, orderRepository } = setup(false);
    await expect(useCase.execute(input)).rejects.toThrow("CAPTCHA inválido");
    expect(orderRepository.findByContactAndHashTail).not.toHaveBeenCalled();
  });

  it("audita la consulta sin guardar el WhatsApp ni el hash", async () => {
    const { useCase, audit } = setup();
    await useCase.execute(input);
    const call = audit.execute.mock.calls[0][0];
    expect(call.action).toBe("ORDER_LOOKUP");
    expect(JSON.stringify(call)).not.toContain("3000000000");
    expect(JSON.stringify(call)).not.toContain("7be410");
  });
});
