import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NumberGrid } from "./NumberGrid";

const base = { digitCount: 3, maxBuyersPerNumber: 1, occupancy: [], selected: [] as number[], onToggle: vi.fn(), focusNumber: null as number | null };

describe("NumberGrid", () => {
  it("muestra el bloque 000–099 de 100 casillas y permite cambiar de bloque", async () => {
    render(<NumberGrid {...base} />);
    const grid = screen.getByRole("group", { name: /Números 000 a 099/ });
    expect(within(grid).getAllByRole("button")).toHaveLength(100);
    await userEvent.selectOptions(screen.getByLabelText("Bloque"), "3");
    expect(screen.getByRole("group", { name: /Números 300 a 399/ })).toBeInTheDocument();
  });

  it("marca ocupados (deshabilitados), parcialmente tomados y seleccionados", async () => {
    const onToggle = vi.fn();
    render(<NumberGrid {...base} maxBuyersPerNumber={2} occupancy={[{ number: 5, count: 2 }, { number: 6, count: 1 }]} selected={[7]} onToggle={onToggle} />);
    expect(screen.getByRole("button", { name: "005, agotado" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "006, 1 de 2 tomados" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "007, seleccionado" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "008" }));
    expect(onToggle).toHaveBeenCalledWith(8);
  });

  it("salta al bloque del número enfocado (casilla de escribir número)", () => {
    render(<NumberGrid {...base} focusNumber={457} />);
    expect(screen.getByRole("group", { name: /Números 400 a 499/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Bloque")).toHaveValue("4");
  });

  it("con 2 dígitos hay un solo bloque y no se muestra el selector", () => {
    render(<NumberGrid {...base} digitCount={2} />);
    expect(screen.queryByLabelText("Bloque")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: /Números 00 a 99/ })).toBeInTheDocument();
  });
});
