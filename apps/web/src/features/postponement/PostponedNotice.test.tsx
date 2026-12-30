import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PostponedNotice } from "./PostponedNotice";

describe("PostponedNotice", () => {
  it("no muestra nada si el sorteo nunca se pospuso", () => {
    const { container } = render(<PostponedNotice postponements={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("muestra «Sorteo pospuesto» con la nueva fecha y el motivo del último aplazamiento", () => {
    render(
      <PostponedNotice
        postponements={[
          { previousDate: "2027-01-03T20:00:00Z", newDate: "2027-01-10T20:00:00Z", reason: "Motivo viejo", postponedAt: "2026-12-30T10:00:00Z" },
          { previousDate: "2027-01-10T20:00:00Z", newDate: "2027-01-17T20:00:00Z", reason: "Faltan números por vender", postponedAt: "2026-12-31T10:00:00Z" },
        ]}
      />,
    );
    expect(screen.getByText("Sorteo pospuesto")).toBeInTheDocument();
    expect(screen.getByText(/Faltan números por vender/)).toBeInTheDocument();
    expect(screen.queryByText(/Motivo viejo/)).not.toBeInTheDocument();
    expect(screen.getByText(/17 de enero de 2027/)).toBeInTheDocument();
  });
});
