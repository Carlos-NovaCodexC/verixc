import { SupportChannelType } from "./support-channel";

export function buildSupportLink(type: SupportChannelType, handle: string): string {
  return type === "WHATSAPP" ? `https://wa.me/${handle}` : `https://t.me/${handle}`;
}
