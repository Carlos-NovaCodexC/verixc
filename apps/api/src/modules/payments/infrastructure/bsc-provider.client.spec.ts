import { ethers } from "ethers";
import { EthersBscProviderClient, ExpectedTransferCriteria } from "./bsc-provider.client";

const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");
const TX_HASH = "0xabc0000000000000000000000000000000000000000000000000000000000abc";
const TOKEN_CONTRACT = "0x55d398326f99059fF775485246999027B3197955";
const TO_ADDRESS = "0x1234567890123456789012345678901234567890";

const CRITERIA: ExpectedTransferCriteria = { to: TO_ADDRESS, tokenContract: TOKEN_CONTRACT };

function topicFromAddress(address: string): string {
  return "0x" + "0".repeat(24) + address.slice(2).toLowerCase();
}

// Direcciones falsas de longitud válida (20 bytes) para logs que SÍ pasan
// por ethers.getAddress() en el código bajo prueba — a diferencia de otros
// tests del proyecto que usan strings tipo "0xWallet..." como simples
// identificadores de comparación, este archivo decodifica direcciones reales.
function fakeAddress(suffix: string): string {
  return "0x" + suffix.padStart(40, "0");
}

function transferLog(overrides: { address?: string; to?: string; amountWei?: bigint } = {}) {
  return {
    address: overrides.address ?? TOKEN_CONTRACT,
    topics: [
      TRANSFER_TOPIC,
      topicFromAddress("0xSender0000000000000000000000000000"),
      topicFromAddress(overrides.to ?? TO_ADDRESS),
    ],
    data: ethers.toBeHex(overrides.amountWei ?? 5_000_000_000_000_000_000n, 32),
  };
}

function makeReceipt(overrides: Partial<{ blockNumber: number; logs: unknown[] }> = {}) {
  return {
    blockNumber: 1000,
    logs: [transferLog()],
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
    expect(await client.getTransfer(TX_HASH, CRITERIA)).toEqual({ found: false });
  });

  it("devuelve found=false cuando la transacción no emitió un evento Transfer", async () => {
    const provider = makeMockProvider({ receipt: makeReceipt({ logs: [] }) });
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH, CRITERIA)).toEqual({ found: false });
  });

  it("devuelve blockIsFinal=false cuando el bloque de la tx aún no es final", async () => {
    const provider = makeMockProvider({ finalizedBlockNumber: 999 }); // < 1000
    const client = new EthersBscProviderClient(provider);
    expect(await client.getTransfer(TX_HASH, CRITERIA)).toEqual({ found: true, blockIsFinal: false, blockNumber: 1000n });
  });

  it("decodifica to/tokenContract/amount y consulta decimals() cuando el bloque ya es final", async () => {
    const provider = makeMockProvider();
    const client = new EthersBscProviderClient(provider);
    const result = await client.getTransfer(TX_HASH, CRITERIA);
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
    await client.getTransfer(TX_HASH, CRITERIA);
    await client.getTransfer(TX_HASH, CRITERIA);
    expect((provider.call as jest.Mock).mock.calls.length).toBe(1);
  });

  it("selecciona el log Transfer que coincide con destino+token esperados, no el primero por posición (swap seguido del pago real)", async () => {
    const swapLog = transferLog({
      address: fakeAddress("507a"), // token distinto del swap
      to: fakeAddress("ec1"), // contrato del exchange, no la wallet receptora
      amountWei: 999_000_000_000_000_000_000n, // 999 tokens — claramente distinto, para detectar si se toma este por error
    });
    const realPaymentLog = transferLog({ address: TOKEN_CONTRACT, to: TO_ADDRESS, amountWei: 5_000_000_000_000_000_000n });
    const provider = makeMockProvider({ receipt: makeReceipt({ logs: [swapLog, realPaymentLog] }) });
    const client = new EthersBscProviderClient(provider);

    const result = await client.getTransfer(TX_HASH, CRITERIA);

    expect(result.found).toBe(true);
    if (!result.found || !result.blockIsFinal) throw new Error("se esperaba blockIsFinal=true");
    expect(result.to.toLowerCase()).toBe(TO_ADDRESS.toLowerCase());
    expect(result.tokenContract).toBe(TOKEN_CONTRACT);
    expect(result.amount.toString()).toBe("5");
  });

  it("si el log del swap aparece DESPUÉS del pago real, igual selecciona el que coincide (no confía en el orden)", async () => {
    const realPaymentLog = transferLog({ address: TOKEN_CONTRACT, to: TO_ADDRESS, amountWei: 5_000_000_000_000_000_000n });
    const swapLog = transferLog({
      address: fakeAddress("507a"),
      to: fakeAddress("ec1"),
      amountWei: 999_000_000_000_000_000_000n,
    });
    const provider = makeMockProvider({ receipt: makeReceipt({ logs: [realPaymentLog, swapLog] }) });
    const client = new EthersBscProviderClient(provider);

    const result = await client.getTransfer(TX_HASH, CRITERIA);

    expect(result.found).toBe(true);
    if (!result.found || !result.blockIsFinal) throw new Error("se esperaba blockIsFinal=true");
    expect(result.amount.toString()).toBe("5");
  });

  it("si ningún log coincide con los criterios esperados, cae al primer log (mismo comportamiento que antes de este fix)", async () => {
    const unrelatedLogA = transferLog({
      address: fakeAddress("a0"),
      to: fakeAddress("a1"),
      amountWei: 1_000_000_000_000_000_000n,
    });
    const unrelatedLogB = transferLog({
      address: fakeAddress("b0"),
      to: fakeAddress("b1"),
      amountWei: 2_000_000_000_000_000_000n,
    });
    const provider = makeMockProvider({ receipt: makeReceipt({ logs: [unrelatedLogA, unrelatedLogB] }) });
    const client = new EthersBscProviderClient(provider);

    const result = await client.getTransfer(TX_HASH, CRITERIA);

    expect(result.found).toBe(true);
    if (!result.found || !result.blockIsFinal) throw new Error("se esperaba blockIsFinal=true");
    expect(result.amount.toString()).toBe("1"); // el primer log (unrelatedLogA), no el segundo
  });
});

describe("EthersBscProviderClient.getLatestFinalizedBlock", () => {
  it("devuelve available:true con el número y hash del bloque 'finalized'", async () => {
    const provider = {
      getBlock: jest.fn().mockResolvedValue({ number: 123456, hash: "0xblockhashabc" }),
    } as unknown as ethers.Provider;
    const client = new EthersBscProviderClient(provider);

    const result = await client.getLatestFinalizedBlock();

    expect(provider.getBlock).toHaveBeenCalledWith("finalized");
    expect(result).toEqual({ available: true, blockNumber: 123456n, blockHash: "0xblockhashabc" });
  });

  it("devuelve available:false si el proveedor no puede resolver el bloque finalizado", async () => {
    const provider = {
      getBlock: jest.fn().mockResolvedValue(null),
    } as unknown as ethers.Provider;
    const client = new EthersBscProviderClient(provider);

    const result = await client.getLatestFinalizedBlock();

    expect(result).toEqual({ available: false });
  });
});
