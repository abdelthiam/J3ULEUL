// ============================================================
// JËLËL - WebSocket Handler
// Real-time: new_order, new_comment, stock_alert, payment_confirmed
// ============================================================

export async function websocketHandler(fastify) {
  // Map: sellerId → Set of WebSocket connections
  const rooms = new Map()

  fastify.decorate('wsManager', {
    emit(sellerId, event) {
      const sockets = rooms.get(sellerId)
      if (!sockets) return
      const msg = JSON.stringify(event)
      for (const ws of sockets) {
        if (ws.readyState === ws.OPEN) {
          ws.send(msg)
        }
      }
    }
  })

  fastify.get('/v1/lives/:id/stream', { websocket: true }, async (socket, request) => {
    // Authenticate via token in query string
    const { token } = request.query
    if (!token) { socket.close(4001, 'Token requis'); return }

    let user
    try {
      user = fastify.jwt.verify(token)
    } catch {
      socket.close(4001, 'Token invalide'); return
    }

    const { sellerId } = user
    const { id: sessionId } = request.params

    // Verify this session belongs to the seller
    const { rows } = await fastify.pg.query(
      'SELECT id FROM live_sessions WHERE id = $1 AND seller_id = $2',
      [sessionId, sellerId]
    )
    if (!rows[0]) { socket.close(4004, 'Session introuvable'); return }

    // Register connection
    if (!rooms.has(sellerId)) rooms.set(sellerId, new Set())
    rooms.get(sellerId).add(socket)

    fastify.log.info({ sellerId, sessionId }, 'WebSocket client connected')

    socket.send(JSON.stringify({ type: 'connected', data: { sessionId } }))

    socket.on('message', (msg) => {
      try {
        const { type } = JSON.parse(msg.toString())
        if (type === 'ping') socket.send(JSON.stringify({ type: 'pong' }))
      } catch {}
    })

    socket.on('close', () => {
      rooms.get(sellerId)?.delete(socket)
      fastify.log.info({ sellerId }, 'WebSocket client disconnected')
    })
  })
}
