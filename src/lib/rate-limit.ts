export function getClientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

export class SlidingWindowIpLimiter {
  private readonly attemptsByIp = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxAttempts: number;

  constructor(windowMs = 5 * 60 * 1000, maxAttempts = 15) {
    this.windowMs = windowMs;
    this.maxAttempts = maxAttempts;
  }

  isRateLimited(request: Request): boolean {
    const ipKey = getClientIpFromRequest(request);
    const now = Date.now();
    const windowStart = now - this.windowMs;
    const recent = (this.attemptsByIp.get(ipKey) ?? []).filter((ts) => ts > windowStart);

    if (recent.length >= this.maxAttempts) {
      this.attemptsByIp.set(ipKey, recent);
      return true;
    }

    recent.push(now);
    this.attemptsByIp.set(ipKey, recent);
    return false;
  }
}
