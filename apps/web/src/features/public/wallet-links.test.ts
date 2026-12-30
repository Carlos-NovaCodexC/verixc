import { describe, expect, it } from "vitest";
import { metaMaskLink, toTokenUnits, trustWalletLink } from "./wallet-links";

const WALLET = "0x799ed1471831fa771844563e340B76469D468a63";
const TOKEN = "0x55d398326f99059fF775485246999027B3197955";

describe("toTokenUnits", () => {
  it("convierte un monto decimal a unidades de 18 decimales sin perder precisión", () => {
    expect(toTokenUnits("4.0137")).toBe("4013700000000000000");
    expect(toTokenUnits("10")).toBe("10000000000000000000");
    expect(toTokenUnits("0.0001")).toBe("100000000000000");
  });
});

describe("enlaces para abrir la wallet", () => {
  it("Trust Wallet: red BSC, wallet, token y monto", () => {
    const url = new URL(trustWalletLink({ wallet: WALLET, token: TOKEN, amount: "4.0137" }));
    expect(url.origin + url.pathname).toBe("https://link.trustwallet.com/send");
    expect(url.searchParams.get("coin")).toBe("20000714");
    expect(url.searchParams.get("address")).toBe(WALLET);
    expect(url.searchParams.get("token_id")).toBe(TOKEN);
    expect(url.searchParams.get("amount")).toBe("4.0137");
  });

  it("MetaMask: transferencia del token en la cadena 56 con el monto exacto", () => {
    const url = metaMaskLink({ wallet: WALLET, token: TOKEN, amount: "4.0137" });
    expect(url).toBe(`https://metamask.app.link/send/${TOKEN}@56/transfer?address=${WALLET}&uint256=4013700000000000000`);
  });
});
