import { ConflictException, NotFoundException } from "@nestjs/common";
import { PostponementRuleError } from "../domain/postponement";
import { RequestPostponementRefundUseCase } from "./request-postponement-refund.use-case";

function setup() {
  const repository = { requestRefund: jest.fn().mockResolvedValue({ orderId: "o1", eventId: "e1" }), postpone: jest.fn(), listByEvent: jest.fn() };
  const audit = { execute: jest.fn() };
  return { useCase: new RequestPostponementRefundUseCase(repository as never, audit as never), repository, audit };
}

describe("RequestPostponementRefundUseCase", () => {
  it("pide la devolución y la deja en la auditoría", async () => {
    const { useCase, audit } = setup();
    await useCase.execute("tok", "1.1.1.1", "ua");
    expect(audit.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "ORDER_REFUND_REQUESTED_POSTPONEMENT", entityId: "o1", ip: "1.1.1.1" }));
  });
  it("404 si el token no existe", async () => {
    const { useCase, repository } = setup();
    repository.requestRefund.mockResolvedValue(null);
    await expect(useCase.execute("x", null, null)).rejects.toThrow(NotFoundException);
  });
  it("409 si las reglas no lo permiten", async () => {
    const { useCase, repository, audit } = setup();
    repository.requestRefund.mockRejectedValue(new PostponementRuleError("conflict", "no"));
    await expect(useCase.execute("x", null, null)).rejects.toThrow(ConflictException);
    expect(audit.execute).not.toHaveBeenCalled();
  });
});
