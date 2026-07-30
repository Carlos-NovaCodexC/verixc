import { OrderCurrency } from "../../orders/domain/order";

export type BscNetwork = "mainnet" | "testnet";

// Direcciones de contrato mainnet verificadas directamente contra BscScan
// (páginas de contrato indican explícitamente "18 Decimals" para ambas,
// consultado el 2026-07-29):
//   USDT BEP20 (Binance-Peg BSC-USD): https://bscscan.com/token/0x55d398326f99059ff775485246999027b3197955
//   USDC BEP20 (Binance-Peg USD Coin): https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d
// BSC Testnet NO tiene un contrato oficial único de USDT/USDC (se hallaron
// 6+ despliegues "USDT" independientes en testnet.bscscan.com, cada uno con
// distinto totalSupply) — por eso las variables *_TESTNET no tienen default
// y los decimales nunca se hardcodean en ningún lado de este módulo, se leen
// on-chain vía decimals() (ver infrastructure/bsc-provider.client.ts).
const CURRENCY_TOKEN_KEY: Record<OrderCurrency, "USDT" | "USDC"> = {
  USDT_BEP20: "USDT",
  USDC_BEP20: "USDC",
};

export function getTokenContractAddress(currency: OrderCurrency, network: BscNetwork): string {
  const tokenKey = CURRENCY_TOKEN_KEY[currency];
  const envVar = `BSC_${tokenKey}_CONTRACT_ADDRESS_${network.toUpperCase()}`;
  const address = process.env[envVar];
  if (!address) throw new Error(`falta configurar ${envVar}`);
  return address;
}
