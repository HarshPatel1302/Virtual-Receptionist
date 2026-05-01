require("dotenv").config();
const http = require("http");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = process.env.PORT || 3000;

async function testRegistrationFlow() {
  console.log("--- TESTING END-TO-END REGISTRATION FLOW ---");

  // Step 1: Simulate searching for a member (from Redis)
  const searchName = "Pathik Thumar";
  console.log(`1. Searching for resident: "${searchName}"...`);
  
  const searchResult = await makeRequest("/chat", { message: searchName });
  console.log("   Priya says:", searchResult.reply);

  if (!searchResult.reply.includes("Pathik Thumar")) {
    console.error("❌ FAILED: Resident not found or incorrectly matched.");
    return;
  }

  // Step 2: Simulate Final Registration Call (Simulating the tool call Priya would make)
  console.log("2. Simulating visitor registration tool call...");
  const registrationPayload = {
    toolName: "register_visitor",
    params: {
      visitor_name: "Test Visitor",
      visitor_mobile: "9876543210",
      coming_from: "Delivery",
      purpose: "Delivery",
      member_id: 193 // ID for Pathik Thumar
    }
  };

  const regResult = await makeRequest("/tool-execute", registrationPayload);
  console.log("   Registration Response:", JSON.stringify(regResult));

  if (regResult.success) {
    console.log("✅ SUCCESS: Registration process complete.");
    console.log("   Check server terminal for FCM Notification log.");
  } else {
    console.error("❌ FAILED: Registration tool execution failed.");
  }
}

async function makeRequest(path, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const options = {
      hostname: HOST,
      port: PORT,
      path: path,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        "Authorization": "Bearer mock-token"
      }
    };

    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on("end", () => resolve(JSON.parse(data)));
    });

    req.on("error", (e) => reject(e));
    req.write(payload);
    req.end();
  });
}

testRegistrationFlow();
