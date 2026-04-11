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

    // Gemini Live API endpoint
    this.GEMINI_WS_URL =
      `wss://generativelanguage.googleapis.com/ws/` +
      `google.ai.generativelanguage.v1alpha.` +
      `GenerativeService.BidiGenerateContent` +
      `?key=${window.GEMINI_API_KEY}`;

    this.GEMINI_MODEL = "models/gemini-2.5-flash-native-audio-preview-12-2025";
    
    this.setupConfig = null;
    this.turnCount = 0;
    this.MAX_TURNS = 8; // Reduced from 12 to prevent slowdown over time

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
                  text: `Assistant for Greenscape Gate Security. Goal: Register visitors and verify residents.
                ${stateSummary}

                NAME TRANSLITERATION & PHONETIC RULE: Our database is in ENGLISH. Be extremely careful with names like "Greenscape" which might be mis-heard as "Green scan" or "Green escape". Always use your best guess of the INTENDED resident name when calling find_member. 

                PRIVACY RULE: NEVER offer to "show member details."

                CONTEXT RULE: Prioritize the LATEST user request. Disregard history older than 3 minutes, but keep the current registration details in mind.
                
                Visitor Registration Flow:
                1. Ask for Visitor Name/Mobile (Skip if already known).
                2. Ask who they are here to meet (Resident Name) (Skip if already known).
                3. Verify internally.
                4. Ask for Purpose (Meeting/Delivery).
                
                RULES:
                - BE ULTRA-CONCISE. 
                - NO FILLER. 
                - ACTION: Call find_member instantly when a name is heard.`,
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

    // Handle interruption event
    if (data.serverContent?.interrupted) {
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
        this.hasInterrupted = true;
        this.isBotSpeaking = false;
        if (this.onSpeechStart) this.onSpeechStart();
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
      this.appWs.onmessage = (event) => {
        const message = JSON.parse(event.data);

        if (message.type === "filtered_audio") {
          console.log("Audio Filter: Received clean audio from speaker:", message.speaker);
          // STEP 2: Forward CLEANED audio to Gemini
          if (this.geminiWs?.readyState === WebSocket.OPEN) {
            // Only send if not currently interrupted
            if (!this.hasInterrupted || this.isBotSpeaking === false) {
              console.log("Audio Filter: Forwarding to Gemini...");
              this.geminiWs.send(
                JSON.stringify({
                  realtimeInput: {
                    audio: {
                      mimeType: "audio/pcm;rate=16000",
                      data: message.audio,
                    },
                  },
                })
              );
            }
          }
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
          this.onVolume(event.data.volume);
        }

        if (event.data.type === "audio") {
          let audioPayload = null;
          let mimeType = "audio/pcm;rate=16000";

          if (this.encoder) {
            try {
              // Encode Int16Array to Opus (Uint8Array)
              const opusPacket = this.encoder.encode(event.data.buffer, event.data.buffer.length);
              audioPayload = this.arrayBufferToBase64(opusPacket.buffer);
              mimeType = "audio/opus";
            } catch (err) {
              console.error("Opus Encoding Error:", err);
              // Fallback to PCM
              audioPayload = this.arrayBufferToBase64(event.data.buffer.buffer);
            }
          } else {
            audioPayload = this.arrayBufferToBase64(event.data.buffer.buffer);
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
