import { SupportChannelRepository } from "../domain/support-channel.repository";
import { GetActiveSupportChannelUseCase } from "./get-active-support-channel.use-case";

describe("GetActiveSupportChannelUseCase", () => {
  it("devuelve null si no hay ningún canal activo", async () => {
    const repository = { findActive: jest.fn().mockResolvedValue(null) } as unknown as SupportChannelRepository;
    const useCase = new GetActiveSupportChannelUseCase(repository);

    const result = await useCase.execute();

    expect(result).toBeNull();
  });

  it("devuelve type/handle/link del canal activo", async () => {
    const active = { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: true, createdAt: new Date(), updatedAt: new Date() };
    const repository = { findActive: jest.fn().mockResolvedValue(active) } as unknown as SupportChannelRepository;
    const useCase = new GetActiveSupportChannelUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual({ type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" });
  });
});
