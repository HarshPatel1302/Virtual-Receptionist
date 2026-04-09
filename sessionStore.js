const fs = require("fs");
const path = require("path");

class SessionStore {
  constructor(options = {}) {
    this.filePath = options.filePath || path.join(__dirname, "sessions.json");
    this.store = Object.create(null);
    this.isLoaded = false;
    this.saveTimeout = null;
    this.saveDelay = options.saveDelay || 5000; // Default 5 seconds
    this.isDirty = false;
    this.ttl = options.ttl || 15 * 60 * 1000; // 15 minutes
    
    // Periodically clean up expired sessions (not in test)
    if (process.env.NODE_ENV !== "test") {
      this.cleanupInterval = setInterval(() => this.cleanup(), 5 * 60 * 1000); // Every 5 mins
    } else {
      this.cleanupInterval = null;
    }
  }

  async load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const content = await fs.promises.readFile(this.filePath, "utf8");
        const loaded = JSON.parse(content);
        // Add lastUsed timestamp if missing
        const now = Date.now();
        for (const id in loaded) {
          loaded[id].lastUsed = loaded[id].lastUsed || now;
        }
        this.store = loaded;
        console.log(`Loaded ${Object.keys(this.store).length} sessions from ${this.filePath}`);
      }
    } catch (err) {
      console.error("Failed to load sessions:", err);
      this.store = Object.create(null);
    }
    this.isLoaded = true;
  }

  // Internal throttled save
  _scheduleSave() {
    this.isDirty = true;
    if (this.saveDelay === 0) {
      this.save();
      return;
    }
    if (this.saveTimeout) return;

    this.saveTimeout = setTimeout(async () => {
      await this.save();
      this.saveTimeout = null;
    }, this.saveDelay);
  }

  async save() {
    if (!this.isDirty || !this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        await fs.promises.mkdir(dir, { recursive: true });
      }
      await fs.promises.writeFile(this.filePath, JSON.stringify(this.store, null, 2), "utf8");
      this.isDirty = false;
      console.log("Sessions persisted to disk.");
    } catch (err) {
      console.error("Failed to save sessions:", err);
    }
  }

  get(sessionId) {
    if (!this.store[sessionId]) {
      this.store[sessionId] = { lastUsed: Date.now() };
      this.isDirty = true;
    } else {
      this.store[sessionId].lastUsed = Date.now();
    }
    return this.store[sessionId];
  }

  set(sessionId, data) {
    this.store[sessionId] = { ...data, lastUsed: Date.now() };
    this._scheduleSave();
  }

  destroy(sessionId) {
    if (this.store[sessionId]) {
      delete this.store[sessionId];
      this._scheduleSave();
      console.log(`Session ${sessionId} destroyed.`);
    }
  }

  cleanup() {
    const now = Date.now();
    let count = 0;
    for (const id in this.store) {
      if (now - this.store[id].lastUsed > this.ttl) {
        delete this.store[id];
        count++;
      }
    }
    if (count > 0) {
      console.log(`Cleaned up ${count} expired sessions.`);
      this._scheduleSave();
    }
  }

  // Mark session as updated and schedule a save
  markModified(sessionId) {
    if (this.store[sessionId]) {
      this.store[sessionId].lastUsed = Date.now();
    }
    this._scheduleSave();
  }

  // Simplified trigger-based save or we could use a debounced save
  async update(sessionId, updateFn) {
    const session = this.get(sessionId);
    updateFn(session);
    this._scheduleSave();
  }

  close() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
  }
}

module.exports = SessionStore;
