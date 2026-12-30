export interface EventFreeze {
  id: string;
  eventId: string;
  frozenAt: Date;
  freezeAt: Date;
  closeAt: Date;
  numbers: number[];
  numbersSha256: string;
  approvedOrdersCount: number;
  excludedOrdersCount: number;
  lateFreeze: boolean;
}

export interface FreezeParams {
  freezeAt: Date;
  closeAt: Date;
  lateFreeze: boolean;
}

/** El congelamiento se calculó con una fecha de sorteo que ya no es la vigente (el sorteo se pospuso). */
export class EventDateChangedError extends Error {
  constructor() {
    super("la fecha del sorteo cambió mientras se congelaba");
  }
}
