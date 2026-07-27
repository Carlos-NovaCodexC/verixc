import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { Role } from "@verixc/shared";

export interface AuthenticatedUser {
  id: string;
  role: Role;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthenticatedUser => {
  return ctx.switchToHttp().getRequest().user;
});
