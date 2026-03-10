// ============================================================
// JËLËL - Backend API Server
// Node.js + Fastify + PostgreSQL + Redis + BullMQ
// ============================================================

import Fastify from 'fastify'
import fastifyJwt from '@fastify/jwt'
import fastifyCors from '@fastify/cors'
import fastifyHelmet from '@fastify/helmet'
import fastifyRateLimit from '@fastify/rate-limit'
import fastifyMultipart from '@fastify/multipart'
import fastifyWebsocket from '@fastify/websocket'
import { fastifyPostgres } from '@fastify/postgres'
import { createClient } from 'redis'

import { env } from './config/env.js'
import { authRoutes } from './routes/auth.js'
import { productRoutes } from './routes/products.js'
import { orderRoutes } from './routes/orders.js'
import { liveRoutes } from './routes/lives.js'
import { paymentRoutes } from './routes/payments.js'
import { websocketHandler } from './routes/websocket.js'

export const app = Fastify({
  logger: {
    level: env.LOG_LEVEL,
    transport: env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
  },
  trustProxy: true,
})

// ─── Plugins ──────────────────────────────────────────────

await app.register(fastifyHelmet)
await app.register(fastifyCors, {
  origin: env.ALLOWED_ORIGINS.split(','),
  credentials: true,
})
await app.register(fastifyRateLimit, {
  max: 100,
  timeWindow: '1 minute',
  errorResponseBuilder: () => ({
    statusCode: 429,
    error: 'Too Many Requests',
    message: 'Trop de requêtes. Réessayez dans 1 minute.',
  }),
})
await app.register(fastifyJwt, {
  secret: env.JWT_SECRET,
  sign: { expiresIn: '15m' },
})
await app.register(fastifyMultipart, {
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
})
await app.register(fastifyWebsocket)
await app.register(fastifyPostgres, { connectionString: env.DATABASE_URL })

// ─── Redis ─────────────────────────────────────────────────

const redis = createClient({ url: env.REDIS_URL })
await redis.connect()
app.decorate('redis', redis)

app.addHook('onClose', async () => { await redis.quit() })

// ─── JWT Auth Hook ─────────────────────────────────────────

app.decorate('authenticate', async (request, reply) => {
  try {
    await request.jwtVerify()
  } catch {
    reply.status(401).send({ error: 'Non autorisé', message: 'Token invalide ou expiré.' })
  }
})

// ─── Routes ────────────────────────────────────────────────

await app.register(authRoutes,    { prefix: '/v1/auth' })
await app.register(productRoutes, { prefix: '/v1/products' })
await app.register(orderRoutes,   { prefix: '/v1/orders' })
await app.register(liveRoutes,    { prefix: '/v1/lives' })
await app.register(paymentRoutes, { prefix: '/v1/payments' })
await app.register(websocketHandler)

// ─── Health check ─────────────────────────────────────────

app.get('/health', async () => ({
  status: 'ok',
  app: 'jelel-api',
  version: '1.0.0',
  timestamp: new Date().toISOString(),
}))

// ─── Start ─────────────────────────────────────────────────

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' })
  app.log.info(`🚀 JËLËL API running on port ${env.PORT}`)
} catch (err) {
  app.log.error(err)
  process.exit(1)
}
