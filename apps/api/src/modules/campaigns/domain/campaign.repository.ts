import { Campaign, CampaignSummary, NewCampaign, UpdatableCampaignFields } from "./campaign";

export const CAMPAIGN_REPOSITORY = Symbol("CampaignRepository");

export interface CampaignRepository {
  create(input: NewCampaign): Promise<Campaign>;
  findById(id: string): Promise<Campaign | null>;
  listWithEventCount(): Promise<CampaignSummary[]>;
  update(id: string, patch: Partial<UpdatableCampaignFields>): Promise<Campaign>;
  delete(id: string): Promise<void>;
}
