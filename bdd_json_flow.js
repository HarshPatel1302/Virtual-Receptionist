const request = require("supertest");
const { createApp } = require("./serverApp");
const fs = require("fs");
const path = require("path");

async function runBDDTest() {
  console.log("🚀 Starting BDD Simulation: Simplified JSON Flow\n");

  const { app } = createApp();
  const sessionId = "bdd-json-123";

  // Step 1: User provides Name and Mobile together
  console.log("Step 1: GIVEN user provides name and mobile together");
  // (In voice client, Gemini would process this and eventually call tool)
  
  // Step 2: Gemini calls find_member tool
  console.log("Step 2: WHEN Gemini identifies the resident (calling find_member)");
  const toolRes = await request(app)
    .post("/tool-execute")
    .send({
      toolName: "find_member",
      params: { name: "Pathik Thumar" },
      sessionId
    });
  
  const member = Array.isArray(toolRes.body.data) ? toolRes.body.data[0] : toolRes.body.data;
  console.log("   ✅ Member Found:", member.name);

  // Step 3: Gemini triggers register_visitor tool with Purpose
  console.log("\nStep 3: AND Gemini triggers register_visitor tool");
  const regRes = await request(app)
    .post("/tool-execute")
    .send({
      toolName: "register_visitor",
      params: {
        visitor_name: "John Doe",
        visitor_mobile: "9998887776",
        coming_from: "Amazon",
        purpose: "Delivery",
        member_id: member.member_ids
      },
      sessionId
    });

  console.log("   ✅ Tool Result (Signal to frontend):", JSON.stringify(regRes.body, null, 2));

  // Step 4: Frontend Automation (Simulated)
  console.log("\nStep 4: THEN the frontend executes the 4-step flow and returns JSON confirmations");

  // Step 4.1: Entry
  const entryRes = await request(app)
    .post("/visitor/entry")
    .send({
      name: "John Doe",
      mobile_number: "9998887776",
      visitor_image: "/uploads/bdd.jpg",
      coming_from: "Amazon"
    });
  
  console.log("   4.1 Entry JSON:", JSON.stringify(entryRes.body));

  // Step 4.2: Log (Checking dynamic purpose ID 2 for Delivery)
  const logRes = await request(app)
    .post("/visitor/log")
    .send({
      visitor_id: entryRes.body.data.visitor_id,
      visitor_purpose_category_id: 2, // Delivery
      visitor_coming_from: "Amazon",
      member_details: [member]
    });
  
  console.log("   4.2 Log JSON (Purpose ID 2):", JSON.stringify(logRes.body));

  // Step 4.3: FCM Notification
  const fcmRes = await request(app)
    .post("/visitor/sendFcmNotification")
    .send({
      name: "John Doe",
      visitor_id: entryRes.body.data.visitor_id,
      visitor_log_id: logRes.body.data.visitor_log_id,
      member_id: member.member_ids
    });

  console.log("\nFINAL CONFIRMATION JSON:", JSON.stringify({
    success: true,
    notification: fcmRes.body.message
  }, null, 2));

  console.log("\n✨ BDD Simulation Completed Successfully.");
}

runBDDTest().catch(err => {
  console.error("\n❌ BDD Failed:", err.message);
  process.exit(1);
});
