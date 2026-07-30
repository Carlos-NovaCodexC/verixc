import { getTokenContractAddress } from "./token-registry";

describe("getTokenContractAddress", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("devuelve la dirección de USDT mainnet verificada contra BscScan", () => {
    process.env.BSC_USDT_CONTRACT_ADDRESS_MAINNET = "0x55d398326f99059fF775485246999027B3197955";
    expect(getTokenContractAddress("USDT_BEP20", "mainnet")).toBe(
      "0x55d398326f99059fF775485246999027B3197955",
    );
  });

  it("devuelve la dirección de USDC mainnet verificada contra BscScan", () => {
    process.env.BSC_USDC_CONTRACT_ADDRESS_MAINNET = "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d";
    expect(getTokenContractAddress("USDC_BEP20", "mainnet")).toBe(
      "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    );
  });

  it("lee la variable de testnet correspondiente cuando network=testnet", () => {
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = "0xTestAddress";
    expect(getTokenContractAddress("USDT_BEP20", "testnet")).toBe("0xTestAddress");
  });

  it("lanza un error claro si la variable de entorno no está configurada", () => {
    delete process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET;
    expect(() => getTokenContractAddress("USDT_BEP20", "testnet")).toThrow(
      "falta configurar BSC_USDT_CONTRACT_ADDRESS_TESTNET",
    );
  });
});
