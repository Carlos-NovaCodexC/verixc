import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { copy } from "../copy";
import { getLocale, setLocale } from "./index";
import { LanguageSelector } from "./LanguageSelector";
import { LocaleBoundary } from "./LocaleBoundary";

afterEach(() => { setLocale("es"); localStorage.clear(); });

describe("LanguageSelector", () => {
  it("muestra los tres idiomas con su nombre propio y marca el activo", () => {
    render(<LanguageSelector />);
    const select = screen.getByRole("combobox", { name: "Idioma / Language / Idioma" });
    expect(select).toHaveValue("es");
    expect(screen.getByRole("option", { name: "Español" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Português" })).toBeInTheDocument();
  });

  it("al elegir otro idioma cambia el idioma y los textos de la pantalla se actualizan sin recargar", async () => {
    function Text() {
      return <p>{copy.common.loading}</p>;
    }
    function Demo() {
      return <LocaleBoundary><LanguageSelector /><Text /></LocaleBoundary>;
    }
    render(<Demo />);
    expect(screen.getByText("Cargando…")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox"), "en");
    expect(getLocale()).toBe("en");
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox"), "pt");
    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });
});
