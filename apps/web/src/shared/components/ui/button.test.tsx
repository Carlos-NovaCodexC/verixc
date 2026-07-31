import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("renderiza un <button> con la variante primary por defecto", () => {
    render(<Button>Continuar</Button>);
    const button = screen.getByRole("button", { name: "Continuar" });
    expect(button).toHaveClass("bg-brand-gradient");
  });

  it("aplica la variante secondary cuando se indica", () => {
    render(<Button variant="secondary">Cancelar</Button>);
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveClass("border-brand-primary");
  });

  it("dispara onClick al hacer click", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Enviar</Button>);
    screen.getByRole("button", { name: "Enviar" }).click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("con asChild, renderiza el elemento hijo real (ej. un <a>) en vez de un <button>", () => {
    render(
      <Button asChild>
        <a href="/participar">Ver campañas</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Ver campañas" });
    expect(link).toHaveAttribute("href", "/participar");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("respeta disabled", () => {
    render(<Button disabled>Enviar</Button>);
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
  });
});
