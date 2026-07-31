export interface PrizeDelivery {
  id: string;
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  registeredByUserId: string;
  createdAt: Date;
}

export interface NewPrizeDelivery {
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  registeredByUserId: string;
}
