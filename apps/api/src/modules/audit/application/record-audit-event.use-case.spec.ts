import { AuditLogRepository } from "../domain/audit-log.repository";
import { RecordAuditEventUseCase } from "./record-audit-event.use-case";

describe("RecordAuditEventUseCase", () => {
  it("delega el registro al repositorio", async () => {
    const repository: jest.Mocked<AuditLogRepository> = {
      record: jest.fn().mockResolvedValue(undefined),
      findByEntity: jest.fn(), list: jest.fn(),
    };
    const useCase = new RecordAuditEventUseCase(repository);

    await useCase.execute({
      actorUserId: "user-1",
      action: "LOGIN_SUCCESS",
      entityType: "User",
      entityId: "user-1",
    });

    expect(repository.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "LOGIN_SUCCESS" }),
    );
  });
});
