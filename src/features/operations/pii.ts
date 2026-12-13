export function maskPhone(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  const last4 = digits.slice(-4);
  return `+91 ••••••${last4}`;
}

export function maskEmail(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return "•••";
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (!domain) return "•••";
  const visible = local.length > 1 ? local.slice(0, 2) : local.slice(0, 1);
  return `${visible}***@${domain}`;
}
