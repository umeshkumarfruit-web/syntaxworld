// dist/vercel.js (nest build ka CJS output, decorator metadata ke saath) + saari ESM dependencies
// -> ek CJS file api/_server.cjs. Isse Vercel runtime par require(ESM) ki zaroorat nahi padti.
import { mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

// Native modules aur Nest ke optional packages (jo install nahi hain, sirf try/catch mein load hote hain)
const external = [
  'argon2',
  'pg-native',
  '@nestjs/microservices',
  '@nestjs/microservices/*',
  '@nestjs/websockets',
  '@nestjs/websockets/*',
  '@fastify/static',
  '@fastify/view',
  'class-transformer/storage',
  '@grpc/*',
  'kafkajs',
  'mqtt',
  'nats',
  'ioredis',
  'amqplib',
  'amqp-connection-manager',
];

await build({
  entryPoints: ['dist/vercel.js'],
  outfile: 'api/_server.cjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external,
  keepNames: true,
  // ESM packages import.meta.url / dirname use karte hain: CJS bundle mein yeh file ke path se aate hain
  banner: {
    js: "const __bundleUrl = require('node:url').pathToFileURL(__filename).href;",
  },
  define: {
    'import.meta.url': '__bundleUrl',
    'import.meta.dirname': '__dirname',
    'import.meta.filename': '__filename',
  },
  logLevel: 'warning',
});
// Vercel "Other" preset ko ek output folder chahiye; saari requests rewrite se api/ par jaati hain
mkdirSync('public', { recursive: true });
writeFileSync('public/.keep', '');
console.log('Bundled api/_server.cjs');
