import { SupportChannelRepository } from "../domain/support-channel.repository";
import { ListActiveSupportChannelsUseCase } from "./list-active-support-channels.use-case";

describe("ListActiveSupportChannelsUseCase", () => {
  it("devuelve un arreglo vacío si no hay ningún canal activo", async () => {
    const repository = { listActive: jest.fn().mockResolvedValue([]) } as unknown as SupportChannelRepository;
    const useCase = new ListActiveSupportChannelsUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual([]);
  });

  it("devuelve type/handle/link de cada canal activo cuando hay varios simultáneamente", async () => {
    const active = [
      { id: "c1", type: "WHATSAPP" as const, handle: "50688887777", isActive: true, createdAt: new Date(), updatedAt: new Date() },
      { id: "c2", type: "TELEGRAM" as const, handle: "verixc_soporte", isActive: true, createdAt: new Date(), updatedAt: new Date() },
    ];
    const repository = { listActive: jest.fn().mockResolvedValue(active) } as unknown as SupportChannelRepository;
    const useCase = new ListActiveSupportChannelsUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual([
      { type: "WHATSAPP", handle: "50688887777", link: "https://wa.me/50688887777" },
      { type: "TELEGRAM", handle: "verixc_soporte", link: "https://t.me/verixc_soporte" },
    ]);
  });
});
