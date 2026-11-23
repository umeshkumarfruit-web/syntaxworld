/**
 * Phase 9: PAYMENT_SECRETS_KEY rotation. Saare saved gateway secrets ko NAYI key se dobara encrypt karta hai.
 *
 * Steps (PowerShell, apps\backend mein):
 *   1. .env mein purani key ko PAYMENT_SECRETS_KEY_PREVIOUS mein daalo, nayi key PAYMENT_SECRETS_KEY mein
 *   2. npx tsx prisma/rotate-payment-secrets.ts            (pehle dry run: sirf ginti dikhata hai)
 *   3. npx tsx prisma/rotate-payment-secrets.ts --apply    (asli re-encrypt, ek transaction mein)
 *   4. Sab OK ho toh PAYMENT_SECRETS_KEY_PREVIOUS hata do aur API restart karo
 *
 * Secret values kabhi print nahi hoti. Database ka koi aur data nahi badalta.
 */
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { SecretBoxCore } from '../src/finance/crypto/secret-box';
import { secretAad } from '../src/finance/gateway/gateway-accounts.service';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const box = new SecretBoxCore(
    process.env.PAYMENT_SECRETS_KEY,
    process.env.PAYMENT_SECRETS_KEY_PREVIOUS,
  );
  if (!box.configured) throw new Error('PAYMENT_SECRETS_KEY is not set');

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string, max: 2 }),
  });
  try {
    const rows = await prisma.paymentGatewayAccount.findMany({
      select: {
        id: true,
        instituteId: true,
        branchId: true,
        env: true,
        keySecretEnc: true,
        webhookSecretEnc: true,
        prevWebhookSecretEnc: true,
      },
    });
    const re = (blob: string | null, aad: string) =>
      blob && box.needsRotation(blob) ? box.encrypt(box.decrypt(blob, aad), aad) : blob;

    let count = 0;
    const updates = rows
      .map((r) => {
        const kAad = secretAad(r, 'key_secret');
        const wAad = secretAad(r, 'webhook_secret');
        const data = {
          keySecretEnc: re(r.keySecretEnc, kAad) as string,
          webhookSecretEnc: re(r.webhookSecretEnc, wAad),
          prevWebhookSecretEnc: re(r.prevWebhookSecretEnc, wAad),
        };
        const changed =
          data.keySecretEnc !== r.keySecretEnc ||
          data.webhookSecretEnc !== r.webhookSecretEnc ||
          data.prevWebhookSecretEnc !== r.prevWebhookSecretEnc;
        if (changed) count++;
        return changed ? { id: r.id, data } : null;
      })
      .filter((u): u is NonNullable<typeof u> => u !== null);

    process.stdout.write(`Gateway accounts: ${rows.length}, need re-encryption: ${count}\n`);
    if (!apply) {
      process.stdout.write('Dry run. Run again with --apply to re-encrypt.\n');
      return;
    }
    await prisma.$transaction(
      updates.map((u) =>
        prisma.paymentGatewayAccount.update({ where: { id: u.id }, data: u.data }),
      ),
    );
    process.stdout.write(
      `Re-encrypted ${updates.length} account(s). You can now remove PAYMENT_SECRETS_KEY_PREVIOUS.\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: Error) => {
  // Sirf message: stack / values nahi (koi secret print na ho)
  process.stderr.write(`Rotation failed: ${e.message}\n`);
  process.exit(1);
});
