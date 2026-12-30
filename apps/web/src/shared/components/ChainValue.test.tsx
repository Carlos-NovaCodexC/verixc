import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { bscScanUrl, ChainValue } from "./ChainValue";

const HASH = "0x" + "a".repeat(64);
const WALLET = "0x1111111111111111111111111111111111111111";

describe("bscScanUrl", () => {
  it("arma el enlace de transacción y de dirección según la red", () => {
    expect(bscScanUrl("tx", HASH, "mainnet")).toBe(`https://bscscan.com/tx/${HASH}`);
    expect(bscScanUrl("address", WALLET, "testnet")).toBe(`https://testnet.bscscan.com/address/${WALLET}`);
  });
});

describe("ChainValue", () => {
  it("muestra el valor, el enlace a BscScan y copia al portapapeles", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<ChainValue kind="tx" value={HASH} network="testnet" />);
    expect(screen.getByText(HASH)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /ver en bscscan/i });
    expect(link).toHaveAttribute("href", `https://testnet.bscscan.com/tx/${HASH}`);
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    await userEvent.click(screen.getByRole("button", { name: /copiar/i }));
    expect(writeText).toHaveBeenCalledWith(HASH);
    expect(await screen.findByText(/copiado/i)).toBeInTheDocument();
  });
});
