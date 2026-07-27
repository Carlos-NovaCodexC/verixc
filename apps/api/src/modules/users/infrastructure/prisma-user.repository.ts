import { Inject, Injectable } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewUser, UpdatableUserFields, User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewUser): Promise<User> {
    return this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role as any,
        mustChangePassword: input.mustChangePassword ?? false,
      },
    }) as Promise<User>;
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } }) as Promise<User | null>;
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } }) as Promise<User | null>;
  }

  async listByRole(role: Role): Promise<User[]> {
    return this.prisma.user.findMany({ where: { role: role as any } }) as Promise<User[]>;
  }

  async update(id: string, patch: Partial<UpdatableUserFields>): Promise<User> {
    return this.prisma.user.update({ where: { id }, data: patch as any }) as Promise<User>;
  }
}
