const { createClient } = require("redis");

class SessionStore {
  constructor(options = {}) {
    this.redisUrl = options.redisUrl || process.env.REDIS_URL || "redis://localhost:6379";
    this.client = null;
    this.ttl = options.ttl || 15 * 60;
    this.isConnected = false;

    this.localStore = Object.create(null);

    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 5 * 60 * 1000);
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
    if (this.localStore[sessionId]) {
      this.localStore[sessionId].lastUsed = Date.now();
      if (this.isConnected) {
        await this.set(sessionId, this.localStore[sessionId]);
      }
    }
  }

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
        console.warn("SessionStore: Redis quit skipped:", err?.message || err);
      }
    }
  }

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
