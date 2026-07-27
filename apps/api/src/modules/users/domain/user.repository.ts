import { Role } from "@verixc/shared";
import { NewUser, UpdatableUserFields, User } from "./user";

export const USER_REPOSITORY = Symbol("UserRepository");

export interface UserRepository {
  create(input: NewUser): Promise<User>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  listByRole(role: Role): Promise<User[]>;
  update(id: string, patch: Partial<UpdatableUserFields>): Promise<User>;
}
