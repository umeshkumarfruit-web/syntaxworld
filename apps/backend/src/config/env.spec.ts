import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
};

describe('validateEnv', () => {
  it('accepts a valid config and applies safe defaults', () => {
    const env = validateEnv(valid);
    expect(env.HOST).toBe('127.0.0.1');
    expect(env.PORT).toBe(4000);
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.CORS_ORIGINS).toEqual([]);
  });

  it('parses CORS_ORIGINS list', () => {
    const env = validateEnv({ ...valid, CORS_ORIGINS: 'http://localhost:3001, http://a.test' });
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3001', 'http://a.test']);
  });

  it('rejects missing DATABASE_URL', () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => validateEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects short JWT secret', () => {
    expect(() => validateEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('rejects identical access and refresh secrets', () => {
    expect(() => validateEnv({ ...valid, JWT_REFRESH_SECRET: valid.JWT_ACCESS_SECRET })).toThrow(
      /must differ/,
    );
  });

  it('never puts secret values in the error message', () => {
    const secret = 'super-secret-value';
    try {
      validateEnv({ ...valid, JWT_ACCESS_SECRET: secret });
      throw new Error('should have thrown');
    } catch (e) {
      expect((e as Error).message).not.toContain(secret);
    }
  });
});
