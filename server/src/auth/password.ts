import bcrypt from 'bcrypt';

export async function hashPassword(plainPassword: string, rounds: number): Promise<string> {
  return bcrypt.hash(plainPassword, rounds);
}

export async function verifyPassword(plainPassword: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, hash);
}
