import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Textarea } from "./textarea";

describe("Textarea", () => {
  it("renderiza un <textarea> real que acepta value/onChange", () => {
    const onChange = vi.fn();
    render(<Textarea aria-label="nota" value="texto" onChange={onChange} />);
    const textarea = screen.getByLabelText("nota") as HTMLTextAreaElement;
    expect(textarea.value).toBe("texto");
    expect(textarea.tagName).toBe("TEXTAREA");
  });
});
