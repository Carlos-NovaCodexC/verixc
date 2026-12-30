import Decimal from "decimal.js";
import { ServiceUnavailableException } from "@nestjs/common";
import { BscRpcClient } from "./bsc-rpc.client";
import { BscProviderClient, ExpectedTransferCriteria, RawTransferLookup } from "./bsc-provider.client";

const CRITERIA: ExpectedTransferCriteria = {
  to: "0xWallet0000000000000000000000000000000",
  tokenContract: "0xToken00000000000000000000000000000000",
};

function makeProvider(result: RawTransferLookup | Error): BscProviderClient {
  return {
    getTransfer: jest.fn().mockImplementation(() => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))),
    getLatestFinalizedBlock: jest.fn(), getBlock: jest.fn(), getTransferLogs: jest.fn(),
  };
}

const CONFIRMED: RawTransferLookup = {
  found: true,
  blockIsFinal: true,
  blockNumber: 100n,
  to: CRITERIA.to,
  tokenContract: CRITERIA.tokenContract,
  amount: new Decimal("10"),
};

describe("BscRpcClient", () => {
  it("devuelve confirmed cuando ambos proveedores coinciden", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider({ ...CONFIRMED }));
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result).toEqual({
      kind: "confirmed",
      blockNumber: 100n,
      to: CONFIRMED.to,
      tokenContract: CONFIRMED.tokenContract,
      amount: CONFIRMED.amount,
    });
  });

  it("reenvía los mismos criterios esperados a ambos proveedores", async () => {
    const ankr = makeProvider(CONFIRMED);
    const chainstack = makeProvider(CONFIRMED);
    const client = new BscRpcClient(ankr, chainstack);
    await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(ankr.getTransfer).toHaveBeenCalledWith("0xhash", CRITERIA);
    expect(chainstack.getTransfer).toHaveBeenCalledWith("0xhash", CRITERIA);
  });

  it("hace failover a Chainstack cuando Ankr falla", async () => {
    const client = new BscRpcClient(makeProvider(new Error("timeout")), makeProvider(CONFIRMED));
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result.kind).toBe("confirmed");
  });

  it("hace failover a Ankr cuando Chainstack falla", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider(new Error("timeout")));
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result.kind).toBe("confirmed");
  });

  it("lanza ServiceUnavailableException cuando ambos proveedores fallan", async () => {
    const client = new BscRpcClient(makeProvider(new Error("timeout")), makeProvider(new Error("timeout")));
    await expect(client.getConfirmedTransfer("0xhash", CRITERIA)).rejects.toThrow(ServiceUnavailableException);
  });

  it("devuelve anomaly cuando ambos responden pero el monto difiere", async () => {
    const client = new BscRpcClient(
      makeProvider(CONFIRMED),
      makeProvider({ ...CONFIRMED, amount: new Decimal("999") }),
    );
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result.kind).toBe("anomaly");
  });

  it("devuelve anomaly cuando uno encuentra la tx y el otro no", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider({ found: false }));
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result.kind).toBe("anomaly");
  });

  it("devuelve not-found cuando ambos coinciden en que no existe", async () => {
    const client = new BscRpcClient(makeProvider({ found: false }), makeProvider({ found: false }));
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result).toEqual({ kind: "not-found" });
  });

  it("devuelve pending-finality cuando ambos coinciden en que el bloque no es final", async () => {
    const pending: RawTransferLookup = { found: true, blockIsFinal: false, blockNumber: 50n };
    const client = new BscRpcClient(makeProvider(pending), makeProvider({ ...pending }));
    const result = await client.getConfirmedTransfer("0xhash", CRITERIA);
    expect(result).toEqual({ kind: "pending-finality" });
  });
});

function makeBlockProvider(overrides: Partial<jest.Mocked<BscProviderClient>> = {}): jest.Mocked<BscProviderClient> {
  return { getTransfer: jest.fn(), getLatestFinalizedBlock: jest.fn(), getBlock: jest.fn(), getTransferLogs: jest.fn(), ...overrides };
}

describe("BscRpcClient.getLatestFinalizedBlockCrossChecked", () => {
  it("devuelve confirmed cuando Ankr y Chainstack coinciden", async () => {
    const ankr = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const chainstack = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "confirmed", blockNumber: 100n, blockHash: "0xabc" });
  });

  it("devuelve anomaly cuando Ankr y Chainstack difieren en el bloque", async () => {
    const ankr = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const chainstack = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 99n, blockHash: "0xdef" }) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result.kind).toBe("anomaly");
  });

  it("devuelve confirmed usando el único proveedor disponible si el otro falla", async () => {
    const ankr = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 100n, blockHash: "0xabc" }) });
    const chainstack = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockRejectedValue(new Error("timeout")) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "confirmed", blockNumber: 100n, blockHash: "0xabc" });
  });

  it("devuelve unavailable si ambos proveedores fallan", async () => {
    const ankr = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockRejectedValue(new Error("timeout")) });
    const chainstack = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockRejectedValue(new Error("timeout")) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "unavailable" });
  });

  it("devuelve unavailable si ambos proveedores responden available:false", async () => {
    const ankr = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: false }) });
    const chainstack = makeBlockProvider({ getLatestFinalizedBlock: jest.fn().mockResolvedValue({ available: false }) });
    const client = new BscRpcClient(ankr, chainstack);

    const result = await client.getLatestFinalizedBlockCrossChecked();

    expect(result).toEqual({ kind: "unavailable" });
  });
});
