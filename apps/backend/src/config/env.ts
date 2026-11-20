import { z } from 'zod';

/**
 * Saari environment settings yahin validate hoti hain.
 * Koi value galat ya missing ho toh app start hi nahi hogi (fail fast).
 * Error message mein sirf setting ka NAAM aata hai, value kabhi nahi (secrets leak na hon).
 */
const duration = z.string().regex(/^\d+[smhd]$/, 'format: 15m, 30d, 3600s');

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
  STORAGE_DRIVER: z.enum(['local']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('../../storage'),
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
  return env;
}
