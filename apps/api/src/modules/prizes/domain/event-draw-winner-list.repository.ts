export interface EventDrawWinnerListItem {
  eventDrawWinnerId: string;
  orderId: string;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  email: string | null;
  quantity: number;
  numbers: number[];
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
}

export interface EventDrawWinnerRef {
  id: string;
  eventId: string;
  orderId: string;
}

export const EVENT_DRAW_WINNER_LIST_REPOSITORY = Symbol("EventDrawWinnerListRepository");

export interface EventDrawWinnerListRepository {
  listByEvent(eventId: string): Promise<EventDrawWinnerListItem[]>;
  findById(eventDrawWinnerId: string): Promise<EventDrawWinnerRef | null>;
}
