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
}

export interface ReceivingWalletForAudit {
  address: string;
  label: string | null;
  isActive: boolean;
  createdAt: Date;
  deactivatedAt: Date | null;
}
