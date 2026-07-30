import { Event, NewEvent, UpdatableEventFields } from "./event";

export const EVENT_REPOSITORY = Symbol("EventRepository");

export interface EventRepository {
  create(input: NewEvent): Promise<Event>;
  findById(id: string): Promise<Event | null>;
  listByCampaign(campaignId: string): Promise<Event[]>;
  update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event>;
  updateReceivingWalletAddress(id: string, address: string): Promise<Event>;
  findDueForBlockchainDraw(now: Date): Promise<Event[]>;
  delete(id: string): Promise<void>;
}
