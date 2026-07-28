import { Inject, Injectable } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

export interface OperatorSummary {
  id: string;
  email: string;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

@Injectable()
export class ListOperatorsUseCase {
  constructor(@Inject(USER_REPOSITORY) private readonly userRepository: UserRepository) {}

  async execute(): Promise<OperatorSummary[]> {
    const operators = await this.userRepository.listByRole(Role.OPERATOR);
    return operators.map((operator) => ({
      id: operator.id,
      email: operator.email,
      isActive: operator.isActive,
      totpEnabled: operator.totpEnabled,
      mustChangePassword: operator.mustChangePassword,
      createdAt: operator.createdAt,
      lastLoginAt: operator.lastLoginAt,
    }));
  }
}
