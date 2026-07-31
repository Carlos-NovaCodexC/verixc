import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Input } from "./input";

describe("Input", () => {
  it("renderiza un <input> real que acepta value/onChange", () => {
    const onChange = vi.fn();
    render(<Input aria-label="campo" value="hola" onChange={onChange} />);
    const input = screen.getByLabelText("campo") as HTMLInputElement;
    expect(input.value).toBe("hola");
    expect(input.tagName).toBe("INPUT");
  });
});
