import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { BlockLookup, BscProviderClient, ExpectedTransferCriteria, IncomingTransferLog, RawTransferLookup } from "./bsc-provider.client";
import { findFirstBlockAtOrAfter } from "../../lottery/domain/draw-rule-ab";
import { TransferLookupResult } from "../domain/payment-validation-result";

export const ANKR_PROVIDER_CLIENT = Symbol("AnkrProviderClient");
export const CHAINSTACK_PROVIDER_CLIENT = Symbol("ChainstackProviderClient");

export type DrawBlockLookupResult =
  | { kind: "confirmed"; blockNumber: bigint; blockHash: string }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "unavailable" };

export type DrawBlockForTimeResult =
  | { kind: "confirmed"; blockNumber: bigint; blockHash: string; blockTimestamp: Date; crossChecked: boolean }
  | { kind: "not-final-yet" }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "unavailable" };

export interface ScanIncomingParams {
  tokens: string[];
  toAddresses: string[];
  /** Último bloque ya revisado (null si nunca se ha revisado). */
  cursor: bigint | null;
  /** Máximo de bloques por consulta de logs. */
  maxRange: number;
  /** Si no hay cursor o está muy atrás, se arranca a esta distancia del bloque finalizado. */
  lookback: number;
}

export interface RpcCallCounts {
  ankr: number;
  chainstack: number;
}

export type ScanIncomingResult =
  | { kind: "ok"; fromBlock: bigint; toBlock: bigint; transfers: IncomingTransferLog[]; crossChecked: boolean; calls: RpcCallCounts }
  | { kind: "nothing-new"; calls: RpcCallCounts }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string; calls: RpcCallCounts }
  | { kind: "unavailable"; calls: RpcCallCounts };

function logKey(l: IncomingTransferLog): string {
  return `${l.txHash.toLowerCase()}:${l.logIndex}:${l.tokenContract.toLowerCase()}:${l.to.toLowerCase()}:${l.amount.toString()}:${l.blockNumber}`;
}

function summarizeBlock(b: BlockLookup | null): string {
  return b && b.available ? `bloque ${b.blockNumber}, hash=${b.blockHash}, timestamp=${b.timestamp}` : "no disponible";
}

function summarize(result: RawTransferLookup): string {
  if (!result.found) return "no encontrada";
  if (!result.blockIsFinal) return `bloque ${result.blockNumber} aún no final`;
  return `bloque ${result.blockNumber}, to=${result.to}, token=${result.tokenContract}, monto=${result.amount.toString()}`;
}

function resultsMatch(a: RawTransferLookup, b: RawTransferLookup): boolean {
  if (a.found !== b.found) return false;
  if (!a.found) return true;
  // `a.found !== b.found` ya descartó found=false para b, pero TypeScript no
  // propaga esa narrowing entre variables distintas — se castea explícito.
  const bFound = b as Extract<RawTransferLookup, { found: true }>;
  if (a.blockIsFinal !== bFound.blockIsFinal) return false;
  if (!a.blockIsFinal) return a.blockNumber === bFound.blockNumber;
  const bFinal = bFound as Extract<RawTransferLookup, { found: true; blockIsFinal: true }>;
  return (
    a.blockNumber === bFinal.blockNumber &&
    a.to.toLowerCase() === bFinal.to.toLowerCase() &&
    a.tokenContract.toLowerCase() === bFinal.tokenContract.toLowerCase() &&
    a.amount.equals(bFinal.amount)
  );
}

@Injectable()
export class BscRpcClient {
  constructor(
    @Inject(ANKR_PROVIDER_CLIENT) private readonly ankr: BscProviderClient,
    @Inject(CHAINSTACK_PROVIDER_CLIENT) private readonly chainstack: BscProviderClient,
  ) {}

  async getConfirmedTransfer(txHash: string, criteria: ExpectedTransferCriteria): Promise<TransferLookupResult> {
    const [ankrSettled, chainstackSettled] = await Promise.allSettled([
      this.ankr.getTransfer(txHash, criteria),
      this.chainstack.getTransfer(txHash, criteria),
    ]);

    const ankr = ankrSettled.status === "fulfilled" ? ankrSettled.value : null;
    const chainstack = chainstackSettled.status === "fulfilled" ? chainstackSettled.value : null;

    if (!ankr && !chainstack) {
      throw new ServiceUnavailableException("no se pudo consultar la blockchain, intenta de nuevo");
    }

    if (ankr && chainstack && !resultsMatch(ankr, chainstack)) {
      return { kind: "anomaly", ankrSummary: summarize(ankr), chainstackSummary: summarize(chainstack) };
    }

    const primary = ankr ?? chainstack!;
    if (!primary.found) return { kind: "not-found" };
    if (!primary.blockIsFinal) return { kind: "pending-finality" };
    return {
      kind: "confirmed",
      blockNumber: primary.blockNumber,
      to: primary.to,
      tokenContract: primary.tokenContract,
      amount: primary.amount,
    };
  }

