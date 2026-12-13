import crypto from "node:crypto";

export type NotificationChannelValue = "CONSOLE" | "EMAIL" | "SMS" | "WHATSAPP";

export interface NotificationDispatchRequest {
  channel: NotificationChannelValue;
  recipientMasked: string;
  subject: string;
  body: string;
  idempotencyKey: string;
}

export type NotificationDispatchResponse =
  | { ok: true; externalId: string; providerId: string }
  | { ok: false; error: string; retryable: boolean; providerId: string };

export interface NotificationProvider {
  readonly providerId: string;
  send(request: NotificationDispatchRequest): Promise<NotificationDispatchResponse>;
}

export type MockNotificationScenario = "success" | "fail_next" | "fail_always";

/**
 * Offline console/mock provider for Phase 9.
 * Never makes external network calls and never logs raw PII.
 */
export class MockNotificationProvider implements NotificationProvider {
  readonly providerId = "mock" as const;
  private scenario: MockNotificationScenario = "success";

  setScenario(mode: MockNotificationScenario) {
    this.scenario = mode;
  }

  getScenario(): MockNotificationScenario {
    return this.scenario;
  }

  async send(request: NotificationDispatchRequest): Promise<NotificationDispatchResponse> {
    if (this.scenario === "fail_next") {
      this.scenario = "success";
      return {
        ok: false,
        providerId: this.providerId,
        retryable: true,
        error: "Simulated transient mock delivery failure; retry from Notifications Outbox.",
      };
    }

    if (this.scenario === "fail_always") {
      return {
        ok: false,
        providerId: this.providerId,
        retryable: true,
        error: "Simulated persistent mock outage; safe to retry once healthy.",
      };
    }

    const digest = crypto
      .createHash("sha256")
      .update(request.idempotencyKey)
      .digest("hex")
      .slice(0, 12);

    console.info(
      `[MockNotificationProvider] channel=${request.channel} recipient=${request.recipientMasked} key=${request.idempotencyKey} ref=mock_${digest}`
    );

    return {
      ok: true,
      providerId: this.providerId,
      externalId: `mock_${digest}`,
    };
  }
}

const sharedMockNotificationProvider = new MockNotificationProvider();

export function getNotificationProvider(): NotificationProvider {
  // Real Email / SMS / WhatsApp providers stay disconnected until owner selection.
  return sharedMockNotificationProvider;
}

export function getMockNotificationProvider(): MockNotificationProvider {
  return sharedMockNotificationProvider;
}
