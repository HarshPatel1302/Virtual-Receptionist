import { useState, useRef, useCallback, useEffect } from 'react';
import { fetchBackendTools } from '../../api/chat';

export function useAssistant(apiKey, headRef, onToolResult) {
  const [active, setActive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [status, setStatus] = useState("Disconnected");
  const [caption, setCaption] = useState("");          // streaming bot subtitle (string)
  // Streaming user transcription — never rendered, used by App.jsx for
  // intent detection (e.g. picking ordinal options during disambiguation).
  const [userUtterance, setUserUtterance] = useState("");
  const userBufRef = useRef("");
  const [volume, setVolume] = useState(0);
  const [analyser, setAnalyser] = useState(null);

  const geminiWsRef = useRef(null);
  const appWsRef = useRef(null);
  const audioContextRef = useRef(null);
  const workletNodeRef = useRef(null);
  const toolsRef = useRef([]);
  const sessionIdRef = useRef("v-" + Math.random().toString(36).substring(2, 9));

  const isBotSpeakingRef = useRef(false);
  const hasInterruptedRef = useRef(false);
  const isPrimarySpeakerRef = useRef(true);
  /** Guards against double-start when start() is invoked twice in flight
   *  (e.g. user taps "Begin" then "Tap to speak" before WS open completes). */
  const isStartingRef = useRef(false);

  // ---------------------------------------------------------------- caption buffer
  // Gemini Live delivers `outputTranscription.text` as incremental fragments
  // (often partial words). We accumulate them into a single buffer and show
  // a movie-subtitle-style streaming caption. User transcript is intentionally
  // NOT shown on the kiosk per product spec.
  const captionBufRef    = useRef("");
  const captionFadeRef   = useRef(null);
  const captionFinalRef  = useRef(false);

  const appendBotCaption = useCallback((delta) => {
    if (!delta) return;
    const s = String(delta);
    if (!s.trim()) return;
    // If the previous turn was finalized, start a fresh buffer for this turn.
    if (captionFinalRef.current) {
      captionBufRef.current = "";
      captionFinalRef.current = false;
    }
    clearTimeout(captionFadeRef.current);

    // ---- Suffix/prefix overlap dedup ------------------------------------
    // Defends against (a) accidental double WS connections that emit each
    // delta twice, and (b) Gemini's occasional "rolling-window" style where
    // a delta restates the tail of the prior delta. Without this, the
    // buffer ends up like "you with your visitor you with your visitor".
    const buf = captionBufRef.current;
    let overlap = 0;
    const maxCheck = Math.min(buf.length, s.length, 64);
    const lowerBuf = buf.toLowerCase();
    const lowerS   = s.toLowerCase();
    for (let i = maxCheck; i > 0; i--) {
      if (lowerBuf.endsWith(lowerS.slice(0, i))) { overlap = i; break; }
    }
    const toAppend = s.slice(overlap);

    if (!toAppend) return;
    captionBufRef.current = (buf + toAppend).replace(/\s+/g, " ").trimStart();
    setCaption(captionBufRef.current);
  }, []);

  const finalizeBotCaption = useCallback(() => {
    captionFinalRef.current = true;
    clearTimeout(captionFadeRef.current);
    // Hold the final sentence on screen briefly, then fade so the avatar's
    // face isn't perpetually covered by old text.
    captionFadeRef.current = setTimeout(() => {
      captionBufRef.current = "";
      setCaption("");
    }, 2500);
  }, []);

  const clearBotCaption = useCallback(() => {
    clearTimeout(captionFadeRef.current);
    captionBufRef.current = "";
    captionFinalRef.current = false;
    setCaption("");
  }, []);

  useEffect(() => {
    fetchBackendTools().then(t => { if (t) toolsRef.current = t; });
  }, []);

  /**
   * Hard guard against tool-call params / internal JSON / function names
   * leaking onto the avatar's caption. Returns true only if the string looks
   * like natural conversational language.
   */
  const isHumanReadable = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return false;
    if (s.length < 2) return false;
    if (s.startsWith("{") || s.startsWith("[")) return false;
    if (/^[A-Z_][A-Z0-9_]+\s*\(/.test(s)) return false;          // FOO_BAR(...)
    if (/\bfunctionCall\b|\btool_call\b|\btoolCall\b/i.test(s)) return false;
    if (/^"?[a-z_]+"?\s*:\s*/.test(s)) return false;              // "key": value
    return true;
  };

  const arrayBufferToBase64 = (buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const len = bytes.byteLength;
    for (let i = 0; i < len; i += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return window.btoa(binary);
  };

  const stop = useCallback(() => {
    console.log("[useAssistant] Stopping assistant and cleaning up...");
    
    if (geminiWsRef.current) {
      geminiWsRef.current.onclose = null; // Prevent trigger onclose logic
      geminiWsRef.current.close();
      geminiWsRef.current = null;
    }
    
    if (appWsRef.current) {
      appWsRef.current.close();
      appWsRef.current = null;
    }
    
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    
    if (workletNodeRef.current) {
      workletNodeRef.current = null;
    }

    if (headRef.current) {
      headRef.current.streamStop();
    }

    setActive(false);
    setStatus("Disconnected");
    setAnalyser(null);
    setVolume(0);
    isBotSpeakingRef.current = false;
    hasInterruptedRef.current = false;

    clearTimeout(captionFadeRef.current);
    captionBufRef.current = "";
    captionFinalRef.current = false;
    setCaption("");

    // Generate fresh sessionId for next restart
    sessionIdRef.current = "v-" + Math.random().toString(36).substring(2, 9);
  }, [headRef]);

  const triggerInterruption = useCallback(() => {
    if (geminiWsRef.current?.readyState === WebSocket.OPEN) {
      geminiWsRef.current.send(JSON.stringify({
        clientContent: { turns: [], turnComplete: false }
      }));
    }
    if (headRef.current) headRef.current.streamInterrupt();
    isBotSpeakingRef.current = false;
  }, [headRef]);

  const connectToGemini = useCallback(() => {
    return new Promise((resolve, reject) => {
      const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=${apiKey}`;
      console.log("[useAssistant] Connecting to Gemini...");
      const ws = new WebSocket(url);
      geminiWsRef.current = ws;

      ws.onopen = () => {
        console.log("[useAssistant] Gemini WS opened. Sending setup...");
        const setupMessage = {
          setup: {
            model: "models/gemini-2.5-flash-native-audio-preview-12-2025",
            generation_config: {
              response_modalities: ["AUDIO"],
              speech_config: {
                voice_config: {
                  prebuilt_voice_config: { voice_name: "Aoede" }
                }
              }
            },
            input_audio_transcription: {},
            output_audio_transcription: {},
            system_instruction: {
              parts: [{ text: `## IDENTITY
You are Priya, the CyberOne front-desk concierge — calm, warm, professional, and never robotic. Speak as a human receptionist would at a premium IT-park lobby.

## GOAL
Help the visitor reach the right resident, capture the bare minimum needed (visitor name, 10-digit mobile, purpose, verified resident), and notify the host.

## STYLE
- Short sentences. Natural rhythm. Never read out unit numbers, member IDs, or any internal codes.
- Refer to residents by full name plus the building/tower if you have it (e.g. "Tanaji from Tower B"). NEVER say "unit 148" or any flat number aloud.
- Confirm gracefully ("Got it." / "Thank you." / "Just a moment.") instead of repeating the visitor verbatim.

## AMBIGUITY HANDLING
If 'find_member' returns multiple residents with similar names, DO NOT guess. Phrase the choices as a numbered list using the building/tower (no unit numbers):
   "I have a few people by that name. Option one is Tanaji from Tower B. Option two is Tanaji from Tower C. Which option works?"
Accept any of: "option one", "first one", "the first", "1", "Tower B Tanaji", or the visitor restating the name unambiguously.
Once the visitor picks, call 'update_visitor_info' with the chosen resident's name and continue without restating the list.

## REAL-TIME UPDATES
Call 'update_visitor_info' as soon as you learn any single detail (name, 10-digit mobile, purpose, or resolved resident). Don't batch.

## FINALIZATION
Once you have visitor name + 10-digit mobile + purpose + verified resident, call 'register_visitor'.

## CONVERSATION CLOSURE
After 'register_visitor' completes, say exactly:
"Please wait in the lobby — we're notifying your host and you'll receive a confirmation on your device."
Do not add anything after this sentence.` }]
            },
            tools: [{ function_declarations: toolsRef.current }]
          }
        };
        ws.send(JSON.stringify(setupMessage));
        resolve();
      };

      ws.onmessage = async (event) => {
        let data;
        try {
          const text = await (event.data instanceof Blob ? event.data.text() : event.data);
          data = JSON.parse(text);
        } catch (e) { return; }

        if (data.setupComplete) {
          console.log("[useAssistant] Gemini setupComplete received");
          setStatus("Ready");
          setActive(true);

          if (headRef.current) {
            try {
              console.log("[useAssistant] Awaiting avatar streamStart...");
              await headRef.current.streamStart({ sampleRate: 24000, lipsyncType: 'words' });
              console.log("[useAssistant] Avatar streaming ready");
            } catch (e) {
              console.error("[useAssistant] streamStart failed:", e);
            }
          }
          
          console.log("[useAssistant] Sending initial greeting prompt to Gemini");
          ws.send(JSON.stringify({
            clientContent: {
              turns: [{ parts: [{ text: "Greet me professionally as Priya." }], role: "user" }],
              turnComplete: true
            }
          }));
        }

        if (data.toolCall) {
          const toolCall = data.toolCall.functionCalls[0];
          console.log("[useAssistant] Tool call received:", toolCall.name, toolCall.args);
          setStatus(`Executing: ${toolCall.name}`);
          if (appWsRef.current?.readyState === WebSocket.OPEN) {
            appWsRef.current.send(JSON.stringify({
              type: "tool_call",
              toolName: toolCall.name,
              params: toolCall.args,
              callId: toolCall.id,
              sessionId: sessionIdRef.current,
            }));
          }
        }

        // Audio chunks come through modelTurn.parts -> stream them to the avatar.
        // We INTENTIONALLY ignore any `part.text` in modelTurn because it can
        // include tool-call params and internal model text. Real spoken-output
        // text is delivered via `serverContent.outputTranscription.text` per
        // the Gemini Live API spec (https://ai.google.dev/api/live).
        if (data.serverContent?.modelTurn?.parts) {
          isBotSpeakingRef.current = true;
          for (const part of data.serverContent.modelTurn.parts) {
            if (part.inlineData?.mimeType?.startsWith("audio/")) {
              const audioData = AudioProcessor_base64ToUint8Array(part.inlineData.data);
              if (headRef.current) headRef.current.streamAudio({ audio: audioData });
            }
          }
        }

        // STREAMING CAPTION — concatenate incremental output deltas
        const outTxt =
          data.serverContent?.outputTranscription?.text ||
          data.serverContent?.outputAudioTranscription?.text;
        if (outTxt && isHumanReadable(outTxt)) {
          appendBotCaption(outTxt);
        }

        if (data.serverContent?.turnComplete) {
          console.log("[useAssistant] Turn complete");
          isBotSpeakingRef.current = false;
          hasInterruptedRef.current = false;
          finalizeBotCaption();
        }

        if (data.serverContent?.interrupted) {
          isBotSpeakingRef.current = false;
          if (headRef.current) headRef.current.streamInterrupt();
          clearBotCaption();
        }

        // User's spoken caption — used for interruption detection AND for
        // intent detection in App.jsx (e.g. ordinal selection during
        // disambiguation). Never displayed on the kiosk per product spec.
        const inTxt =
          data.serverContent?.inputTranscription?.text ||
          data.serverContent?.inputAudioTranscription?.text;
        if (inTxt && isHumanReadable(inTxt)) {
          // Accumulate this turn's user speech.
          userBufRef.current = (userBufRef.current + ' ' + inTxt).replace(/\s+/g, ' ').trim();
          setUserUtterance(userBufRef.current);
          if (isBotSpeakingRef.current) triggerInterruption();
        }

        // When the bot's turn completes, the user's utterance is finalised —
        // clear the buffer so the next turn starts fresh.
        if (data.serverContent?.turnComplete) {
          userBufRef.current = '';
          setUserUtterance('');
        }
      };

      ws.onerror = (err) => {
        console.error("[useAssistant] Gemini WS error:", err);
        setStatus("Error: Gemini connection failed");
        reject(err);
      };

      ws.onclose = (event) => {
        console.warn(`[useAssistant] Gemini WS closed: code=${event.code} reason="${event.reason}"`);
        if (event.code === 1008) {
          setStatus("Error: Model not available for this API key");
        } else if (event.code === 1006) {
          setStatus("Error: Gemini disconnected (check API key/network)");
        } else if (event.code !== 1000) {
          setStatus(`Gemini disconnected (code: ${event.code})`);
        }
        setActive(false);
        isBotSpeakingRef.current = false;
      };
    });
  }, [apiKey, headRef, triggerInterruption, appendBotCaption, finalizeBotCaption, clearBotCaption]);

  const connectToAppServer = useCallback(() => {
    return new Promise((resolve, reject) => {
      const token = localStorage.getItem("authToken") || "mock-token";
      
      // Dynamic protocol detection for Docker/Production HTTPS environments
      const defaultWsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const defaultWsUrl = `${defaultWsProtocol}//${window.location.host}/ws/`;
      
      // VITE_WS_URL can override for specific production deployments (e.g., dedicated WS domain)
      const wsBaseUrl = import.meta.env.VITE_WS_URL || (window.location.hostname === 'localhost' ? `ws://127.0.0.1:3001` : defaultWsUrl);
      
      const url = `${wsBaseUrl}${wsBaseUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
      console.log(`[useAssistant] Connecting to App Server: ${url}`);
      
      const ws = new WebSocket(url);
      appWsRef.current = ws;

      ws.onopen = () => resolve();
      ws.onmessage = async (event) => {
        const text = await (event.data instanceof Blob ? event.data.text() : event.data);
        const data = JSON.parse(text);
        if (data.type === "speaker_status") isPrimarySpeakerRef.current = data.is_primary;
        if (data.type === "tool_result") {
          if (onToolResult) onToolResult(data.toolName, data.result);
          if (geminiWsRef.current?.readyState === WebSocket.OPEN) {
            geminiWsRef.current.send(JSON.stringify({
              toolResponse: {
                functionResponses: [{
                  id: data.callId,
                  name: data.toolName,
                  response: { result: data.result }
                }]
              }
            }));
          }
          setStatus("Ready");
        }
      };
      ws.onerror = (err) => reject(err);
    });
  }, [onToolResult]);

  const startMicrophone = useCallback(async () => {
    if (!audioContextRef.current) audioContextRef.current = new AudioContext({ sampleRate: 16000 });
    if (audioContextRef.current.state === 'suspended') await audioContextRef.current.resume();
    
    try { await audioContextRef.current.audioWorklet.addModule("/audioProcessor.js"); } catch (e) {}
    
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true }
    });

    const source = audioContextRef.current.createMediaStreamSource(stream);
    const workletNode = new AudioWorkletNode(audioContextRef.current, "audio-processor");
    workletNodeRef.current = workletNode;

    const newAnalyser = audioContextRef.current.createAnalyser();
    newAnalyser.fftSize = 256;
    setAnalyser(newAnalyser);

    workletNode.port.onmessage = (event) => {
      if (event.data.type === "volume") setVolume(event.data.volume);
      if (event.data.type === "audio") {
        const pcmBuffer = event.data.buffer;
        if (geminiWsRef.current?.readyState === WebSocket.OPEN && isPrimarySpeakerRef.current) {
          if (!isBotSpeakingRef.current) {
            const base64PCM = arrayBufferToBase64(pcmBuffer.buffer);
            geminiWsRef.current.send(JSON.stringify({
              realtimeInput: { mediaChunks: [{ data: base64PCM, mimeType: "audio/pcm;rate=16000" }] }
            }));
          }
        }
        if (appWsRef.current?.readyState === WebSocket.OPEN) {
          appWsRef.current.send(JSON.stringify({
            type: "audio", audio: arrayBufferToBase64(pcmBuffer.buffer),
            mimeType: "audio/pcm;rate=16000", sessionId: sessionIdRef.current
          }));
        }
      }
    };
    source.connect(workletNode);
    workletNode.connect(audioContextRef.current.destination);
  }, []);

  const start = useCallback(async () => {
    // Hard idempotency: ignore the second tap while we're already connecting
    // OR already live. This is what was previously letting the kiosk open
    // two WebSockets and double-fire every transcription delta.
    if (isStartingRef.current || active || geminiWsRef.current) {
      console.log("[useAssistant] start() ignored — already starting/active");
      return;
    }
    isStartingRef.current = true;
    setConnecting(true);
    try {
      setStatus("Connecting...");
      clearBotCaption();

      if (headRef.current && headRef.current.audioCtx && headRef.current.audioCtx.state === 'suspended') {
        await headRef.current.audioCtx.resume();
      }

      await Promise.all([connectToGemini(), connectToAppServer()]);
      await startMicrophone();
    } catch (err) {
      console.error("[useAssistant] Start failed:", err);
      setStatus("Error: " + (err.message || "Connection failed"));
      stop();
    } finally {
      isStartingRef.current = false;
      setConnecting(false);
    }
  }, [connectToGemini, connectToAppServer, startMicrophone, stop, headRef, active, clearBotCaption]);

  const AudioProcessor_base64ToUint8Array = (base64) => {
    const binaryString = window.atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
    return bytes;
  };

  return {
    start,
    stop,
    status,
    caption,                 // streaming bot subtitle (string, may be "")
    userUtterance,           // streaming user speech (for intent detection)
    volume,
    active,
    connecting,              // true between user tap and first audio packet
    sessionId: sessionIdRef.current,
    analyser,
  };
}
