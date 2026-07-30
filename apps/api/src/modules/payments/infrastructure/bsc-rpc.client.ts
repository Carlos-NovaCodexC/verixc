import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { BscProviderClient, ExpectedTransferCriteria, RawTransferLookup } from "./bsc-provider.client";
import { TransferLookupResult } from "../domain/payment-validation-result";

export const ANKR_PROVIDER_CLIENT = Symbol("AnkrProviderClient");
export const CHAINSTACK_PROVIDER_CLIENT = Symbol("ChainstackProviderClient");

export type DrawBlockLookupResult =
  | { kind: "confirmed"; blockNumber: bigint; blockHash: string }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "unavailable" };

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
}