  /**
   * Vigilante de pagos: transferencias entrantes ya FINALIZADAS desde el cursor. Consulta ambos proveedores
   * (el menor bloque finalizado manda) y compara los logs; si difieren es anomalía y no se avanza.
   * Devuelve cuántas llamadas hizo a cada proveedor (para el tope mensual de consumo).
   */
  async scanIncomingTransfers(params: ScanIncomingParams): Promise<ScanIncomingResult> {
    const calls: RpcCallCounts = { ankr: 1, chainstack: 1 };
    const [aFin, cFin] = await Promise.allSettled([this.ankr.getLatestFinalizedBlock(), this.chainstack.getLatestFinalizedBlock()]);
    const finals: bigint[] = [];
    for (const f of [aFin, cFin]) if (f.status === "fulfilled" && f.value.available) finals.push(f.value.blockNumber);
    if (finals.length === 0) return { kind: "unavailable", calls };
    const finalized = finals.reduce((m, n) => (n < m ? n : m));

    const lookbackStart = finalized - BigInt(params.lookback);
    let fromBlock = params.cursor === null || params.cursor < lookbackStart ? lookbackStart : params.cursor + 1n;
    if (fromBlock < 0n) fromBlock = 0n;
    if (fromBlock > finalized) return { kind: "nothing-new", calls };
    const toBlock = finalized < fromBlock + BigInt(params.maxRange) - 1n ? finalized : fromBlock + BigInt(params.maxRange) - 1n;

    const query = { tokens: params.tokens, toAddresses: params.toAddresses, fromBlock, toBlock };
    calls.ankr += 1;
    calls.chainstack += 1;
    const [aLogs, cLogs] = await Promise.allSettled([this.ankr.getTransferLogs(query), this.chainstack.getTransferLogs(query)]);
    const a = aLogs.status === "fulfilled" ? aLogs.value : null;
    const c = cLogs.status === "fulfilled" ? cLogs.value : null;
    if (!a && !c) return { kind: "unavailable", calls };

    if (a && c) {
      const ak = a.map(logKey).sort();
      const ck = c.map(logKey).sort();
      if (ak.length !== ck.length || ak.some((k, i) => k !== ck[i])) {
        return { kind: "anomaly", ankrSummary: `${a.length} transferencia(s)`, chainstackSummary: `${c.length} transferencia(s)`, calls };
      }
    }
    const transfers = (a ?? c)!;
    const timestamps = new Map<string, number | undefined>();
    for (const blockNumber of new Set(transfers.map((t) => t.blockNumber))) {
      timestamps.set(blockNumber.toString(), await this.blockTimestampOf(Number(blockNumber), calls));
    }
    const timed = transfers.map((t) => ({ ...t, blockTimestamp: timestamps.get(t.blockNumber.toString()) }));
    return { kind: "ok", fromBlock, toBlock, transfers: timed, crossChecked: a !== null && c !== null, calls };
  }

  /** Hora del bloque (segundos): prueba un proveedor y luego el otro; undefined si ninguno la da. */
  private async blockTimestampOf(blockNumber: number, calls: RpcCallCounts): Promise<number | undefined> {
    for (const [name, provider] of [["ankr", this.ankr], ["chainstack", this.chainstack]] as const) {
      calls[name] += 1;
      try {
        const block = await provider.getBlock(blockNumber);
        if (block.available) return block.timestamp;
      } catch {
        // sigue con el otro proveedor
      }
    }
    return undefined;
  }

  async getLatestFinalizedBlockCrossChecked(): Promise<DrawBlockLookupResult> {
    const [ankrSettled, chainstackSettled] = await Promise.allSettled([
      this.ankr.getLatestFinalizedBlock(),
      this.chainstack.getLatestFinalizedBlock(),
    ]);

    const ankr = ankrSettled.status === "fulfilled" ? ankrSettled.value : null;
    const chainstack = chainstackSettled.status === "fulfilled" ? chainstackSettled.value : null;

    const ankrAvailable = ankr?.available === true ? ankr : null;
    const chainstackAvailable = chainstack?.available === true ? chainstack : null;

    if (!ankrAvailable && !chainstackAvailable) return { kind: "unavailable" };

    if (ankrAvailable && chainstackAvailable) {
      const match = ankrAvailable.blockNumber === chainstackAvailable.blockNumber
        && ankrAvailable.blockHash.toLowerCase() === chainstackAvailable.blockHash.toLowerCase();
      if (!match) {
        return {
          kind: "anomaly",
          ankrSummary: `bloque ${ankrAvailable.blockNumber}, hash=${ankrAvailable.blockHash}`,
          chainstackSummary: `bloque ${chainstackAvailable.blockNumber}, hash=${chainstackAvailable.blockHash}`,
        };
      }
    }

    const primary = ankrAvailable ?? chainstackAvailable!;
    return { kind: "confirmed", blockNumber: primary.blockNumber, blockHash: primary.blockHash };
  }

