import { ethers } from "ethers";
import Decimal from "decimal.js";

const TRANSFER_EVENT_TOPIC = ethers.id("Transfer(address,address,uint256)");
const DECIMALS_SELECTOR = "0x313ce567"; // decimals() — función estándar ERC20/BEP20, sin argumentos

export type RawTransferLookup =
  | { found: false }
  | { found: true; blockIsFinal: false; blockNumber: bigint }
  | { found: true; blockIsFinal: true; blockNumber: bigint; to: string; tokenContract: string; amount: Decimal };

export interface ExpectedTransferCriteria {
  to: string;
  tokenContract: string;
}

export type LatestFinalizedBlockLookup =
  | { available: true; blockNumber: bigint; blockHash: string }
  | { available: false };

export type BlockLookup =
  | { available: true; blockNumber: number; blockHash: string; timestamp: number }
  | { available: false };

export interface IncomingTransferLog {
  txHash: string;
  logIndex: number;
  tokenContract: string;
  from: string;
  to: string;
  amount: Decimal;
  blockNumber: bigint;
  /** Hora del bloque en segundos; la agrega el cliente RPC (el proveedor no la conoce). */
  blockTimestamp?: number;
}

export interface TransferLogsQuery {
  tokens: string[];
  toAddresses: string[];
  fromBlock: bigint;
  toBlock: bigint;
}

export interface BscProviderClient {
  /** Transferencias ERC20 de esos tokens hacia esas direcciones en un rango de bloques (ya finalizados). */
  getTransferLogs(query: TransferLogsQuery): Promise<IncomingTransferLog[]>;
  /** Bloque por número (hash y timestamp en segundos); available:false si el nodo no lo tiene. */
  getBlock(blockNumber: number): Promise<BlockLookup>;
  getTransfer(txHash: string, criteria: ExpectedTransferCriteria): Promise<RawTransferLookup>;
  getLatestFinalizedBlock(): Promise<LatestFinalizedBlockLookup>;
}

interface TransferLogLike {
  address: string;
  topics: readonly string[];
  data: string;
}

function decodeToAddress(log: TransferLogLike): string {
  return ethers.getAddress("0x" + log.topics[2].slice(-40));
}

// Una transacción puede emitir varios eventos Transfer (ej. un swap que
// termina en el pago real) — nunca asumir que el primero por posición es el
// pago esperado. Prioridad: coincide en wallet+token (el pago real) > solo
// wallet > solo token > si nada coincide, cae al primer log (mismo
// comportamiento previo a este fix — decidePayment lo rechazará igual por
// wallet/token incorrectos, sin cambiar el resultado final).
function selectTransferLog(logs: readonly TransferLogLike[], criteria: ExpectedTransferCriteria): TransferLogLike {
  const walletMatches = (log: TransferLogLike) => decodeToAddress(log).toLowerCase() === criteria.to.toLowerCase();
  const tokenMatches = (log: TransferLogLike) => log.address.toLowerCase() === criteria.tokenContract.toLowerCase();

  return (
    logs.find((log) => walletMatches(log) && tokenMatches(log)) ??
    logs.find(walletMatches) ??
    logs.find(tokenMatches) ??
    logs[0]
  );
}

// Finalidad se verifica contra el tag de bloque "finalized" nativo de BSC
// Fast Finality (mismo mecanismo que reutilizará el motor de sorteo de
// Módulo 5, CLAUDE.md §5 — nunca un número arbitrario de confirmaciones).
// Este cliente se valida contra RPC real de Ankr/Chainstack únicamente en
// el checkpoint manual de la Tarea 16 — ningún test automatizado depende
// de red real.
export class EthersBscProviderClient implements BscProviderClient {
  private readonly decimalsCache = new Map<string, number>();

  constructor(private readonly provider: ethers.Provider) {}

  async getTransfer(txHash: string, criteria: ExpectedTransferCriteria): Promise<RawTransferLookup> {
    const receipt = await this.provider.getTransactionReceipt(txHash);
    if (!receipt) return { found: false };

    const transferLogs = receipt.logs.filter((log) => log.topics[0] === TRANSFER_EVENT_TOPIC);
    if (transferLogs.length === 0) return { found: false };

    const transferLog = selectTransferLog(transferLogs, criteria);

    const blockNumber = BigInt(receipt.blockNumber);
    const finalizedBlock = await this.provider.getBlock("finalized");
    const blockIsFinal = finalizedBlock !== null && BigInt(finalizedBlock.number) >= blockNumber;
    if (!blockIsFinal) return { found: true, blockIsFinal: false, blockNumber };

    const to = decodeToAddress(transferLog);
    const tokenContract = transferLog.address;
    const rawAmount = BigInt(transferLog.data);
    const decimals = await this.getDecimals(tokenContract);
    const amount = new Decimal(rawAmount.toString()).div(new Decimal(10).pow(decimals));

    return { found: true, blockIsFinal: true, blockNumber, to, tokenContract, amount };
  }

  async getTransferLogs(query: TransferLogsQuery): Promise<IncomingTransferLog[]> {
    const logs = await this.provider.getLogs({
      address: query.tokens,
      topics: [TRANSFER_EVENT_TOPIC, null, query.toAddresses.map((a) => ethers.zeroPadValue(a, 32))],
      fromBlock: Number(query.fromBlock),
      toBlock: Number(query.toBlock),
    });
    const result: IncomingTransferLog[] = [];
    for (const log of logs) {
      if (log.topics.length < 3 || log.removed) continue;
      const decimals = await this.getDecimals(log.address);
      result.push({
        txHash: log.transactionHash, logIndex: log.index, tokenContract: ethers.getAddress(log.address),
        from: ethers.getAddress("0x" + log.topics[1].slice(-40)), to: decodeToAddress(log),
        amount: new Decimal(BigInt(log.data).toString()).div(new Decimal(10).pow(decimals)), blockNumber: BigInt(log.blockNumber),
      });
    }
    return result;
  }

  async getLatestFinalizedBlock(): Promise<LatestFinalizedBlockLookup> {
    const block = await this.provider.getBlock("finalized");
    if (!block) return { available: false };
    return { available: true, blockNumber: BigInt(block.number), blockHash: block.hash! };
  }

  async getBlock(blockNumber: number): Promise<BlockLookup> {
    const block = await this.provider.getBlock(blockNumber);
    if (!block || !block.hash) return { available: false };
    return { available: true, blockNumber: block.number, blockHash: block.hash, timestamp: block.timestamp };
  }

  private async getDecimals(contractAddress: string): Promise<number> {
    const key = contractAddress.toLowerCase();
    const cached = this.decimalsCache.get(key);
    if (cached !== undefined) return cached;

    const result = await this.provider.call({ to: contractAddress, data: DECIMALS_SELECTOR });
    const decimals = Number(BigInt(result));
    this.decimalsCache.set(key, decimals);
    return decimals;
  }
}
