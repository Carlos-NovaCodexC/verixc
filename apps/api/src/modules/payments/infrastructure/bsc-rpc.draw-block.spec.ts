import { BscRpcClient } from "./bsc-rpc.client";
import { BscProviderClient, BlockLookup } from "./bsc-provider.client";

const T = new Date("2027-01-01T20:00:00Z");
const T_SEC = Math.floor(T.getTime() / 1000);
// Cadena simulada: bloque n (n >= 1) con timestamp = base + 3*n; el bloque 5000 es el primero con ts >= T.
const BASE = T_SEC - 3 * 5000;
const hashOf = (n: number) => "0x" + n.toString(16).padStart(64, "0");

interface ChainOptions { finalized: number; down?: boolean; tamperHashAt?: number; tamperTimestampAt?: number; latestOnly?: boolean }

function makeProvider(opts: ChainOptions): BscProviderClient {
  const fail = () => Promise.reject(new Error("rpc caído"));
  return {
    getTransfer: jest.fn(),
    getLatestFinalizedBlock: jest.fn().mockImplementation(() =>
      opts.down ? fail() : Promise.resolve({ available: true, blockNumber: BigInt(opts.finalized), blockHash: hashOf(opts.finalized) })),
    getTransferLogs: jest.fn(),
    getBlock: jest.fn().mockImplementation((n: number): Promise<BlockLookup> => {
      if (opts.down) return fail();
      if (n > opts.finalized + 100) return Promise.resolve({ available: false });
      const hash = opts.tamperHashAt === n ? "0x" + "ff".repeat(32) : hashOf(n);
      const ts = BASE + 3 * n + (opts.tamperTimestampAt === n ? 1 : 0);
      return Promise.resolve({ available: true, blockNumber: n, blockHash: hash, timestamp: ts });
    }),
  };
}

describe("BscRpcClient.findDrawBlock (regla A)", () => {
  it("encuentra el primer bloque con timestamp >= T, finalizado, verificado en ambos proveedores", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 9000 }), makeProvider({ finalized: 9000 }));
    const result = await client.findDrawBlock(T);
    expect(result).toEqual({
      kind: "confirmed", blockNumber: 5000n, blockHash: hashOf(5000), blockTimestamp: new Date((BASE + 3 * 5000) * 1000),
      crossChecked: true,
    });
  });

  it("aún no finalizado: si el bloque objetivo está por encima del último finalizado, espera (not-final-yet)", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 4990 }), makeProvider({ finalized: 4990 }));
    expect(await client.findDrawBlock(T)).toEqual({ kind: "not-final-yet" });
  });

  it("usa el menor 'finalized' de los proveedores: si uno aún no finaliza el bloque, espera", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 9000 }), makeProvider({ finalized: 4999 }));
    expect(await client.findDrawBlock(T)).toEqual({ kind: "not-final-yet" });
  });

  it("si los proveedores difieren en el hash del bloque objetivo -> anomaly (no procede)", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 9000 }), makeProvider({ finalized: 9000, tamperHashAt: 5000 }));
    const result = await client.findDrawBlock(T);
    expect(result.kind).toBe("anomaly");
  });

  it("si los proveedores difieren en el timestamp del bloque -> anomaly", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 9000 }), makeProvider({ finalized: 9000, tamperTimestampAt: 5000 }));
    expect((await client.findDrawBlock(T)).kind).toBe("anomaly");
  });

  it("con un proveedor caído sigue con el otro (failover) y lo marca como no cruzado", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 9000, down: true }), makeProvider({ finalized: 9000 }));
    const result = await client.findDrawBlock(T);
    expect(result).toEqual(expect.objectContaining({ kind: "confirmed", blockNumber: 5000n, crossChecked: false }));
  });

  it("con ambos proveedores caídos -> unavailable", async () => {
    const client = new BscRpcClient(makeProvider({ finalized: 9000, down: true }), makeProvider({ finalized: 9000, down: true }));
    expect(await client.findDrawBlock(T)).toEqual({ kind: "unavailable" });
  });

  it("es determinista: dos llamadas devuelven el mismo bloque aunque la cadena avance", async () => {
    const a = await new BscRpcClient(makeProvider({ finalized: 9000 }), makeProvider({ finalized: 9000 })).findDrawBlock(T);
    const b = await new BscRpcClient(makeProvider({ finalized: 20000 }), makeProvider({ finalized: 20000 })).findDrawBlock(T);
    expect(a).toEqual(b);
  });
});
