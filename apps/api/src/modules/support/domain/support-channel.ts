export type SupportChannelType = "WHATSAPP" | "TELEGRAM";

export interface SupportChannel {
  id: string;
  type: SupportChannelType;
  handle: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewSupportChannel {
  type: SupportChannelType;
  handle: string;
}
