import { RecentWinner } from "./recent-winner";

export const RECENT_WINNERS_REPOSITORY = Symbol("RecentWinnersRepository");

export interface RecentWinnersRepository {
  listRecent(limit: number): Promise<RecentWinner[]>;
}
