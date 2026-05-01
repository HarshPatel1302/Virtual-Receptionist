require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = process.env.PORT || 3000;
const URL = `http://${HOST}:${PORT}/reload-data`;
const DATA_FILE = path.join(__dirname, "..", "member_details.json");

async function seedFullDatabase() {
  console.log("--- SEEDING FULL RESIDENT DATABASE ---");
  
  if (!fs.existsSync(DATA_FILE)) {
    console.error(`❌ ERROR: Baseline file not found at ${DATA_FILE}`);
    return;
  }

  try {
    const rawData = fs.readFileSync(DATA_FILE, "utf8");
    const testData = JSON.parse(rawData);
    const count = testData.member_details ? testData.member_details.length : 0;
    
    console.log(`Read ${count} members from file. Sending to ${URL}...`);

    const payload = JSON.stringify(testData);
    
    const options = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        "Authorization": "Bearer mock-token" 
      }
    };

    const req = http.request(URL, options, (res) => {
      let responseBody = "";
      res.on("data", (chunk) => responseBody += chunk);
      res.on("end", () => {
        if (res.statusCode === 200) {
          const result = JSON.parse(responseBody);
          console.log(`✅ SUCCESS: ${result.totalMembers} members synced to Redis!`);
          console.log("Priya's brain is now fully updated.");
        } else {
          console.error(`❌ FAILED: Status ${res.statusCode}`);
          console.log("Response:", responseBody);
        }
      });
    });

    req.on("error", (e) => {
      console.error("❌ CONNECTION ERROR:", e.message);
    });

    req.write(payload);
    req.end();

  } catch (err) {
    console.error("❌ FILE ERROR:", err.message);
  }
}

seedFullDatabase();
