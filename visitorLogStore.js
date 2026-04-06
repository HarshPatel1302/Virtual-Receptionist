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

      // Merge current memory with disk (keeping most recent versions)
      const merged = [...allLogs];
      for (const log of this.logs) {
        if (!allLogs.find(l => l.visitor_log_id === log.visitor_log_id)) {
            merged.push(log);
        }
      }

      await fs.promises.writeFile(this.filePath, JSON.stringify(merged, null, 2), "utf8");
    } catch (err) {
      console.error("Failed to save visitor logs:", err);
    }
  }

  getTodayDate() {
    return new Date().toISOString().split("T")[0]; // YYYY-MM-DD
  }

  findToday(mobileNumber) {
    const today = this.getTodayDate();
    return this.logs.find(log => log.mobile === String(mobileNumber) && log.date === today);
  }

  async addEntry(entry) {
    const today = this.getTodayDate();
    const newEntry = {
      ...entry,
      mobile: String(entry.mobile),
      date: today,
      timestamp: new Date().toISOString()
    };
    this.logs.push(newEntry);
    await this.save();
    return newEntry;
  }
}

module.exports = VisitorLogStore;
