import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { PostponementRuleError } from "../domain/postponement";
import { PostponeEventUseCase } from "./postpone-event.use-case";

function setup() {
  const event = { id: "e1", campaignId: "c1" };
  const eventRepository = { findById: jest.fn().mockResolvedValue(event) };
  const postponed = { id: "p1", eventId: "e1", previousDate: new Date("2027-01-10T20:00:00Z"), newDate: new Date("2027-01-17T20:00:00Z"), reason: "Motivo claro", actorUserId: "u1", createdAt: new Date() };
  const repository = { postpone: jest.fn().mockResolvedValue(postponed), listByEvent: jest.fn(), requestRefund: jest.fn() };
  const audit = { execute: jest.fn() };
  const useCase = new PostponeEventUseCase(eventRepository as never, repository as never, audit as never);
  return { useCase, eventRepository, repository, audit, postponed };
}
const input = { newDate: new Date("2027-01-17T20:00:00Z"), reason: "Motivo claro" };

describe("PostponeEventUseCase", () => {
  it("pospone y deja constancia en la auditoría interna con fecha anterior, nueva y motivo", async () => {
    const { useCase, repository, audit } = setup();
    await useCase.execute("c1", "e1", input, "u1");
    expect(repository.postpone).toHaveBeenCalledWith(expect.objectContaining({ eventId: "e1", reason: "Motivo claro", actorUserId: "u1" }));
    expect(audit.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_POSTPONED", actorUserId: "u1", entityId: "e1",
      metadata: expect.objectContaining({ previousDate: "2027-01-10T20:00:00.000Z", newDate: "2027-01-17T20:00:00.000Z", reason: "Motivo claro" }),
    }));
  });
  it("404 si el evento no es de esa campaña", async () => {
    const { useCase, eventRepository, repository } = setup();
    eventRepository.findById.mockResolvedValue({ id: "e1", campaignId: "otra" });
    await expect(useCase.execute("c1", "e1", input, "u1")).rejects.toThrow(NotFoundException);
    expect(repository.postpone).not.toHaveBeenCalled();
  });
  it("traduce las reglas: dato inválido -> 400, estado que no lo permite -> 409 (y no audita)", async () => {
    const { useCase, repository, audit } = setup();
    repository.postpone.mockRejectedValueOnce(new PostponementRuleError("invalid", "x"));
    await expect(useCase.execute("c1", "e1", input, "u1")).rejects.toThrow(BadRequestException);
    repository.postpone.mockRejectedValueOnce(new PostponementRuleError("conflict", "y"));
    await expect(useCase.execute("c1", "e1", input, "u1")).rejects.toThrow(ConflictException);
    expect(audit.execute).not.toHaveBeenCalled();
  });
});
