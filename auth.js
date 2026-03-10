// ============================================================
// JËLËL - Auth Routes
// POST /v1/auth/*
// ============================================================

import bcrypt from 'bcrypt'
import crypto from 'crypto'

const SALT_ROUNDS = 12

export async function authRoutes(fastify) {
  // ── POST /auth/register ──────────────────────────────────
  fastify.post('/register', {
    schema: {
      body: {
        type: 'object',
        required: ['email', 'password', 'shopName'],
        properties: {
          email:    { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          phone:    { type: 'string' },
          shopName: { type: 'string', minLength: 2 },
        },
      },
    },
  }, async (request, reply) => {
    const { email, password, phone, shopName } = request.body
    const client = await fastify.pg.connect()

    try {
      const exists = await client.query('SELECT id FROM users WHERE email = $1', [email])
      if (exists.rows.length > 0)
        return reply.status(409).send({ error: 'Cet email est déjà utilisé.' })

      const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)
      const shopSlug = shopName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')

      const { rows: [user] } = await client.query(
        `INSERT INTO users (email, phone, password_hash) VALUES ($1, $2, $3) RETURNING id`,
        [email, phone, passwordHash]
      )

      await client.query(
        `INSERT INTO sellers (user_id, shop_name, shop_slug) VALUES ($1, $2, $3)`,
        [user.id, shopName, shopSlug + '-' + user.id.slice(0, 6)]
      )

      const token = fastify.jwt.sign({ userId: user.id, email })
      const refreshToken = crypto.randomBytes(64).toString('hex')
      await client.query('UPDATE users SET refresh_token = $1 WHERE id = $2', [refreshToken, user.id])

      reply.status(201).send({ token, refreshToken })
    } finally {
      client.release()
    }
  })

  // ── POST /auth/login ─────────────────────────────────────
  fastify.post('/login', {
    schema: {
      body: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email:    { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { email, password } = request.body
    const { rows } = await fastify.pg.query(
      `SELECT u.id, u.email, u.password_hash, u.is_active, s.id AS seller_id, s.shop_name, s.shop_slug
       FROM users u JOIN sellers s ON s.user_id = u.id WHERE u.email = $1`,
      [email]
    )

    const user = rows[0]
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return reply.status(401).send({ error: 'Email ou mot de passe incorrect.' })

    if (!user.is_active)
      return reply.status(403).send({ error: 'Compte désactivé.' })

    const token = fastify.jwt.sign({ userId: user.id, sellerId: user.seller_id, email })
    const refreshToken = crypto.randomBytes(64).toString('hex')
    await fastify.pg.query('UPDATE users SET refresh_token = $1 WHERE id = $2', [refreshToken, user.id])

    reply.send({
      token,
      refreshToken,
      user: { id: user.id, email: user.email, sellerId: user.seller_id, shopName: user.shop_name },
    })
  })

  // ── POST /auth/refresh ───────────────────────────────────
  fastify.post('/refresh', async (request, reply) => {
    const { refreshToken } = request.body ?? {}
    if (!refreshToken) return reply.status(400).send({ error: 'refreshToken requis.' })

    const { rows } = await fastify.pg.query(
      `SELECT u.id, u.email, s.id AS seller_id
       FROM users u JOIN sellers s ON s.user_id = u.id
       WHERE u.refresh_token = $1 AND u.is_active = true`,
      [refreshToken]
    )
    const user = rows[0]
    if (!user) return reply.status(401).send({ error: 'Token invalide.' })

    const token = fastify.jwt.sign({ userId: user.id, sellerId: user.seller_id, email: user.email })
    const newRefreshToken = crypto.randomBytes(64).toString('hex')
    await fastify.pg.query('UPDATE users SET refresh_token = $1 WHERE id = $2', [newRefreshToken, user.id])

    reply.send({ token, refreshToken: newRefreshToken })
  })

  // ── POST /auth/logout ────────────────────────────────────
  fastify.post('/logout', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    await fastify.pg.query('UPDATE users SET refresh_token = NULL WHERE id = $1', [request.user.userId])
    reply.send({ message: 'Déconnecté.' })
  })
}
