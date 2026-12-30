import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../modules/auth/presentation/public.decorator";
import { Controller, Get } from "@nestjs/common";

@SkipThrottle()
@Controller("health")
@Public()
export class HealthController {
  @Get()
  check() {
    return { status: "ok" };
  }
}
