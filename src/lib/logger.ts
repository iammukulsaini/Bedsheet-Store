const REDACT_KEY_PATTERN =
  /(secret|password|token|authorization|cookie|apikey|api_key|keysecret|signature|database_url)/i;

const EMAIL_PATTERN = /([a-zA-Z0-9._%+-])([a-zA-Z0-9._%+-]*)(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const INDIAN_PHONE_PATTERN = /\b(?:\+?91[-\s]?)?([6-9]\d{5})(\d{4})\b/g;
const BEARER_PATTERN = /(Bearer|O-Bearer|Basic)\s+[A-Za-z0-9._+/=-]+/gi;

export function redactString(raw: string): string {
  return raw
    .replace(BEARER_PATTERN, "$1 [REDACTED]")
    .replace(EMAIL_PATTERN, (_m, first: string, _rest: string, domain: string) => `${first}***${domain}`)
    .replace(INDIAN_PHONE_PATTERN, (_m, _prefix: string, last4: string) => `+91 ••••••${last4}`);
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[Truncated]";
  if (value === null || value === undefined) return value;

  if (typeof value === "string") {
    return redactString(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogValue(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (REDACT_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeLogValue(v, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

function emitLog(
  level: "info" | "warn" | "error",
  event: string,
  meta?: Record<string, unknown>
) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ? { meta: sanitizeLogValue(meta) } : {}),
  };

  const line = JSON.stringify(payload);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export function logInfo(event: string, meta?: Record<string, unknown>) {
  emitLog("info", event, meta);
}

export function logWarn(event: string, meta?: Record<string, unknown>) {
  emitLog("warn", event, meta);
}

export function logError(event: string, error: unknown, meta?: Record<string, unknown>) {
  emitLog("error", event, {
    ...meta,
    error: sanitizeLogValue(error),
  });
}
