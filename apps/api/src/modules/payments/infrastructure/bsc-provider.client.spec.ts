import { ethers } from "ethers";
import { EthersBscProviderClient } from "./bsc-provider.client";

const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");
const TX_HASH = "0xabc0000000000000000000000000000000000000000000000000000000000abc";
const TOKEN_CONTRACT = "0x55d398326f99059fF775485246999027B3197955";
const TO_ADDRESS = "0x1234567890123456789012345678901234567890";

function topicFromAddress(address: string): string {
  return "0x" + "0".repeat(24) + address.slice(2).toLowerCase();
}

function makeReceipt(overrides: Partial<{ blockNumber: number; logs: unknown[] }> = {}) {
  return {
    blockNumber: 1000,
    logs: [
      {
        address: TOKEN_CONTRACT,
        topics: [TRANSFER_TOPIC, topicFromAddress("0xSender0000000000000000000000000000"), topicFromAddress(TO_ADDRESS)],
        data: ethers.toBeHex(5_000_000_000_000_000_000n, 32), // 5 tokens, 18 decimales
      },
    ],
    ...overrides,
  };
}

function makeMockProvider(overrides: {
  receipt?: ReturnType<typeof makeReceipt> | null;
  finalizedBlockNumber?: number | null;
  decimalsHexReturn?: string;
} = {}) {
  const receipt = "receipt" in overrides ? overrides.receipt : makeReceipt();
  const finalizedBlockNumber = "finalizedBlockNumber" in overrides ? overrides.finalizedBlockNumber : 2000;
  const decimalsHexReturn = overrides.decimalsHexReturn ?? ethers.toBeHex(18, 32);

  return {
    getTransactionReceipt: jest.fn().mockResolvedValue(receipt),
    getBlock: jest.fn().mockResolvedValue(finalizedBlockNumber === null ? null : { number: finalizedBlockNumber }),
    call: jest.fn().mockResolvedValue(decimalsHexReturn),
  } as unknown as ethers.Provider;
}

describe("EthersBscProviderClient", () => {
  it("devuelve found=false cuando la transacción no existe", async () => {
    const provider = makeMockProvider({ receipt: null });
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH)).toEqual({ found: false });
  });

  it("devuelve found=false cuando la transacción no emitió un evento Transfer", async () => {
    const provider = makeMockProvider({ receipt: makeReceipt({ logs: [] }) });
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH)).toEqual({ found: false });
  });

  it("devuelve blockIsFinal=false cuando el bloque de la tx aún no es final", async () => {
    const provider = makeMockProvider({ finalizedBlockNumber: 999 }); // < 1000
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH)).toEqual({ found: true, blockIsFinal: false, blockNumber: 1000n });
  });

  it("decodifica to/tokenContract/amount y consulta decimals() cuando el bloque ya es final", async () => {
    const provider = makeMockProvider();
    const client = new EthersBscProviderClient(provider);
    const result = await client.getTransfer(TX_HASH);
    expect(result.found).toBe(true);
    if (!result.found || !result.blockIsFinal) throw new Error("se esperaba blockIsFinal=true");
    expect(result.blockNumber).toBe(1000n);
    expect(result.to.toLowerCase()).toBe(TO_ADDRESS.toLowerCase());
    expect(result.tokenContract).toBe(TOKEN_CONTRACT);
    expect(result.amount.toString()).toBe("5");
  });

  it("cachea el resultado de decimals() — solo una llamada RPC para dos consultas del mismo contrato", async () => {
    const provider = makeMockProvider();
    const client = new EthersBscProviderClient(provider);
    await client.getTransfer(TX_HASH);
    await client.getTransfer(TX_HASH);
    expect((provider.call as jest.Mock).mock.calls.length).toBe(1);
  });
});