  /**
   * Regla A: primer bloque (número más bajo) con timestamp >= drawTime, solo si ya está
   * finalizado (finalidad nativa de BSC; con dos proveedores se exige el menor "finalized").
   * Determinista: el resultado depende solo de la cadena y de drawTime, así que repetir la
   * consulta tras un fallo siempre apunta al mismo bloque. Se verifica el bloque elegido y su
   * anterior en ambos proveedores; si difieren, anomalía (no se procede automáticamente).
   */
  async findDrawBlock(drawTime: Date): Promise<DrawBlockForTimeResult> {
    const targetTs = Math.floor(drawTime.getTime() / 1000);
    const providers = [this.ankr, this.chainstack];

    const finalizedSettled = await Promise.allSettled(providers.map((p) => p.getLatestFinalizedBlock()));
    const alive: BscProviderClient[] = [];
    const finalizedNumbers: number[] = [];
    finalizedSettled.forEach((r, i) => {
      if (r.status === "fulfilled" && r.value.available) {
        alive.push(providers[i]);
        finalizedNumbers.push(Number(r.value.blockNumber));
      }
    });
    if (alive.length === 0) return { kind: "unavailable" };
    const finalized = Math.min(...finalizedNumbers);

    const timestampOf = async (n: number): Promise<number> => {
      for (const provider of alive) {
        try {
          const b = await provider.getBlock(n);
          if (b.available) return b.timestamp;
        } catch {
          // sigue con el otro proveedor
        }
      }
      throw new ServiceUnavailableException("RPC no disponible durante la búsqueda del bloque");
    };

    let blockNumber: number | null;
    try {
      blockNumber = await findFirstBlockAtOrAfter(targetTs, finalized, timestampOf);
    } catch {
      return { kind: "unavailable" };
    }
    if (blockNumber === null) return { kind: "not-final-yet" };

    const fetchBoth = async (n: number): Promise<[BlockLookup | null, BlockLookup | null]> => {
      const [a, c] = await Promise.allSettled([this.ankr.getBlock(n), this.chainstack.getBlock(n)]);
      return [
        a.status === "fulfilled" && a.value.available ? a.value : null,
        c.status === "fulfilled" && c.value.available ? c.value : null,
      ];
    };
    const same = (x: BlockLookup, y: BlockLookup) =>
      x.available && y.available && x.blockHash.toLowerCase() === y.blockHash.toLowerCase() && x.timestamp === y.timestamp;

    const [aTarget, cTarget] = await fetchBoth(blockNumber);
    if (!aTarget && !cTarget) return { kind: "unavailable" };
    if (aTarget && cTarget && !same(aTarget, cTarget)) {
      return { kind: "anomaly", ankrSummary: summarizeBlock(aTarget), chainstackSummary: summarizeBlock(cTarget) };
    }
    const target = (aTarget ?? cTarget)!;
    if (!target.available) return { kind: "unavailable" };

    if (blockNumber > 1) {
      const [aPrev, cPrev] = await fetchBoth(blockNumber - 1);
      if (aPrev && cPrev && !same(aPrev, cPrev)) {
        return { kind: "anomaly", ankrSummary: summarizeBlock(aPrev), chainstackSummary: summarizeBlock(cPrev) };
      }
      const prev = aPrev ?? cPrev;
      // El anterior debe ser estrictamente < T; si no, el bloque elegido no es "el primero".
      if (prev && prev.available && prev.timestamp >= targetTs) {
        return { kind: "anomaly", ankrSummary: summarizeBlock(aPrev), chainstackSummary: summarizeBlock(cPrev) };
      }
    }
    if (target.timestamp < targetTs) {
      return { kind: "anomaly", ankrSummary: summarizeBlock(aTarget), chainstackSummary: summarizeBlock(cTarget) };
    }

    return {
      kind: "confirmed",
      blockNumber: BigInt(blockNumber),
      blockHash: target.blockHash,
      blockTimestamp: new Date(target.timestamp * 1000),
      crossChecked: Boolean(aTarget && cTarget),
    };
  }
}
