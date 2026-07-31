import { EventReceivingWallet, NewEventReceivingWallet } from "./event-receiving-wallet";

export const EVENT_RECEIVING_WALLET_REPOSITORY = Symbol("EventReceivingWalletRepository");

export interface EventReceivingWalletRepository {
  listByEvent(eventId: string): Promise<EventReceivingWallet[]>;
  findById(id: string): Promise<EventReceivingWallet | null>;
  addAndActivate(input: NewEventReceivingWallet): Promise<EventReceivingWallet>;
  activateExisting(id: string, eventId: string): Promise<EventReceivingWallet | null>;
  updateLabel(id: string, label: string | null): Promise<EventReceivingWallet>;
}
