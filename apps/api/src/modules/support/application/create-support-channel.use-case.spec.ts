import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { CreateSupportChannelUseCase } from "./create-support-channel.use-case";

describe("CreateSupportChannelUseCase", () => {
  it("crea el canal (inactivo por defecto) y audita SUPPORT_CHANNEL_CREATED", async () => {
    const created = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: false, createdAt: new Date(), updatedAt: new Date() };
    const repository = { create: jest.fn().mockResolvedValue(created) } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CreateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ type: "WHATSAPP", handle: "50688887777", actorUserId: "admin-1" });

    expect(result).toEqual(created);
    expect(repository.create).toHaveBeenCalledWith({ type: "WHATSAPP", handle: "50688887777" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "SUPPORT_CHANNEL_CREATED", entityType: "SupportChannel", entityId: "c1",
    }));
  });
});
