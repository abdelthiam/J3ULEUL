// ============================================================
// JËLËL - Environment Config
// ============================================================

import { z } from 'zod'
import 'dotenv/config'

const schema = z.object({
  NODE_ENV:          z.enum(['development', 'test', 'production']).default('development'),
  PORT:              z.coerce.number().default(3000),
  LOG_LEVEL:         z.string().default('info'),

  DATABASE_URL:      z.string().url(),
  REDIS_URL:         z.string().url().default('redis://localhost:6379'),

  JWT_SECRET:        z.string().min(32),
  API_URL:           z.string().url().default('https://api.jelel.sn'),

  ALLOWED_ORIGINS:   z.string().default('http://localhost:3001,https://app.jelel.sn'),

  // AWS
  AWS_REGION:        z.string().default('eu-west-1'),
  AWS_BUCKET_NAME:   z.string().default('jelel-assets'),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),

  // Wave
  WAVE_API_KEY:         z.string().optional(),
  WAVE_WEBHOOK_SECRET:  z.string().optional(),

  // Orange Money
  ORANGE_API_KEY:       z.string().optional(),
  ORANGE_API_URL:       z.string().default('https://api.orange.com/orange-money-webpay/sn/v1'),
  ORANGE_MERCHANT_KEY:  z.string().optional(),

  // Free Money
  FREE_API_KEY:         z.string().optional(),
  FREE_API_URL:         z.string().default('https://api.free.sn/payment'),
  FREE_CLIENT_ID:       z.string().optional(),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.format())
  process.exit(1)
}

export const env = parsed.data
