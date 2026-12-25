import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => value === 'true' || value === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_SSL: booleanFromEnv,
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  ADMIN_EMAIL: z.string().trim().toLowerCase().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).max(128).optional(),
  ADMIN_NAME: z.string().trim().min(1).max(80).optional(),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  GEMINI_API_KEY: z.string().min(1).optional(),
  COMMENTARY_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  CHAT_ASK_MODEL: z.string().trim().min(1).default('gemini-3.1-flash-lite'),
  COMMENTARY_MAX_PER_MIN: z.coerce.number().int().min(1).max(60).default(10),
  REDIS_URL: z.string().min(1).optional(),
  INSTANCE_ID: z.string().trim().min(1).optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  databaseUrl?: string;
  databaseSsl: boolean;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminSeed?: {
    email: string;
    password: string;
    name: string;
  };
  bcryptRounds: number;
  geminiApiKey?: string;
  commentaryModel: string;
  chatAskModel: string;
  commentaryMaxPerMin: number;
  redisUrl?: string;
  instanceId: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // Treat empty strings from .env templates as unset for optional fields.
  const normalized: NodeJS.ProcessEnv = { ...env };
  for (const key of [
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
    'ADMIN_NAME',
    'DATABASE_URL',
    'GEMINI_API_KEY',
    'REDIS_URL',
    'INSTANCE_ID',
  ] as const) {
    if (normalized[key] === '') {
      delete normalized[key];
    }
  }

  const parsed = envSchema.safeParse(normalized);
  if (!parsed.success) {
    const messages = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n- ${messages.join('\n- ')}`);
  }

  const data = parsed.data;

  if (data.NODE_ENV !== 'test' && !data.DATABASE_URL) {
    throw new Error('Invalid environment configuration:\n- DATABASE_URL: required outside test mode');
  }

  if (data.NODE_ENV === 'production' && data.JWT_SECRET.length < 32) {
    throw new Error(
      'Invalid environment configuration:\n- JWT_SECRET: must be at least 32 characters in production',
    );
  }

  const hasAnyAdminField = Boolean(data.ADMIN_EMAIL || data.ADMIN_PASSWORD || data.ADMIN_NAME);
  let adminSeed: AppConfig['adminSeed'];
  if (hasAnyAdminField) {
    if (!data.ADMIN_EMAIL || !data.ADMIN_PASSWORD || !data.ADMIN_NAME) {
      throw new Error(
        'Invalid environment configuration:\n- ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_NAME must all be set together',
      );
    }
    adminSeed = {
      email: data.ADMIN_EMAIL,
      password: data.ADMIN_PASSWORD,
      name: data.ADMIN_NAME,
    };
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    databaseUrl: data.DATABASE_URL,
    databaseSsl: data.DATABASE_SSL,
    jwtSecret: data.JWT_SECRET,
    jwtExpiresIn: data.JWT_EXPIRES_IN,
    adminSeed,
    bcryptRounds: data.BCRYPT_ROUNDS,
    geminiApiKey: data.GEMINI_API_KEY,
    commentaryModel: data.COMMENTARY_MODEL,
    chatAskModel: data.CHAT_ASK_MODEL,
    commentaryMaxPerMin: data.COMMENTARY_MAX_PER_MIN,
    redisUrl: data.REDIS_URL,
    instanceId: data.INSTANCE_ID ?? `instance-${data.PORT}`,
  };
}
