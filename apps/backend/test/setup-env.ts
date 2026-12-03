// E2E safety net: tests sirf *_test database par chal sakte hain - asli data kabhi nahi chhuenge.
import { config } from 'dotenv';

process.env.NODE_ENV = 'test';
config({ path: '.env.test', quiet: true, override: true });
// Ek baar kisi aur storage driver se poore tests: TEST_STORAGE_DRIVER=db npm run test:e2e
if (process.env.TEST_STORAGE_DRIVER) process.env.STORAGE_DRIVER = process.env.TEST_STORAGE_DRIVER;

const url = process.env.DATABASE_URL ?? '';
const dbName = url.split('/').pop()?.split('?')[0] ?? '';
if (!dbName.endsWith('_test')) {
  throw new Error(`Refusing to run e2e tests: database "${dbName}" is not a *_test database`);
}
