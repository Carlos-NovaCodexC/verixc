import "@testing-library/jest-dom/vitest";

// jsdom no implementa la Pointer Events Capture API — Radix UI (Select,
// Dropdown, etc.) la usa internamente para su interacción basada en
// puntero. Sin este polyfill, cualquier test que abra un componente Radix
// basado en puntero falla con "target.hasPointerCapture is not a function",
// independientemente de que el componente esté bien implementado. Patrón
// estándar documentado por la propia comunidad de Radix/Testing Library.
if (typeof Element !== "undefined") {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
}
