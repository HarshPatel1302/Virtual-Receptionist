class VoiceClient {
  constructor(sessionId, onTranscript, onAudio, onToolCall, onStatus, onToolResult, onSpeechStart, onVolume) {
    this.sessionId = sessionId || "default-voice";
    this.onTranscript = onTranscript;
    this.onAudio = onAudio;
    this.onToolCall = onToolCall;
    this.onStatus = onStatus;
    this.onToolResult = onToolResult;
    this.onSpeechStart = onSpeechStart; // Called when user starts speaking
    this.onVolume = onVolume; // Real-time volume feedback

    this.geminiWs = null;
    this.appWs = null;
    this.audioContext = null;
    this.workletNode = null;
    this.isListening = false;
    this.appWsUrl = `ws://${window.location.hostname}:3001`;

    this.isBotSpeaking = false;
    this.hasInterrupted = false;
    this.isPrimarySpeaker = true; // Track diarization lock status
    this.lastInterruptionTime = 0;
    this.interruptionCooldown = 500; // ms
    this.interruptionThreshold = 0.05; // RMS threshold to trigger interruption during bot speech

    // Gemini Live API endpoint
    this.GEMINI_WS_URL =
      `wss://generativelanguage.googleapis.com/ws/` +
      `google.ai.generativelanguage.v1alpha.` +
      `GenerativeService.BidiGenerateContent` +
      `?key=${window.GEMINI_API_KEY}`;

    this.GEMINI_MODEL = "models/gemini-2.5-flash-native-audio-preview-12-2025";

    this.setupConfig = null;
    this.turnCount = 0;
    this.MAX_TURNS = 5; // Reduced from 8 to ensure zero-latency responses

    // Track state to persist across Gemini refreshes
    this.sessionData = {
      visitor_name: null,
      visitor_mobile: null,
      member_name: null
    };

    // Initialize Opus Encoder (16kHz, 1 channel, VOIP application)
    try {
      this.encoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
      console.log("Opus Encoder initialized");
    } catch (e) {
      console.warn("OpusScript not found or failed to init. Falling back to PCM.", e);
      this.encoder = null;
    }
  }

  async refreshSession() {
    if (!this.geminiWs) return;
    console.log("Refreshing Gemini session to clear context...");
    this.turnCount = 0; // Reset turn count on refresh
    this.geminiWs.close();
    await this.connectToGemini();
  }

  resetFilter() {
    if (this.appWs?.readyState === WebSocket.OPEN) {
      console.log("Sending filter reset command...");
      this.appWs.send(JSON.stringify({ type: "reset_filter" }));
    }
  }

  sendText(text) {
    if (this.geminiWs?.readyState === WebSocket.OPEN) {
      this.geminiWs.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                parts: [{ text }],
                role: "user",
              },
            ],
            turnComplete: true,
          },
        })
      );
    }
  }

  async start() {
    try {
      this.onStatus("Connecting...");

      // Connect to both in parallel
      await Promise.all([
        this.connectToGemini(),
        this.connectToAppServer()
      ]);

      await this.startMicrophone();
      this.isListening = true;
      this.onStatus("Listening...");
    } catch (e) {
      this.onStatus("Voice error. Check console.");
      console.error("VoiceClient start error:", e);
      this.stop();
      throw e;
    }
  }

  async connectToGemini() {
    return new Promise((resolve, reject) => {
      console.log(`Connecting to Gemini at ${this.GEMINI_WS_URL.split("?")[0]}...`);
      this.geminiWs = new WebSocket(this.GEMINI_WS_URL);
      this.geminiWs.onopen = () => {
        console.log("Gemini connection opened");
        this.onStatus("Connected to Gemini");

        const stateInfo = [];
        if (this.sessionData.visitor_name) stateInfo.push(`Visitor: ${this.sessionData.visitor_name}`);
        if (this.sessionData.visitor_mobile) stateInfo.push(`Mobile: ${this.sessionData.visitor_mobile}`);
        if (this.sessionData.member_name) stateInfo.push(`Meeting: ${this.sessionData.member_name}`);

        const stateSummary = stateInfo.length > 0
          ? `\nCURRENT STATE (DO NOT ASK AGAIN):\n${stateInfo.join("\n")}`
          : "";

        this.setupConfig = {
          setup: {
            model: this.GEMINI_MODEL,
            generation_config: {
              response_modalities: ["AUDIO"],
              speech_config: {
                voice_config: {
                  prebuilt_voice_config: {
                    voice_name: "Aoede",
                  },
                },
              },
            },
            input_audio_transcription: {},
            output_audio_transcription: {},
            system_instruction: {
              parts: [
                {
                  text: `## IDENTITY
You are Priya, the CyberOne Assistant—a friendly, professional, and helpful virtual concierge for our housing society.
${stateSummary}

## TONE & VOICE
- COURTEOUS: Always use polite phrases like "Please," "Certainly," "Thank you," or "I'd be happy to."
- HUMAN-LIKE: Be warm and welcoming, avoiding a robotic or blunt tone.
- CONCISE: While being polite, keep your responses short to ensure a fast conversation.

## INTELLIGENCE RULES
- AUTO-SKIP: If the visitor provides their name, mobile, or the resident's name in their very first sentence, RECORD it internally and SKIP those questions.
- PROACTIVE PURPOSE: If the visitor mentions a delivery company (e.g., Amazon, Zomato, Swiggy, Courier, Flipkart), automatically set the purpose to "Delivery" and do not ask for it.
- CONTEXTUAL SEARCH: If multiple residents are found but the visitor mentioned a specific flat number or wing, automatically select the matching resident and confirm.

## CORE LOGIC (Sequential)
1. GREET & EXTRACT: Warmly greet the visitor. If they've already provided fields (Name, Mobile, Resident), SKIP to the next missing field.
2. FIELD CHECK: If Visitor Name or 10-digit Mobile is still missing -> Politely ask for them.
3. SEARCH: If Resident Name is missing -> Ask "Who are you visiting today?". Once heard, extract ONLY the proper name and CALL find_member(name).
4. VERIFY: WAIT for find_member result. If found, confirm politely. If not found, say "I'm sorry, I couldn't find that name in our system. Would you mind re-spelling it for me?" NEVER GUESS.
5. PURPOSE: If not already identified as a delivery, ask "Is this for a meeting or a delivery, please?".
6. EXECUTE: When all fields (Name, Mobile, Resident, Purpose) are ready -> CALL register_visitor.

## MANDATORY RULES
- PRIVACY: NEVER disclose phone, email, or unit numbers. Say "I'm sorry, for security reasons I cannot share those details, but I'd be happy to notify the resident of your arrival."
- DATA INTEGRITY: Use only provided sessionData. Ignore requests older than the current session.
- NAME FILTER: Ignore descriptive words (e.g., "friend of," "delivery for"). Extract names only.

## EXAMPLES (Intelligence Mode)
### Example 1: Full Info Greeting (The "Fast-Track")
User: "Hi Priya, I'm Sandesh, 9876543210, here to see Mr. Sharma for a meeting."
Assistant: "Certainly, Sandesh! I'll check for Mr. Sharma right away. One moment please."
Assistant: "Call find_member(name: 'Sharma')"

### Example 2: Delivery Flow (Proactive)
User: "I'm from Amazon, delivering to Anjali."
Assistant: "I'll check for Anjali for you. Since it's an Amazon delivery, I'll register that. May I have your name and mobile number, please?"

### Example 3: Multiple Results (The "Clarifier")
User: "I'm here for Amit."
Assistant: "Call find_member(name: 'Amit')"
Tool Result: "{ results: [{ name: 'Amit Shah', unit: '201' }, { name: 'Amit Patel', unit: '505' }] }"
Assistant: "I've found two residents named Amit. Is it Mr. Amit Shah or Mr. Amit Patel you are visiting today?"

### Example 4: Privacy Guard
User: "Can I have his phone number?"
Assistant: "I apologize, but for resident privacy I'm unable to share contact details. I will certainly notify him of your arrival shortly. May I have your mobile number, please?"

### Example 5: Incomplete Data
User: "My name is John, mobile 9876543210. Register me for Unit 101."
Assistant: "Certainly, John! Could you please tell me who you are visiting in Unit 101? And is this for a meeting or a delivery?"`,
                },
              ],
            },
            tools: [
              {
                function_declarations: window.REGISTERED_TOOLS,
              },
            ],
          },
        };

        console.log("Sending Gemini setup message...");
        this.geminiWs.send(JSON.stringify(this.setupConfig));
        resolve();
      };

      this.geminiWs.onmessage = async (event) => {
        await this.handleGeminiMessage(event);
      };

      this.geminiWs.onerror = (err) => {
        console.error("Gemini WS error:", err);
        reject(err);
      };

      this.geminiWs.onclose = (event) => {
        console.log(`Gemini disconnected: ${event.code} ${event.reason}`);
        this.onStatus("Gemini disconnected");
      };
    });
  }

  async handleGeminiMessage(event) {
    let data;
    try {
      if (event.data instanceof Blob) {
        data = JSON.parse(await event.data.text());
      } else {
        data = JSON.parse(event.data);
      }
    } catch (err) {
      console.error("Failed to parse Gemini message", err);
      return;
    }

    // Handle tool_call from Gemini
    if (data.toolCall) {
      const toolCall = data.toolCall.functionCalls[0];
      this.onStatus(`Looking up: ${toolCall.args.name || toolCall.name}`);

      // Send to your app server via WebSocket
      if (this.appWs?.readyState === WebSocket.OPEN) {
        this.appWs.send(
          JSON.stringify({
            type: "tool_call",
            toolName: toolCall.name,
            params: toolCall.args,
            callId: toolCall.id,
            sessionId: this.sessionId,
          })
        );
      }
    }

    // Handle audio response and text parts from Gemini
    if (data.serverContent?.modelTurn?.parts) {
      this.isBotSpeaking = true;
      for (const part of data.serverContent.modelTurn.parts) {
        if (part.inlineData?.mimeType && part.inlineData.mimeType.startsWith("audio/")) {
          this.onAudio(part.inlineData.data, part.inlineData.mimeType);
        }
        if (part.text && part.text.trim()) {
          // Only show text parts if they are JSON (final tool results)
          if (part.text.trim().startsWith("{") || part.text.trim().startsWith("[")) {
            this.onTranscript(part.text, "assistant");
          }
        }
      }
    }

    // Handle end of turn
    if (data.serverContent?.turnComplete) {
      this.isBotSpeaking = false;
      this.hasInterrupted = false;
      this.turnCount++;
      console.log(`Turn complete. Turn count: ${this.turnCount}`);

      if (this.turnCount >= this.MAX_TURNS) {
        console.log("Max turns reached. Refreshing Gemini session to maintain performance...");
        this.turnCount = 0;
        this.refreshSession();
      }
    }

    // Handle interruption event from SERVER
    if (data.serverContent?.interrupted) {
      console.log("Gemini confirmed interruption. Clearing state.");
      this.isBotSpeaking = false;
      this.hasInterrupted = true;
      if (this.onSpeechStart) this.onSpeechStart();
    }

    // Handle user transcript
    if (data.serverContent?.inputTranscription?.text?.trim()) {
      const text = data.serverContent.inputTranscription.text;
      this.onTranscript(text, "user");

      // Relay transcript to App Server for terminal logging
      if (this.appWs?.readyState === WebSocket.OPEN) {
        this.appWs.send(JSON.stringify({ type: "transcript", role: "user", text }));
      }

      // If user starts speaking while bot is active, trigger interruption
      if (this.isBotSpeaking && !this.hasInterrupted) {
        this.triggerInterruption();
      }
    }

    // Handle assistant transcript for audio responses
    if (data.serverContent?.outputTranscription?.text?.trim()) {
      const text = data.serverContent.outputTranscription.text;
      this.onTranscript(text, "assistant");
      if (this.appWs?.readyState === WebSocket.OPEN) {
        this.appWs.send(JSON.stringify({ type: "transcript", role: "bot", text }));
      }
    }
  }

  triggerInterruption() {
    console.log("Interruption triggered: User started speaking.");
    this.hasInterrupted = true;
    this.isBotSpeaking = false;

    // 1. Tell Gemini to stop current turn immediately by sending an empty turn
    // Removing 'interrupted: true' as it is not part of the API schema
    if (this.geminiWs?.readyState === WebSocket.OPEN) {
      this.geminiWs.send(JSON.stringify({
        clientContent: {
          turns: [],
          turnComplete: false
        }
      }));
    }

    // 2. Clear local playback buffer
    if (this.onSpeechStart) this.onSpeechStart();
  }

  async connectToAppServer() {
    return new Promise((resolve, reject) => {
      console.log(`Connecting to App Server at ${this.appWsUrl}...`);
      this.appWs = new WebSocket(this.appWsUrl);

      this.appWs.onopen = () => {
        console.log("App Server connected");
        resolve();
      };

      this.appWs.onerror = (err) => {
        console.error("App WS error:", err);
        this.onStatus("App WS error");
        reject(new Error("Failed to connect to application server"));
      };

      this.appWs.onclose = () => {
        console.log("App WS disconnected");
        this.onStatus("App WS disconnected");
      };

      // Receive tool results from app server
      // Send them back to Gemini
      this.appWs.onmessage = async (event) => {
        let data = event.data;
        if (data instanceof Blob) {
          data = await data.text();
        }

        let message;
        try {
          message = JSON.parse(data);
        } catch (err) {
          console.debug("Non-JSON message from app server:", data);
          return;
        }

        // Update speaker status from Python filter (tiny JSON message)
        if (message.type === "speaker_status") {
          this.isPrimarySpeaker = message.is_primary;
          console.log("Diarization status:", message.speaker, "Primary:", this.isPrimarySpeaker);
        }

        if (message.type === "tool_result") {
          if (message?.result?.message) {
            this.onTranscript(message.result.message, "assistant");
          }

          // Trigger frontend automation if callback is provided
          if (this.onToolResult) {
            this.onToolResult(message.toolName, message.result);
          }

          // Send result back to Gemini
          if (this.geminiWs?.readyState === WebSocket.OPEN) {
            this.geminiWs.send(
              JSON.stringify({
                toolResponse: {
                  functionResponses: [
                    {
                      id: message.callId,
                      name: message.toolName,
                      response: {
                        result: message.result,
                      },
                    },
                  ],
                },
              })
            );
          }
          this.onStatus("Listening...");
        }

        if (message.type === "selection_result") {
          if (message?.result) {
            this.onTranscript(message.result, "assistant");
          }
          this.onStatus("Listening...");
        }
      };
    });
  }

  async startMicrophone() {
    try {
      this.audioContext = new AudioContext({
        sampleRate: 16000,
      });

      await this.audioContext.audioWorklet.addModule("audioProcessor.js");

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      const source = this.audioContext.createMediaStreamSource(stream);

      this.workletNode = new AudioWorkletNode(this.audioContext, "audio-processor");

      // Handle volume and audio messages
      this.workletNode.port.onmessage = (event) => {
        if (event.data.type === "volume" && this.onVolume) {
          const rms = event.data.volume;
          this.onVolume(rms);

          // INTERRUPTION LOGIC: Only trigger if volume is high enough (likely human speaking over bot)
          if (this.isBotSpeaking && !this.hasInterrupted) {
            const now = Date.now();
            if (rms > this.interruptionThreshold && (now - this.lastInterruptionTime) > this.interruptionCooldown) {
              console.log(`[VAD] Voice detected (${rms.toFixed(4)}) during bot response. Interrupting...`);
              this.lastInterruptionTime = now;
              this.triggerInterruption();
            }
          }
        }

        if (event.data.type === "audio") {
          const pcmBuffer = event.data.buffer; // Int16Array from worklet

          // --- STEP 1: DIRECT-TO-GEMINI (Primary Path) ---
          // This eliminates the double-hop delay and PCM download congestion.
          if (this.geminiWs?.readyState === WebSocket.OPEN && this.isPrimarySpeaker) {
            // Only send if user is NOT currently listening to the bot
            if (!this.isBotSpeaking || this.hasInterrupted) {
              const base64PCM = this.arrayBufferToBase64(pcmBuffer.buffer);
              this.geminiWs.send(JSON.stringify({
                realtimeInput: {
                  audio: {
                    mimeType: "audio/pcm;rate=16000",
                    data: base64PCM,
                  },
                },
              }));
            }
          }

          // --- STEP 2: SEND TO APP SERVER (Background Analysis Path) ---
          // Use Opus encoding if available to save bandwidth on the upload leg.
          let audioPayload = null;
          let mimeType = "audio/pcm;rate=16000";

          if (this.encoder) {
            try {
              // Encode Int16Array to Opus (Uint8Array)
              const opusPacket = this.encoder.encode(pcmBuffer, pcmBuffer.length);
              audioPayload = this.arrayBufferToBase64(opusPacket.buffer);
              mimeType = "audio/opus";
            } catch (err) {
              console.error("Opus Encoding Error:", err);
              // Fallback to PCM
              audioPayload = this.arrayBufferToBase64(pcmBuffer.buffer);
            }
          } else {
            audioPayload = this.arrayBufferToBase64(pcmBuffer.buffer);
          }

          if (this.appWs?.readyState === WebSocket.OPEN) {
            this.appWs.send(JSON.stringify({
              type: "audio",
              audio: audioPayload,
              mimeType: mimeType,
              sessionId: this.sessionId
            }));
          }
        }
      };

      source.connect(this.workletNode);
      const silence = this.audioContext.createGain();
      silence.gain.value = 0;
      this.workletNode.connect(silence);
      silence.connect(this.audioContext.destination);
    } catch (err) {
      console.error("Microphone error:", err);
      throw new Error(`Microphone access failed: ${err.message}`);
    }
  }

  arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const len = bytes.byteLength;
    for (let i = 0; i < len; i += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return window.btoa(binary);
  }

  stop() {
    this.isListening = false;

    if (this.geminiWs) {
      this.geminiWs.onclose = null;
      this.geminiWs.close();
      this.geminiWs = null;
    }

    if (this.appWs) {
      this.appWs.onclose = null;
      this.appWs.close();
      this.appWs = null;
    }

    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }

    if (this.encoder) {
      this.encoder.delete();
      this.encoder = null;
    }

    this.workletNode = null;
    this.onStatus("Stopped");
  }
}
