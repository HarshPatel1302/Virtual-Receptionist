make one instruction file so follow it strictly. write following prompt in it and never edit this file and always follow these instructions. and don't anything from following text and never add your words in it. Build a Virtual Assistant chatbot with the following complete specifications.

=======================================================
PROJECT OVERVIEW
=======================================================
A conversational Virtual Assistant where users can ask 
for member details by name. The Virtual Assistant 
searches a local JSON file and returns member 
information instantly without any LLM API call for 
search. LLM is used ONLY for natural conversational 
replies.

=======================================================
TECH STACK
=======================================================
- Runtime:    Node.js
- Framework:  Express.js
- Frontend:   Single HTML file (vanilla JS, no framework)
- Fuzzy Search: fuse.js
- LLM API:    Google Gemini API (gemini-2.5-flash)
- Data:       member_details.json (in root directory)

=======================================================
PROJECT STRUCTURE
=======================================================
root/
├── member_details.json     ← your data file
├── server.js               ← main backend
├── memberIndex.js          ← all search logic
├── responseBuilder.js      ← formats responses
├── .env                    ← GEMINI_API_KEY
└── public/
    └── index.html          ← chat UI

=======================================================
JSON STRUCTURE (for reference)
=======================================================
{
  "member_details": [
    {
      "name": "Kavita Kawale",
      "unit_id": 73,
      "member_ids": 390,
      "email": "kavita@midasit.com",
      "mobile_number": "9930265826",
      "building_unit": "Kavita Kawale",
      "member_old_sso_id": 100252
    }
  ]
}

Note: Some records have multiple names in one field 
separated by commas like:
"Pathik Thumar, Mr. Prathik Thumar, Mr. Chathur Thumar"
These must be split and indexed individually.

=======================================================
FILE 1: memberIndex.js
=======================================================
This file loads and indexes the JSON at startup.

IMPLEMENT these exact functions:

1. normalizeName(name)
   - Convert to lowercase
   - Strip prefixes: Mr. Mrs. Ms. Miss. M/s. mr mrs 
     (with or without dot, with or without space)
   - Remove special characters except letters, 
     numbers, spaces
   - Trim whitespace
   - Return cleaned string

2. expandMembers(data)
   - Loop through all member_details
   - For each record, check if name contains comma
   - If yes, split by comma into individual names
   - For each individual name, create a copy of the 
     record with an added field "searchName" = 
     that individual name
   - If no comma, searchName = name
   - Return flat array of all expanded records

3. buildIndex(expanded)
   - Create memberMap object (HashMap)
   - For each expanded record:
     - key = normalizeName(record.searchName)
     - memberMap[key] = array of matching records
     - Also index by first name token alone
     - Also index by last name token alone
   - Build Fuse.js instance with:
     - keys: ['searchName']
     - threshold: 0.35
     - ignoreLocation: true
     - minMatchCharLength: 3
   - Export: memberMap, fuse, normalizeName

4. findMember(userMessage)
   - Step 1: normalize the full userMessage
   - Step 2: Exact match
     Try full normalized message against memberMap
     If found → return { results, confidence: 'exact' }
   - Step 3: Token match
     Split normalized message into words
     Try every 1-word, 2-word, 3-word combination
     Start from longest combination first
     If memberMap has that key → return { results, 
     confidence: 'partial' }
   - Step 4: Last name only search
     Try last word of message against memberMap
     If found → return { results, confidence: 'lastname' }
   - Step 5: Fuzzy search
     Run fuse.search(userMessage, { limit: 5 })
     Filter results where score < 0.4
     If found → return { results, confidence: 'fuzzy' }
   - Step 6: No match
     Return { results: null, confidence: 'none' }

=======================================================
FILE 2: responseBuilder.js
=======================================================
This file formats all Virtual Assistant responses. 
NO LLM here.

IMPLEMENT these exact functions:

1. formatSingleMember(member)
   Return this exact format as string:
   "👤 Name: {name}
    🏢 Unit: {building_unit}
    📧 Email: {email or 'Not available'}
    📱 Mobile: {mobile_number}
    🆔 Member ID: {member_ids}"

2. buildResponse(findResult, userMessage, sessionState)
   
   Handle these exact cases:

   CASE A — confidence: 'exact' or 'partial', 1 result:
   Return formatSingleMember directly.
   No extra message needed.

   CASE B — confidence: 'exact' or 'partial', 
   multiple results:
   Return:
   "Found {n} members matching '{name}':
    1️⃣ {name} — Unit {unit_id}, ID {member_ids}
    2️⃣ {name} — Unit {unit_id}, ID {member_ids}
    ...
    Please reply with the number to see full details."
   Save list in sessionState.pendingList

   CASE C — confidence: 'lastname', multiple results:
   Return:
   "Found {n} members with that surname:
    1️⃣ ...
    2️⃣ ...
    Which one did you mean? Reply with a number."
   Save list in sessionState.pendingList

   CASE D — confidence: 'fuzzy':
   Return:
   "I couldn't find an exact match. Did you mean:
    1️⃣ {name} — Unit {unit_id}
    2️⃣ {name} — Unit {unit_id}
    Reply with a number or type the correct name."
   Save list in sessionState.pendingList

   CASE E — results > 6 (too many):
   Return:
   "Too many results found ({n} members). 
    Please be more specific with the full name."

   CASE F — confidence: 'none':
   Return:
   "Sorry, I couldn't find any member with that name.
    Please check the spelling or try the full name."

