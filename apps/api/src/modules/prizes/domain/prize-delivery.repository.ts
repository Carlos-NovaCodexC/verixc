import { NewPrizeDelivery, PrizeDelivery } from "./prize-delivery";

export const PRIZE_DELIVERY_REPOSITORY = Symbol("PrizeDeliveryRepository");

export interface PrizeDeliveryRepository {
  findByEventDrawWinnerId(eventDrawWinnerId: string): Promise<PrizeDelivery | null>;
  findByTxHash(deliveryTxHash: string): Promise<PrizeDelivery | null>;
  create(input: NewPrizeDelivery): Promise<PrizeDelivery>;
}
