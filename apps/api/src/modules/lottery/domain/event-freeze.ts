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
