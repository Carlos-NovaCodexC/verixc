import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Role } from "@verixc/shared";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewUser, UpdatableUserFields, User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * Maps Role enum from @verixc/shared to Prisma Role string type.
   * Both enums have identical values (SUPER_ADMIN, OPERATOR),
   * so the cast is type-safe and explicit.
   */
  private mapRole(role: Role): 'SUPER_ADMIN' | 'OPERATOR' {
    return role as 'SUPER_ADMIN' | 'OPERATOR';
  }

  async create(input: NewUser): Promise<User> {
    return this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash,
        role: this.mapRole(input.role),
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
    return this.prisma.user.findMany({ where: { role: this.mapRole(role) } }) as Promise<User[]>;
  }

  async update(id: string, patch: Partial<UpdatableUserFields>): Promise<User> {
    const data: Prisma.UserUpdateInput = patch;
    return this.prisma.user.update({ where: { id }, data }) as Promise<User>;
  }
}
