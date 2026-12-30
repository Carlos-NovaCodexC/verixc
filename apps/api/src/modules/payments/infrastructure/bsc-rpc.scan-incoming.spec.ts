import Decimal from "decimal.js";
import { BscProviderClient, IncomingTransferLog } from "./bsc-provider.client";
import { BscRpcClient } from "./bsc-rpc.client";

const TOKEN = "0x55d398326f99059fF775485246999027B3197955";
const WALLET = "0x1111111111111111111111111111111111111111";
const log = (over: Partial<IncomingTransferLog> = {}): IncomingTransferLog => ({
  txHash: "0x" + "a".repeat(64), logIndex: 3, tokenContract: TOKEN, from: "0x2222222222222222222222222222222222222222",
  to: WALLET, amount: new Decimal("4.0001"), blockNumber: 1005n, ...over,
});

function provider(finalized: bigint | null, logs: IncomingTransferLog[] | Error): BscProviderClient & { getTransferLogs: jest.Mock; getLatestFinalizedBlock: jest.Mock } {
  return {
    getTransfer: jest.fn(), getBlock: jest.fn().mockResolvedValue({ available: true, blockNumber: 1005, blockHash: "0xb", timestamp: 1_800_000_000 }),
    getLatestFinalizedBlock: jest.fn().mockResolvedValue(finalized === null ? { available: false } : { available: true, blockNumber: finalized, blockHash: "0xh" }),
    getTransferLogs: jest.fn().mockImplementation(() => (logs instanceof Error ? Promise.reject(logs) : Promise.resolve(logs))),
  } as never;
}
const params = { tokens: [TOKEN], toAddresses: [WALLET], cursor: 1000n, maxRange: 500, lookback: 1200 };

describe("BscRpcClient.scanIncomingTransfers", () => {
  it("escanea desde cursor+1 hasta el bloque finalizado y devuelve las transferencias cuando ambos proveedores coinciden", async () => {
    const a = provider(1010n, [log()]);
    const b = provider(1010n, [log()]);
    const result = await new BscRpcClient(a, b).scanIncomingTransfers(params);
    expect(result).toMatchObject({ kind: "ok", fromBlock: 1001n, toBlock: 1010n, crossChecked: true });
    expect(result.kind === "ok" && result.transfers).toHaveLength(1);
    expect(a.getTransferLogs).toHaveBeenCalledWith({ tokens: [TOKEN], toAddresses: [WALLET], fromBlock: 1001n, toBlock: 1010n });
    expect(result.calls).toEqual({ ankr: 3, chainstack: 2 });
  });

  it("usa el menor bloque finalizado de los dos proveedores", async () => {
    const result = await new BscRpcClient(provider(1010n, []), provider(1008n, [])).scanIncomingTransfers(params);
    expect(result).toMatchObject({ kind: "ok", toBlock: 1008n });
  });

  it("limita el rango a maxRange bloques por ciclo", async () => {
    const result = await new BscRpcClient(provider(1700n, []), provider(1700n, [])).scanIncomingTransfers({ ...params, cursor: 1000n, maxRange: 500 });
    expect(result).toMatchObject({ kind: "ok", fromBlock: 1001n, toBlock: 1500n });
  });

  it("sin bloques nuevos finalizados: nada que revisar (no consulta logs)", async () => {
    const a = provider(1000n, []);
    const result = await new BscRpcClient(a, provider(1000n, [])).scanIncomingTransfers(params);
    expect(result.kind).toBe("nothing-new");
    expect(a.getTransferLogs).not.toHaveBeenCalled();
    expect(result.calls).toEqual({ ankr: 1, chainstack: 1 });
  });

  it("sin cursor, o cursor demasiado viejo: arranca desde finalizado - lookback (nunca revisa toda la cadena)", async () => {
    const r1 = await new BscRpcClient(provider(9000n, []), provider(9000n, [])).scanIncomingTransfers({ ...params, cursor: null });
    expect(r1).toMatchObject({ kind: "ok", fromBlock: 7800n });
    const r2 = await new BscRpcClient(provider(9000n, []), provider(9000n, [])).scanIncomingTransfers({ ...params, cursor: 100n });
    expect(r2).toMatchObject({ kind: "ok", fromBlock: 7800n });
  });

  it("proveedores que no coinciden: anomalía, no avanza", async () => {
    const result = await new BscRpcClient(provider(1010n, [log()]), provider(1010n, [log({ amount: new Decimal("4.0002") })])).scanIncomingTransfers(params);
    expect(result.kind).toBe("anomaly");
  });

  it("un proveedor caído: usa el otro (sin verificación cruzada)", async () => {
    const result = await new BscRpcClient(provider(1010n, new Error("timeout")), provider(1010n, [log()])).scanIncomingTransfers(params);
    expect(result).toMatchObject({ kind: "ok", crossChecked: false });
  });

  it("ambos caídos: unavailable", async () => {
    const result = await new BscRpcClient(provider(null, []), provider(null, [])).scanIncomingTransfers(params);
    expect(result.kind).toBe("unavailable");
  });

  it("agrega a cada transferencia la hora de su bloque (una consulta por bloque distinto) y la cuenta en las llamadas", async () => {
    const logs = [log(), log({ logIndex: 4 }), log({ logIndex: 1, blockNumber: 1007n })];
    const a = provider(1010n, logs);
    const result = await new BscRpcClient(a, provider(1010n, logs)).scanIncomingTransfers(params);
    expect(result.kind === "ok" && result.transfers.map((t) => t.blockTimestamp)).toEqual([1_800_000_000, 1_800_000_000, 1_800_000_000]);
    expect((a as unknown as { getBlock: jest.Mock }).getBlock).toHaveBeenCalledTimes(2);
    expect(result.calls.ankr).toBe(4);
  });

  it("si no se puede obtener la hora del bloque, la transferencia queda sin hora (el vigilante no la aprobará)", async () => {
    const a = provider(1010n, [log()]);
    const b = provider(1010n, [log()]);
    (a as unknown as { getBlock: jest.Mock }).getBlock.mockResolvedValue({ available: false });
    (b as unknown as { getBlock: jest.Mock }).getBlock.mockRejectedValue(new Error("rpc"));
    const result = await new BscRpcClient(a, b).scanIncomingTransfers(params);
    expect(result.kind === "ok" && result.transfers[0].blockTimestamp).toBeUndefined();
  });
});
