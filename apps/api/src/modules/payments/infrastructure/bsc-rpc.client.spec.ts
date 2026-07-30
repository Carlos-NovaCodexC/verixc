import Decimal from "decimal.js";
import { ServiceUnavailableException } from "@nestjs/common";
import { BscRpcClient } from "./bsc-rpc.client";
import { BscProviderClient, RawTransferLookup } from "./bsc-provider.client";

function makeProvider(result: RawTransferLookup | Error): BscProviderClient {
  return {
    getTransfer: jest.fn().mockImplementation(() => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))),
  };
}

const CONFIRMED: RawTransferLookup = {
  found: true,
  blockIsFinal: true,
  blockNumber: 100n,
  to: "0xWallet0000000000000000000000000000000",
  tokenContract: "0xToken00000000000000000000000000000000",
  amount: new Decimal("10"),
};

describe("BscRpcClient", () => {
  it("devuelve confirmed cuando ambos proveedores coinciden", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider({ ...CONFIRMED }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result).toEqual({
      kind: "confirmed",
      blockNumber: 100n,
      to: CONFIRMED.to,
      tokenContract: CONFIRMED.tokenContract,
      amount: CONFIRMED.amount,
    });
  });

  it("hace failover a Chainstack cuando Ankr falla", async () => {
    const client = new BscRpcClient(makeProvider(new Error("timeout")), makeProvider(CONFIRMED));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("confirmed");
  });

  it("hace failover a Ankr cuando Chainstack falla", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider(new Error("timeout")));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("confirmed");
  });

  it("lanza ServiceUnavailableException cuando ambos proveedores fallan", async () => {
    const client = new BscRpcClient(makeProvider(new Error("timeout")), makeProvider(new Error("timeout")));
    await expect(client.getConfirmedTransfer("0xhash")).rejects.toThrow(ServiceUnavailableException);
  });

  it("devuelve anomaly cuando ambos responden pero el monto difiere", async () => {
    const client = new BscRpcClient(
      makeProvider(CONFIRMED),
      makeProvider({ ...CONFIRMED, amount: new Decimal("999") }),
    );
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("anomaly");
  });

  it("devuelve anomaly cuando uno encuentra la tx y el otro no", async () => {
    const client = new BscRpcClient(makeProvider(CONFIRMED), makeProvider({ found: false }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result.kind).toBe("anomaly");
  });

  it("devuelve not-found cuando ambos coinciden en que no existe", async () => {
    const client = new BscRpcClient(makeProvider({ found: false }), makeProvider({ found: false }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result).toEqual({ kind: "not-found" });
  });

  it("devuelve pending-finality cuando ambos coinciden en que el bloque no es final", async () => {
    const pending: RawTransferLookup = { found: true, blockIsFinal: false, blockNumber: 50n };
    const client = new BscRpcClient(makeProvider(pending), makeProvider({ ...pending }));
    const result = await client.getConfirmedTransfer("0xhash");
    expect(result).toEqual({ kind: "pending-finality" });
  });
});
