import type { PublicUser } from '@krikbuzz/shared';
import { hashPassword } from '../auth/password.js';
import type { AppConfig } from '../config.js';
import type { UserRepository } from '../repositories/userRepository.js';

export type SeedAdminResult =
  | { action: 'skipped' }
  | { action: 'seeded'; user: PublicUser };

export async function seedAdmin(
  userRepository: UserRepository,
  adminSeed: AppConfig['adminSeed'],
  bcryptRounds: number,
): Promise<SeedAdminResult> {
  if (!adminSeed) {
    return { action: 'skipped' };
  }

  const normalizedEmail = adminSeed.email.trim().toLowerCase();
  const passwordHash = await hashPassword(adminSeed.password, bcryptRounds);
  const user = await userRepository.upsertAdmin({
    email: normalizedEmail,
    passwordHash,
    name: adminSeed.name.trim(),
  });

  return { action: 'seeded', user };
}
