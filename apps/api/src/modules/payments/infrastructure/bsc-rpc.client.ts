import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { BlockLookup, BscProviderClient, ExpectedTransferCriteria, RawTransferLookup } from "./bsc-provider.client";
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
