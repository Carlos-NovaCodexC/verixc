import { Inject, Injectable } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { generateTemporaryPassword } from "../../../shared/security/generate-temporary-password";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { validateEmail } from "../domain/user";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

export interface CreateOperatorInput {
  email: string;
}

export interface CreateOperatorResult {
  operatorId: string;
  temporaryPassword: string;
}

@Injectable()
export class CreateOperatorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateOperatorInput, actorUserId: string): Promise<CreateOperatorResult> {
    validateEmail(input.email);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.passwordHasher.hash(temporaryPassword);

    const operator = await this.userRepository.create({
      email: input.email,
      passwordHash,
      role: Role.OPERATOR,
      mustChangePassword: true,
    });

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "USER_CREATED",
      entityType: "User",
      entityId: operator.id,
    });

    return { operatorId: operator.id, temporaryPassword };
  }
}
