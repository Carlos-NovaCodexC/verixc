import { NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { DeleteSupportChannelUseCase } from "./delete-support-channel.use-case";

describe("DeleteSupportChannelUseCase", () => {
  it("lanza NotFoundException si el canal no existe", async () => {
    const repository = { findById: jest.fn().mockResolvedValue(null), delete: jest.fn() } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteSupportChannelUseCase(repository, recordAuditEvent);

    await expect(useCase.execute("no-existe", "admin-1")).rejects.toThrow(NotFoundException);
  });

  it("elimina el canal y audita SUPPORT_CHANNEL_DELETED", async () => {
    const channel = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: false, createdAt: new Date(), updatedAt: new Date() };
    const repository = { findById: jest.fn().mockResolvedValue(channel), delete: jest.fn().mockResolvedValue(undefined) } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteSupportChannelUseCase(repository, recordAuditEvent);

    await useCase.execute("c1", "admin-1");

    expect(repository.delete).toHaveBeenCalledWith("c1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "SUPPORT_CHANNEL_DELETED", entityId: "c1" }));
  });
});
