import { ethers } from "ethers";
import Decimal from "decimal.js";

const TRANSFER_EVENT_TOPIC = ethers.id("Transfer(address,address,uint256)");
const DECIMALS_SELECTOR = "0x313ce567"; // decimals() — función estándar ERC20/BEP20, sin argumentos

export type RawTransferLookup =
  | { found: false }
  | { found: true; blockIsFinal: false; blockNumber: bigint }
  | { found: true; blockIsFinal: true; blockNumber: bigint; to: string; tokenContract: string; amount: Decimal };

export interface BscProviderClient {
  getTransfer(txHash: string): Promise<RawTransferLookup>;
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

  async getTransfer(txHash: string): Promise<RawTransferLookup> {
    const receipt = await this.provider.getTransactionReceipt(txHash);
    if (!receipt) return { found: false };

    const transferLog = receipt.logs.find((log) => log.topics[0] === TRANSFER_EVENT_TOPIC);
    if (!transferLog) return { found: false };

    const blockNumber = BigInt(receipt.blockNumber);
    const finalizedBlock = await this.provider.getBlock("finalized");
    const blockIsFinal = finalizedBlock !== null && BigInt(finalizedBlock.number) >= blockNumber;
    if (!blockIsFinal) return { found: true, blockIsFinal: false, blockNumber };

    const to = ethers.getAddress("0x" + transferLog.topics[2].slice(-40));
    const tokenContract = transferLog.address;
    const rawAmount = BigInt(transferLog.data);
    const decimals = await this.getDecimals(tokenContract);
    const amount = new Decimal(rawAmount.toString()).div(new Decimal(10).pow(decimals));

    return { found: true, blockIsFinal: true, blockNumber, to, tokenContract, amount };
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
