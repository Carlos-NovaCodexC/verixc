import { beforeEach, describe, expect, it, vi } from "vitest";
import { listMyOrders, saveMyOrder } from "./my-orders-storage";

describe("my-orders-storage", () => {
  beforeEach(() => localStorage.clear());

  it("guarda y lista las órdenes, la más reciente primero, sin duplicar el mismo token", () => {
    saveMyOrder({ accessToken: "a", eventName: "Navidad" });
    saveMyOrder({ accessToken: "b", eventName: "Año Nuevo" });
    saveMyOrder({ accessToken: "a", eventName: "Navidad" });
    expect(listMyOrders().map((o) => o.accessToken)).toEqual(["a", "b"]);
  });

  it("limita a 30 órdenes", () => {
    for (let i = 0; i < 35; i++) saveMyOrder({ accessToken: `t${i}`, eventName: "E" });
    expect(listMyOrders()).toHaveLength(30);
  });

  it("devuelve lista vacía si el contenido guardado está dañado", () => {
    localStorage.setItem("verixc.myOrders", "{no es json");
    expect(listMyOrders()).toEqual([]);
  });

  it("no revienta si localStorage no está disponible", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    expect(() => saveMyOrder({ accessToken: "x", eventName: "E" })).not.toThrow();
    expect(listMyOrders()).toEqual([]);
    vi.restoreAllMocks();
  });
});