3. handleNumberReply(number, sessionState)
   - Check if sessionState.pendingList exists
   - If user replied with a number (1, 2, 3...)
   - Pick that index from pendingList
   - Return formatSingleMember of that record
   - Clear sessionState.pendingList after

=======================================================
FILE 3: server.js
=======================================================
Express server with these exact endpoints:

STARTUP:
- Load member_details.json from root directory
- Call expandMembers() and buildIndex()
- Log "Virtual Assistant index built: {count} 
  searchable entries"
- Start server on PORT 3000

ENDPOINT: POST /chat
Request body: { message: string, sessionId: string }

Logic:
1. Get or create session from in-memory sessionStore
   (simple object keyed by sessionId)

2. Check if message is a number (1-9)
   If yes AND session has pendingList:
   → call handleNumberReply(number, session)
   → return that response immediately

3. Check if message is a greeting
   (hi, hello, hey, help, start)
   → Return:
   "Hello! 👋 I am your Virtual Assistant. I can help 
    you find member details. Just tell me the name of 
    the member you are looking for.
    Example: 'Show me Kavita Kawale'"

4. Call findMember(message)
5. Call buildResponse(findResult, message, session)
6. If response includes a numbered list:
   Save pendingList to session
7. Return { reply: responseText }

ENDPOINT: GET /health
Return { status: 'ok', totalMembers: count }

=======================================================
FILE 4: public/index.html
=======================================================
Single file chat UI. Include all CSS and JS inline.

DESIGN:
- Clean, minimal chat interface
- White background, light gray chat area
- Header title: "Virtual Assistant"
- User messages: right aligned, blue bubble
- Bot messages: left aligned, gray bubble
- Input bar fixed at bottom
- Send button + Enter key both work
- Auto scroll to latest message
- Show typing indicator (3 dots animation) while 
  waiting for response
- Mobile responsive

FUNCTIONALITY:
- Generate random sessionId on page load 
  (Math.random().toString(36))
- On page load, send empty message to trigger greeting
- Send POST to /chat with { message, sessionId }
- Display response in chat bubble
- Clear input after send
- Disable input while waiting for response
- Show placeholder: "Type a member name..."

=======================================================
FILE 5: .env
=======================================================
GEMINI_API_KEY=your_gemini_key_here
PORT=3000

=======================================================
OPTIONAL: LLM LAYER (only if needed)
=======================================================
Only use Gemini API if you want conversational replies.
Add this AFTER the search logic, not before.

If you add LLM, follow this pattern:
- Never pass full JSON to LLM
- Only pass the matched member record(s)
- Use this system prompt:
  "You are a helpful Virtual Assistant. 
   Answer the user's question using only the member 
   data provided. Be concise. Format nicely. 
   Never make up data not in the provided record."

API call pattern:
const { GoogleGenerativeAI } = require("@google/generative-ai");
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function getLLMResponse(memberData, userMessage) {
  const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    systemInstruction: `You are a helpful Virtual Assistant. 
      Answer using only the member data provided. 
      Be concise and format nicely. 
      Never make up data not in the provided record.`
  });

  const prompt = `
    Member data: ${JSON.stringify(memberData)}
    User asked: "${userMessage}"
  `;

  const result = await model.generateContent(prompt);
  return result.response.text();
}

- Max output tokens: 300

=======================================================
SEARCH BEHAVIOR RULES (critical)
=======================================================
1. Always normalize before any comparison
2. Always try exact match before fuzzy
3. Always try longer word combinations before shorter
4. Strip Mr/Mrs/Ms prefixes from both query AND index
5. If only 1 result → show directly, no list
6. If 2-5 results → show numbered list
7. If 6+ results → ask for more specific name
8. If user types a number → pick from last list shown
9. Never lose session state between messages
10. Never call LLM for search — only for formatting

=======================================================
EDGE CASES TO HANDLE
=======================================================
- Names in ALL CAPS: normalize to lowercase for search
- Names with special chars: Â, &, Pvt. Ltd. etc.
- Multiple names in one record (comma separated)
- Same person with multiple records (same mobile)
- Null email fields → show 'Not available'
- User types just "1" without prior list → 
  reply "Please search for a member name first."
- Empty message → reply with greeting
- Very short input (< 3 chars) → 
  "Please enter at least 3 characters."

=======================================================
PERFORMANCE REQUIREMENTS
=======================================================
- Index builds once at startup only
- Every search must complete in < 5ms
- No database needed
- No LLM call for search
- Session stored in memory (simple object)
- Total response time target: < 100ms without LLM
                               < 800ms with LLM

=======================================================
PACKAGE.JSON DEPENDENCIES
=======================================================
{
  "dependencies": {
    "express": "^4.18.2",
    "fuse.js": "^7.0.0",
    "dotenv": "^16.0.0",
    "@google/generative-ai": "^0.21.0"
  }
}

=======================================================
HOW TO RUN
=======================================================
1. npm install
2. Add GEMINI_API_KEY to .env
3. Place member_details.json in root directory
4. node server.js
5. Open http://localhost:3000
