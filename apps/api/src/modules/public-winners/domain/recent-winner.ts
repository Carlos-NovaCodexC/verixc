export interface RecentWinner {
  eventDrawWinnerId: string;
  campaignId: string;
  campaignName: string;
  eventId: string;
  eventName: string;
  prizeDescription: string;
  publicName: string;
  numbers: number[];
  createdAt: Date;
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: Date } | null;
}
