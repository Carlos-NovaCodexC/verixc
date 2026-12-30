import { BadRequestException } from "@nestjs/common";
import { AuditLogRepository } from "../domain/audit-log.repository";
import { ListAuditLogUseCase } from "./list-audit-log.use-case";

const repo = () => ({ list: jest.fn().mockResolvedValue([]) }) as unknown as jest.Mocked<AuditLogRepository>;

describe("ListAuditLogUseCase", () => {
  it("usa 50 por defecto y nunca más de 200", async () => {
    const r = repo();
    const useCase = new ListAuditLogUseCase(r);
    await useCase.execute({});
    await useCase.execute({ limit: 99999 });
    await useCase.execute({ limit: -3 });
    expect(r.list.mock.calls.map((c) => c[0].limit)).toEqual([50, 200, 1]);
  });

  it("pasa la fecha de paginación y el filtro de acción; rechaza fechas inválidas", async () => {
    const r = repo();
    const useCase = new ListAuditLogUseCase(r);
    await useCase.execute({ before: "2026-12-30T10:00:00Z", action: " PAYMENT_AUTO_APPROVED " });
    expect(r.list).toHaveBeenCalledWith({ limit: 50, before: new Date("2026-12-30T10:00:00Z"), action: "PAYMENT_AUTO_APPROVED" });
    await expect(useCase.execute({ before: "nope" })).rejects.toThrow(BadRequestException);
  });
});
