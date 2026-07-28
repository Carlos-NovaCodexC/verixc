export type CampaignStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
export type CampaignCurrency = "USDT_BEP20" | "USDC_BEP20";

export interface Campaign {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  status: CampaignStatus;
  currency: CampaignCurrency;
  rules: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignSummary {
  id: string;
  name: string;
  status: CampaignStatus;
  currency: CampaignCurrency;
  eventCount: number;
}

export interface NewCampaign {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
}

export interface UpdatableCampaignFields {
  name: string;
  description: string;
  currency: CampaignCurrency;
  rules: string;
  status: CampaignStatus;
  imageUrl: string;
}

const VALID_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  BORRADOR: ["ACTIVA", "CANCELADA"],
  ACTIVA: ["FINALIZADA", "CANCELADA"],
  FINALIZADA: [],
  CANCELADA: [],
};

export function canTransitionCampaignStatus(from: CampaignStatus, to: CampaignStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}
