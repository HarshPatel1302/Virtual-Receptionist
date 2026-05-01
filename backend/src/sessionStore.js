const { createClient } = require("redis");

class SessionStore {
  constructor(options = {}) {
    this.redisUrl = options.redisUrl || process.env.REDIS_URL || "redis://localhost:6379";
    this.client = null;
    this.ttl = options.ttl || 15 * 60; // Default 15 minutes in seconds
    this.isConnected = false;
    
    // Fallback in-memory store if Redis is unavailable
    this.localStore = Object.create(null);

    // Periodic cleanup for localStore to prevent memory leaks
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 5 * 60 * 1000); // Every 5 minutes
    // Don't keep the process alive just for cleanup.
    this.cleanupInterval.unref?.();
  }

  async connect() {
    if (process.env.DISABLE_REDIS === "true" || process.env.NODE_ENV === "test") {
      this.isConnected = false;
      return;
    }

    try {
      this.client = createClient({ 
        url: this.redisUrl,
        socket: {
          reconnectStrategy: false,
          connectTimeout: Number(process.env.REDIS_CONNECT_TIMEOUT_MS) || 500,
        }
      });
      this.client.on("error", (err) => console.error("Redis Client Error", err.message));
      await this.client.connect();
      this.isConnected = true;
      console.log(`Connected to Redis at ${this.redisUrl}`);
    } catch (err) {
      console.warn("Failed to connect to Redis, falling back to in-memory session store.", err.message);
      this.isConnected = false;
    }
  }

  async get(sessionId) {
    if (this.isConnected) {
      const data = await this.client.get(`session:${sessionId}`);
      if (data) {
        await this.client.expire(`session:${sessionId}`, this.ttl);
        const parsed = JSON.parse(data);
        parsed.lastUsed = Date.now();
        this.localStore[sessionId] = parsed;
        return parsed;
      }
    }
    
    // Fallback or new session
    if (!this.localStore[sessionId]) {
      this.localStore[sessionId] = { lastUsed: Date.now() };
    } else {
      this.localStore[sessionId].lastUsed = Date.now();
    }
    return this.localStore[sessionId];
  }

  async set(sessionId, data) {
    const sessionData = { ...data, lastUsed: Date.now() };
    
    if (this.isConnected) {
      await this.client.set(`session:${sessionId}`, JSON.stringify(sessionData), {
        EX: this.ttl
      });
    } else {
      this.localStore[sessionId] = sessionData;
    }
  }

  async destroy(sessionId) {
    if (this.isConnected) {
      await this.client.del(`session:${sessionId}`);
    }
    if (this.localStore[sessionId]) {
      delete this.localStore[sessionId];
    }
    console.log(`Session ${sessionId} destroyed.`);
  }

  async markModified(sessionId) {
    // In Redis, 'markModified' is essentially a refresh of the TTL, 
    // but since our sessions are often mutated as objects in JS,
    // we need to ensure the updated object is actually saved.
    // However, the current code pattern usually calls markModified AFTER changing the session object.
    // To support that pattern with Redis, we'd need to re-SET the whole object.
    
    // Better pattern: fetch, modify, save.
    // But for compatibility with existing code:
    if (this.localStore[sessionId]) {
      this.localStore[sessionId].lastUsed = Date.now();
      if (this.isConnected) {
        await this.set(sessionId, this.localStore[sessionId]);
      }
    }
  }

  // This is used in the voice handler to ensure the session object is updated
  async saveSession(sessionId, session) {
    await this.set(sessionId, session);
  }

  async close() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    if (this.client && this.isConnected) {
      try {
        await this.client.quit();
      } catch (err) {
        // Redis client may already be closed if connect() failed.
        console.warn("SessionStore: Redis quit skipped:", err?.message || err);
      }
    }
  }

  // Compatibility methods (noop or simplified)
  async load() { /* No-op for Redis */ }
  async save() { /* No-op for Redis */ }
  
  cleanup() {
    const now = Date.now();
    const expiryMs = this.ttl * 1000;
    let count = 0;
    
    for (const sid in this.localStore) {
      if (now - this.localStore[sid].lastUsed > expiryMs) {
        delete this.localStore[sid];
        count++;
      }
    }
    
    if (count > 0) {
      console.log(`SessionStore: Cleaned up ${count} expired local sessions.`);
    }
  }
}

module.exports = SessionStore;
