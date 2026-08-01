import { NewSupportChannel, SupportChannel } from "./support-channel";

export const SUPPORT_CHANNEL_REPOSITORY = Symbol("SupportChannelRepository");

export interface SupportChannelRepository {
  create(input: NewSupportChannel): Promise<SupportChannel>;
  findById(id: string): Promise<SupportChannel | null>;
  list(): Promise<SupportChannel[]>;
  updateHandle(id: string, handle: string): Promise<SupportChannel>;
  activate(id: string): Promise<SupportChannel>;
  deactivate(id: string): Promise<SupportChannel>;
  delete(id: string): Promise<void>;
  listActive(): Promise<SupportChannel[]>;
}
