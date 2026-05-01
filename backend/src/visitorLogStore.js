const fs = require("fs");
const path = require("path");

class VisitorLogStore {
  constructor(options = {}) {
    this.filePath = options.filePath || path.join(__dirname, "visitor_logs.json");
    this.logs = [];
    this.isLoaded = false;
  }

  async load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const content = await fs.promises.readFile(this.filePath, "utf8");
        const allLogs = JSON.parse(content);

        // Performance Optimization: Only keep today's logs in memory
        const today = this.getTodayDate();
        this.logs = allLogs.filter(log => log.date === today);

        console.log(`Loaded ${this.logs.length} current logs (Total stored: ${allLogs.length})`);
      }
    } catch (err) {
      console.error("Failed to load visitor logs:", err);
      this.logs = [];
    }
    this.isLoaded = true;
  }

  async save() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        await fs.promises.mkdir(dir, { recursive: true });
      }

      // We still want to preserve the full history on disk, so we append or merge
      let allLogs = [];
      if (fs.existsSync(this.filePath)) {
        const content = await fs.promises.readFile(this.filePath, "utf8");
        allLogs = JSON.parse(content);
      }

      // Optimization: Use a Set for O(1) lookups instead of nested find()
      const existingIds = new Set(allLogs.map(l => l.visitor_log_id));
      const merged = [...allLogs];
      
      for (const log of this.logs) {
        if (!existingIds.has(log.visitor_log_id)) {
            merged.push(log);
            existingIds.add(log.visitor_log_id); // Prevent duplicates within this.logs too
        }
      }

      await fs.promises.writeFile(this.filePath, JSON.stringify(merged, null, 2), "utf8");
    } catch (err) {
      console.error("Failed to save visitor logs:", err);
    }
  }

  getTodayDate() {
    // Use Local Date (YYYY-MM-DD) instead of UTC to avoid midnight boundary issues
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  findToday(mobileNumber) {
    const today = this.getTodayDate();
    const numStr = String(mobileNumber).trim();
    const found = this.logs.find(log => log.mobile === numStr && log.date === today);
    console.log(`Checking log for ${numStr} on ${today}: ${found ? 'FOUND' : 'NOT FOUND'}`);
    return found;
  }

  async addEntry(entry) {
    const today = this.getTodayDate();
    const newEntry = {
      ...entry,
      mobile: String(entry.mobile).trim(),
      date: today,
      timestamp: new Date().toISOString()
    };
    
    // Avoid duplicates in memory before saving
    if (!this.logs.find(l => l.visitor_log_id === newEntry.visitor_log_id)) {
        this.logs.push(newEntry);
    }
    
    await this.save();
    return newEntry;
  }
}

module.exports = VisitorLogStore;
