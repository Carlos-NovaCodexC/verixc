import { ReconcileIncomingTransfersUseCase } from "../application/reconcile-incoming-transfers.use-case";
import { PaymentWatcherScheduler } from "./payment-watcher.scheduler";

describe("PaymentWatcherScheduler", () => {
  const original = { ...process.env };
  afterEach(() => { process.env = { ...original }; });

  it("no corre en pruebas ni si está desactivado", async () => {
    const reconcile = { execute: jest.fn() } as unknown as ReconcileIncomingTransfersUseCase;
    process.env.NODE_ENV = "test";
    await new PaymentWatcherScheduler(reconcile).sweep();
    process.env.NODE_ENV = "production";
    process.env.PAYMENT_WATCHER_ENABLED = "false";
    await new PaymentWatcherScheduler(reconcile).sweep();
    expect(reconcile.execute).not.toHaveBeenCalled();
  });

  it("corre en producción, aísla errores y nunca solapa ciclos", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.PAYMENT_WATCHER_ENABLED;
    let release!: () => void;
    const reconcile = { execute: jest.fn().mockImplementation(() => new Promise<void>((r) => { release = r; })) } as unknown as ReconcileIncomingTransfersUseCase;
    const scheduler = new PaymentWatcherScheduler(reconcile);
    const first = scheduler.sweep();
    await scheduler.sweep(); // el anterior sigue corriendo
    expect(reconcile.execute).toHaveBeenCalledTimes(1);
    release();
    await first;

    (reconcile.execute as jest.Mock).mockRejectedValueOnce(new Error("rpc"));
    await expect(scheduler.sweep()).resolves.toBeUndefined();
  });
});
