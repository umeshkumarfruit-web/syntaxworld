import { z } from 'zod';

/**
 * Saari environment settings yahin validate hoti hain.
 * Koi value galat ya missing ho toh app start hi nahi hogi (fail fast).
 * Error message mein sirf setting ka NAAM aata hai, value kabhi nahi (secrets leak na hon).
 */
const duration = z.string().regex(/^\d+[smhd]$/, 'format: 15m, 30d, 3600s');
const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes encoded as base64');

/** Khaali value (`KEY=`) = set nahi */
const blankToUndef = <T extends z.ZodTypeAny>(t: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), t);

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .refine(
      (v) => v.startsWith('postgresql://') || v.startsWith('postgres://'),
      'must be a postgresql:// URL',
    ),
  JWT_ACCESS_SECRET: z.string().min(32, 'at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: duration.default('15m'),
  JWT_REFRESH_EXPIRES_IN: duration.default('30d'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  SWAGGER_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** General API limit per IP per minute. Login/register/forgot ki sakht limits code mein fixed hain. */
  THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().min(10).max(100_000).default(120),
  /**
   * Rate limit ginti kahan: memory (ek server) ya db (Vercel / kai instances - sab ek hi ginti).
   * Set na ho toh Vercel par db, warna memory.
   */
  RATE_LIMIT_STORE: z
    .enum(['memory', 'db'])
    .default(process.env.VERCEL ? 'db' : 'memory'),
  STORAGE_DRIVER: z.enum(['local', 's3', 'db']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('../../storage'),
  /** STORAGE_DRIVER=s3: S3-compatible bucket (Cloudflare R2 / Backblaze B2 / AWS S3) */
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Upload limit (MB) - images / PDF */
  /** Vercel Blob store (private): big files go straight from the app to Blob, not through the API */
  BLOB_READ_WRITE_TOKEN: z.string().min(20).optional(),
  UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(50).default(10),
  /** Upload limit (MB) for MP4 lesson videos (multer hard cap is 200MB) */
  VIDEO_UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(200).default(100),
  /** Student (sirf student role) ki kul file jagah (MB). Bharne par purani file hatani hogi. */
  UPLOAD_QUOTA_STUDENT_MB: z.coerce.number().int().min(10).max(100_000).default(500),
  /** 24 ghante mein kitni files upload (student / staff) - storage bharne wale spam se bachav */
  UPLOAD_DAILY_LIMIT_STUDENT: z.coerce.number().int().min(1).max(10_000).default(40),
  UPLOAD_DAILY_LIMIT_STAFF: z.coerce.number().int().min(1).max(100_000).default(500),
  /** Ek server par ek saath memory mein chal rahe uploads ka kul size (MB) - memory crash se bachav */
  UPLOAD_INFLIGHT_MAX_MB: z.coerce.number().int().min(50).max(4_000).default(400),
  /**
   * Admin panel (Next.js) -> backend: shared secret. Panel asli browser IP `x-sw-client-ip` mein
   * bhejta hai; backend use tabhi maanta hai jab yeh secret match ho (warna koi bhi IP likh deta).
   */
  PROXY_SHARED_SECRET: blankToUndef(z.string().min(32).optional()),
  /** Antivirus (ClamAV clamd). Set na ho toh scan band. Videos scan nahi hote (bahut bade). */
  CLAMAV_HOST: blankToUndef(z.string().optional()),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  /** Lifetime of signed media URLs (seconds) */
  MEDIA_URL_TTL_SEC: z.coerce.number().int().min(60).max(86_400).default(3600),
  /** Password reset jaise messages: none = bhejo hi nahi; dev-outbox = local file (sirf dev/test) */
  MESSAGE_DRIVER: z.enum(['none', 'dev-outbox', 'smtp']).default('none'),
  /** MESSAGE_DRIVER=smtp: email (Gmail app password, Brevo, Zoho...). Password reset OTP isi se. */
  SMTP_HOST: blankToUndef(z.string().optional()),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: blankToUndef(z.string().optional()),
  SMTP_PASS: blankToUndef(z.string().optional()),
  /** "Syntax World <no-reply@example.com>" (na ho toh SMTP_USER) */
  SMTP_FROM: blankToUndef(z.string().optional()),
  /**
   * Meta WhatsApp Cloud API (delete-confirmation OTP Super Admin ke WhatsApp par).
   * Teeno (token, phone number id, template) hon tabhi WhatsApp chalta hai.
   */
  WHATSAPP_ACCESS_TOKEN: blankToUndef(z.string().min(20).optional()),
  WHATSAPP_PHONE_NUMBER_ID: blankToUndef(
    z
      .string()
      .regex(/^\d{5,30}$/)
      .optional(),
  ),
  /** Meta mein approved "Authentication" template ka naam (body mein {{1}} = code, copy-code button) */
  WHATSAPP_OTP_TEMPLATE: blankToUndef(
    z
      .string()
      .regex(/^[a-z0-9_]{1,512}$/)
      .optional(),
  ),
  WHATSAPP_TEMPLATE_LANG: blankToUndef(z.string().default('en')),
  WHATSAPP_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default('v23.0'),
  /**
   * Phase 9: payment gateway secrets ko encrypt karne wali key (AES-256-GCM).
   * 32 random bytes, base64. Nahi hai toh gateway settings save nahi hongi (503), baaki app chalegi.
   */
  PAYMENT_SECRETS_KEY: base64Key32.optional(),
  /** Key rotation ke dauran purani key (sirf decrypt ke liye). Rotation ke baad hata dein. */
  PAYMENT_SECRETS_KEY_PREVIOUS: base64Key32.optional(),
  /** Bahar se dikhne wala API address (webhook URL dikhane ke liye), jaise https://api.example.com */
  PUBLIC_API_URL: z
    .string()
    .url()
    .transform((v) => v.replace(/\/+$/, ''))
    .optional(),
  /**
   * Phase 10: cron jobs (scheduled announcements, fee/class reminders). Tests mein false -
   * wahan jobs seedha call hote hain. Kai server instances: advisory lock ek hi ko chalne deta hai.
   */
  SCHEDULER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /**
   * Phone push (lock screen / home screen): Firebase service account JSON, base64 mein.
   * Nahi hai toh push band; in-app notifications pehle jaise chalte rahenge.
   */
  FCM_SERVICE_ACCOUNT_B64: z.string().min(20).optional(),
  /** Live (asli paise) gateway accounts activate karne ki ijazat. Default: band. */
  PAYMENTS_LIVE_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = result.data;
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error(
      'Invalid environment configuration:\n  - JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET',
    );
  }
  if (env.NODE_ENV === 'production' && env.MESSAGE_DRIVER === 'dev-outbox') {
    throw new Error(
      'Invalid environment configuration:\n  - MESSAGE_DRIVER=dev-outbox is not allowed in production',
    );
  }
  if (env.MESSAGE_DRIVER === 'smtp' && !(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS)) {
    throw new Error(
      'Invalid environment configuration:\n  - MESSAGE_DRIVER=smtp needs SMTP_HOST, SMTP_USER and SMTP_PASS',
    );
  }
  const wa = [env.WHATSAPP_ACCESS_TOKEN, env.WHATSAPP_PHONE_NUMBER_ID, env.WHATSAPP_OTP_TEMPLATE];
  if (wa.some(Boolean) && !wa.every(Boolean)) {
    throw new Error(
      'Invalid environment configuration:\n  - WhatsApp needs WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_OTP_TEMPLATE together',
    );
  }
  if (
    env.PAYMENT_SECRETS_KEY &&
    env.PAYMENT_SECRETS_KEY_PREVIOUS &&
    env.PAYMENT_SECRETS_KEY === env.PAYMENT_SECRETS_KEY_PREVIOUS
  ) {
    throw new Error(
      'Invalid environment configuration:\n  - PAYMENT_SECRETS_KEY_PREVIOUS must differ from PAYMENT_SECRETS_KEY',
    );
  }
  if (env.PAYMENT_SECRETS_KEY_PREVIOUS && !env.PAYMENT_SECRETS_KEY) {
    throw new Error(
      'Invalid environment configuration:\n  - PAYMENT_SECRETS_KEY_PREVIOUS requires PAYMENT_SECRETS_KEY',
    );
  }
  return env;
}
