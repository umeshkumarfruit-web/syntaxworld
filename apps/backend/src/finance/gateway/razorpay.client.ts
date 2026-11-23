import { Injectable, Logger } from '@nestjs/common';

export type CredentialCheck =
  | { ok: true }
  | {
      ok: false;
      reason: 'invalid_credentials' | 'unreachable' | 'unexpected';
      httpStatus?: number;
    };

/** Razorpay payment entity ka woh hissa jo hum use karte hain */
export interface RzpPayment {
  id: string;
  order_id: string | null;
  amount: number; // paise
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method?: string | null;
  error_description?: string | null;
}

export interface RzpOrder {
  id: string;
  amount: number;
  currency: string;
  status: 'created' | 'attempted' | 'paid';
}

export interface RzpCreds {
  keyId: string;
  keySecret: string;
}

/** Network / Razorpay error. `status` = HTTP status (0 = network). Secret kabhi message mein nahi. */
export class RazorpayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`Razorpay request failed (${status} ${code})`);
  }
}

const API = 'https://api.razorpay.com/v1';
const TIMEOUT_MS = 10_000;

/**
 * Razorpay REST API ka chhota wrapper (official API, koi extra SDK nahi).
 * Tests mein ise override karte hain, isliye asli Razorpay ko kabhi call nahi hota.
 * Secret sirf Authorization header mein jaata hai; kabhi log nahi hota.
 */
@Injectable()
export class RazorpayClient {
  private readonly logger = new Logger(RazorpayClient.name);

  private auth(keyId: string, keySecret: string): string {
    return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  }

  /**
   * Harmless read call (orders list, count=1). Paise ka koi lena-dena nahi.
   * 200 = keys sahi; 401 = keys galat.
   */
  async checkCredentials(keyId: string, keySecret: string): Promise<CredentialCheck> {
    try {
      const res = await fetch(`${API}/orders?count=1`, {
        method: 'GET',
        headers: { Authorization: this.auth(keyId, keySecret), Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return { ok: true };
      if (res.status === 401) return { ok: false, reason: 'invalid_credentials', httpStatus: 401 };
      this.logger.warn(`Razorpay credential check returned HTTP ${res.status} for ${keyId}`);
      return { ok: false, reason: 'unexpected', httpStatus: res.status };
    } catch (e) {
      this.logger.warn(`Razorpay unreachable during credential check: ${(e as Error).name}`);
      return { ok: false, reason: 'unreachable' };
    }
  }

  private async call<T>(c: RzpCreds, method: 'GET' | 'POST', path: string, body?: unknown) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: this.auth(c.keyId, c.keySecret),
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      this.logger.warn(
        `Razorpay unreachable: ${method} ${path.split('?')[0]} ${(e as Error).name}`,
      );
      throw new RazorpayError(0, 'unreachable');
    }
    if (!res.ok) {
      let code = 'error';
      try {
        const j = (await res.json()) as { error?: { code?: string } };
        code = j.error?.code ?? code;
      } catch {
        /* body JSON nahi */
      }
      this.logger.warn(`Razorpay ${method} ${path.split('?')[0]} -> HTTP ${res.status} ${code}`);
      throw new RazorpayError(res.status, code);
    }
    return (await res.json()) as T;
  }

  /** Orders API. amount paise mein. receipt max 40 chars. */
  createOrder(
    c: RzpCreds,
    o: { amountPaise: number; receipt: string; notes: Record<string, string> },
  ): Promise<RzpOrder> {
    return this.call<RzpOrder>(c, 'POST', '/orders', {
      amount: o.amountPaise,
      currency: 'INR',
      receipt: o.receipt,
      notes: o.notes,
    });
  }

  fetchPayment(c: RzpCreds, paymentId: string): Promise<RzpPayment> {
    return this.call<RzpPayment>(c, 'GET', `/payments/${encodeURIComponent(paymentId)}`);
  }

  async fetchOrderPayments(c: RzpCreds, orderId: string): Promise<RzpPayment[]> {
    const r = await this.call<{ items: RzpPayment[] }>(
      c,
      'GET',
      `/orders/${encodeURIComponent(orderId)}/payments`,
    );
    return r.items ?? [];
  }

  /** Authorized payment ko capture karna (agar account par auto-capture band ho) */
  capturePayment(c: RzpCreds, paymentId: string, amountPaise: number): Promise<RzpPayment> {
    return this.call<RzpPayment>(c, 'POST', `/payments/${encodeURIComponent(paymentId)}/capture`, {
      amount: amountPaise,
      currency: 'INR',
    });
  }
}
