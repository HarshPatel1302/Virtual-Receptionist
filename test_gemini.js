require("dotenv").config();
const { GoogleGenerativeAI } = require("@google/generative-ai");

async function testGemini() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.error("FAILURE: GEMINI_API_KEY is not set in environment.");
    process.exit(1);
  }
  console.log("Testing Gemini API Key:", key.substring(0, 10) + "...");
  
  try {
    const genAI = new GoogleGenerativeAI(key);
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const result = await model.generateContent("Hello, are you there?");
    console.log("Response:", result.response.text());
    console.log("SUCCESS: Gemini API is working.");
  } catch (error) {
    console.error("FAILURE: Gemini API error:", error.message);
  }
}

testGemini();
