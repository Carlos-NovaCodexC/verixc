import { NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannelRepository } from "../domain/support-channel.repository";
import { UpdateSupportChannelUseCase } from "./update-support-channel.use-case";

const baseChannel = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: false, createdAt: new Date(), updatedAt: new Date() };

describe("UpdateSupportChannelUseCase", () => {
  it("lanza NotFoundException si el canal no existe", async () => {
    const repository = { findById: jest.fn().mockResolvedValue(null) } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    await expect(useCase.execute({ id: "no-existe", handle: undefined, isActive: undefined, actorUserId: "admin-1" })).rejects.toThrow(NotFoundException);
  });

  it("con isActive:true, llama a repository.activate (desactiva a los demás atómicamente)", async () => {
    const repository = {
      findById: jest.fn().mockResolvedValue(baseChannel),
      activate: jest.fn().mockResolvedValue({ ...baseChannel, isActive: true }),
    } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ id: "c1", handle: undefined, isActive: true, actorUserId: "admin-1" });

    expect(result.isActive).toBe(true);
    expect(repository.activate).toHaveBeenCalledWith("c1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "SUPPORT_CHANNEL_UPDATED" }));
  });

  it("con isActive:false, llama a repository.deactivate (sin exigir reemplazo)", async () => {
    const repository = {
      findById: jest.fn().mockResolvedValue({ ...baseChannel, isActive: true }),
      deactivate: jest.fn().mockResolvedValue({ ...baseChannel, isActive: false }),
    } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ id: "c1", handle: undefined, isActive: false, actorUserId: "admin-1" });

    expect(result.isActive).toBe(false);
    expect(repository.deactivate).toHaveBeenCalledWith("c1");
  });

  it("con handle nuevo, llama a repository.updateHandle", async () => {
    const repository = {
      findById: jest.fn().mockResolvedValue(baseChannel),
      updateHandle: jest.fn().mockResolvedValue({ ...baseChannel, handle: "50699998888" }),
    } as unknown as SupportChannelRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateSupportChannelUseCase(repository, recordAuditEvent);

    const result = await useCase.execute({ id: "c1", handle: "50699998888", isActive: undefined, actorUserId: "admin-1" });

    expect(result.handle).toBe("50699998888");
    expect(repository.updateHandle).toHaveBeenCalledWith("c1", "50699998888");
  });
});
