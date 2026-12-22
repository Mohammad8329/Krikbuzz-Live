import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import type { PublicUser } from '@krikbuzz/shared';

const tokenPayloadSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  role: z.enum(['fan', 'admin']),
});

export function signToken(user: PublicUser, secret: string, expiresIn: string): string {
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };

  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    secret,
    options,
  );
}

export function verifyToken(token: string, secret: string): PublicUser | null {
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    const parsed = tokenPayloadSchema.safeParse(decoded);
    if (!parsed.success) {
      return null;
    }

    return {
      id: parsed.data.sub,
      email: parsed.data.email,
      name: parsed.data.name,
      role: parsed.data.role,
    };
  } catch {
    return null;
  }
}
