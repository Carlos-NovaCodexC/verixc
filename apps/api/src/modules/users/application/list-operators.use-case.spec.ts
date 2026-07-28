import { Role } from "@verixc/shared";
import { User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";
import { ListOperatorsUseCase } from "./list-operators.use-case";

const operator: User = {
  id: "operator-1",
  email: "operador@verixc.local",
  passwordHash: "secret-hash",
  role: Role.OPERATOR,
  totpSecret: "secret-cipher",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ListOperatorsUseCase", () => {
  it("lista los Operadores sin exponer passwordHash ni totpSecret", async () => {
    const userRepository = { listByRole: jest.fn().mockResolvedValue([operator]) } as unknown as jest.Mocked<UserRepository>;
    const useCase = new ListOperatorsUseCase(userRepository);

    const result = await useCase.execute();

    expect(userRepository.listByRole).toHaveBeenCalledWith(Role.OPERATOR);
    expect(result).toEqual([
      {
        id: "operator-1",
        email: "operador@verixc.local",
        isActive: true,
        totpEnabled: true,
        mustChangePassword: false,
        createdAt: operator.createdAt,
        lastLoginAt: null,
      },
    ]);
    expect(result[0]).not.toHaveProperty("passwordHash");
    expect(result[0]).not.toHaveProperty("totpSecret");
  });
});
