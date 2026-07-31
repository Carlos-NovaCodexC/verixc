import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

describe("Badge", () => {
  it("variante neutral por defecto", () => {
    render(<Badge>Activa</Badge>);
    expect(screen.getByText("Activa")).toHaveClass("text-text-secondary");
  });

  it("variante success usa el color de éxito de la Guía V1.0", () => {
    render(<Badge variant="success">Aprobada</Badge>);
    expect(screen.getByText("Aprobada")).toHaveClass("text-success");
  });

  it("variante danger usa el color de error de la Guía V1.0", () => {
    render(<Badge variant="danger">Rechazada</Badge>);
    expect(screen.getByText("Rechazada")).toHaveClass("text-danger");
  });
});
