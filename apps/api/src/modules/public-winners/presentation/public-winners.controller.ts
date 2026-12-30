import { Public } from "../../auth/presentation/public.decorator";
import { Controller, Get } from "@nestjs/common";
import { ListRecentWinnersUseCase } from "../application/list-recent-winners.use-case";

@Controller("public/winners")
@Public()
export class PublicWinnersController {
  constructor(private readonly listRecentWinners: ListRecentWinnersUseCase) {}

  @Get("recent")
  getRecent() {
    return this.listRecentWinners.execute();
  }
}
