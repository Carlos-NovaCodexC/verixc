export interface EventForAudit {
  id: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: Date;
  salesCutoffMinutes: number;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  currency: string;
  numberPrice: number;
  digitCount: number;
  drawRuleVersion: number;
}

export interface AuditParticipant {
  publicName: string;
  numbers: number[];
}

export interface DrawResultForAudit {
  method: "BLOCKCHAIN" | "LOTTERY";
  status: "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";
  winningNumber: string | null;
  blockNumber: string | null;
  blockHash: string | null;
  sha256Hash: string | null;
  lotteryName: string | null;
  officialUrl: string | null;
  screenshotUrl: string | null;
  // Regla A+B: datos para recalcular el resultado a mano (null en sorteos anteriores).
  winnerIndex: number | null;
  soldNumbersCount: number | null;
  blockTimestamp: Date | null;
  blockFinalized: boolean | null;
  crossChecked: boolean | null;
}

export interface FreezeForAudit {
  frozenAt: Date;
  freezeAt: Date;
  closeAt: Date;
  numbers: number[];
  numbersSha256: string;
  approvedOrdersCount: number;
  excludedOrdersCount: number;
  lateFreeze: boolean;
}

export interface WinnerForAudit {
  eventDrawWinnerId: string;
  publicName: string;
  numbers: number[];
  quantity: number;
}

export interface PrizeDeliveryForAudit {
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  verifiedOnChain: boolean;
  verifiedBlockNumber: string | null;
  verifiedAmount: string | null;
}

export interface ReceivingWalletForAudit {
  address: string;
  label: string | null;
  isActive: boolean;
  createdAt: Date;
  deactivatedAt: Date | null;
}
