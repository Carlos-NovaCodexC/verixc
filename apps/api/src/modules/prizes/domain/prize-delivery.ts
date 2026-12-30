import type { Prisma } from "@prisma/client";

export interface PrizeDelivery {
  id: string;
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  registeredByUserId: string;
  verifiedOnChain: boolean;
  verifiedBlockNumber: bigint | null;
  verifiedAmount: Prisma.Decimal | null;
  verifiedTokenContract: string | null;
  createdAt: Date;
}

export interface NewPrizeDelivery {
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  registeredByUserId: string;
  verifiedBlockNumber: bigint;
  verifiedAmount: string;
  verifiedTokenContract: string;
}
