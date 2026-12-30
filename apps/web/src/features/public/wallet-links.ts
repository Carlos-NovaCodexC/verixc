const BSC_COIN_ID_TRUST = "20000714";
const BSC_CHAIN_ID = 56;
const TOKEN_DECIMALS = 18; // USDT y USDC en BSC usan 18 decimales

export interface PayLinkInput {
  wallet: string;
  token: string;
  amount: string;
}

/** "4.0137" -> "4013700000000000000" (sin pasar por números de coma flotante). */
export function toTokenUnits(amount: string): string {
  const [whole, fraction = ""] = amount.split(".");
  return (whole + fraction.padEnd(TOKEN_DECIMALS, "0").slice(0, TOKEN_DECIMALS)).replace(/^0+(?=\d)/, "");
}

export function trustWalletLink({ wallet, token, amount }: PayLinkInput): string {
  const params = new URLSearchParams({ coin: BSC_COIN_ID_TRUST, address: wallet, token_id: token, amount });
  return `https://link.trustwallet.com/send?${params.toString()}`;
}

export function metaMaskLink({ wallet, token, amount }: PayLinkInput): string {
  return `https://metamask.app.link/send/${token}@${BSC_CHAIN_ID}/transfer?address=${wallet}&uint256=${toTokenUnits(amount)}`;
}
