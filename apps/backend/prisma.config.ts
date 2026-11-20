// Prisma 7 config: schema, migrations aur DB URL yahin se aate hain (schema.prisma mein URL nahi hota).
// DATABASE_URL .env se aata hai. Test DB ke liye: $env:DOTENV_CONFIG_PATH='.env.test'
import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
