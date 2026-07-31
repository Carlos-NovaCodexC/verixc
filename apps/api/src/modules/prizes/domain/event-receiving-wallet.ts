export interface EventReceivingWallet {
  id: string;
  eventId: string;
  address: string;
  label: string | null;
  isActive: boolean;
  createdByUserId: string | null;
  createdAt: Date;
  deactivatedAt: Date | null;
}

export interface NewEventReceivingWallet {
  eventId: string;
  address: string;
  label: string | null;
  createdByUserId: string;
}
