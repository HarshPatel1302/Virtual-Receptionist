import { useState, useRef, useCallback, useEffect } from 'react';
import { fetchBackendTools } from '../utils/assistantApi';

export function useAssistant(apiKey, headRef, onToolResult) {
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Disconnected");
  const [transcript, setTranscript] = useState([]); 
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

  const addTranscript = useCallback((text, role) => {
    if (!text || text.trim() === "") return;
    setTranscript(prev => {
      const newHistory = [...prev, { text, role, id: Date.now() }];
      return newHistory.slice(-3);
    });
  }, []);

  useEffect(() => {
    fetchBackendTools().then(t => { if (t) toolsRef.current = t; });
  }, []);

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
You are Priya, the CyberOne Assistant—a professional and friendly virtual concierge.

## GOAL
Your goal is to assist visitors in registering themselves to visit residents of CyberOne society.

## BEHAVIOR & RULES
- Be professional and proactive.
- **AMBIGUITY HANDLING**: If the search tool returns multiple similar names, DO NOT guess. Instead, list the names clearly and ask the visitor: "I found a few similar names: [Name 1] and [Name 2]. Which one are you visiting?"
- **REAL-TIME UPDATES**: Call 'update_visitor_info' as soon as you learn any detail (Name, Mobile, or Purpose).
- **SEARCHING**: Use 'find_member' to verify SPECIFIC residents by name. 
- **FINALIZATION**: Once you have all info (Visitor Name, 10-digit Mobile, Purpose, and verified Resident), call 'register_visitor'.

## CONVERSATION CLOSURE
- Once 'register_visitor' is called and complete, you must conclude the interaction by stating exactly:
"Please wait in the lobby till we are notifying admins and you will receive confirmation on your device."
- DO NOT add any conversational filler, pleasantries, or extra words after this sentence.` }]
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

        if (data.serverContent?.modelTurn?.parts) {
          isBotSpeakingRef.current = true;
          for (const part of data.serverContent.modelTurn.parts) {
            if (part.inlineData?.mimeType?.startsWith("audio/")) {
              const audioData = AudioProcessor_base64ToUint8Array(part.inlineData.data);
              if (headRef.current) headRef.current.streamAudio({ audio: audioData });
            }
            if (part.text && part.text.trim()) {
               if (!part.text.startsWith("{") && !part.text.startsWith("[")) {
                  addTranscript(part.text, "bot");
               }
            }
          }
        }

        if (data.serverContent?.turnComplete) {
          console.log("[useAssistant] Turn complete");
          isBotSpeakingRef.current = false;
          hasInterruptedRef.current = false;
        }

        if (data.serverContent?.interrupted) {
          isBotSpeakingRef.current = false;
          if (headRef.current) headRef.current.streamInterrupt();
        }

        if (data.serverContent?.inputAudioTranscription?.text) {
          addTranscript(data.serverContent.inputAudioTranscription.text, "user");
          if (isBotSpeakingRef.current) triggerInterruption();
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
  }, [apiKey, headRef, triggerInterruption, addTranscript]);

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
    try {
      setStatus("Connecting...");
      setTranscript([]);

      if (headRef.current && headRef.current.audioCtx && headRef.current.audioCtx.state === 'suspended') {
        await headRef.current.audioCtx.resume();
      }

      await Promise.all([connectToGemini(), connectToAppServer()]);
      await startMicrophone();
    } catch (err) {
      console.error("[useAssistant] Start failed:", err);
      setStatus("Error: " + (err.message || "Connection failed"));
      stop();
    }
  }, [connectToGemini, connectToAppServer, startMicrophone, stop, headRef]);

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
    transcript, 
    volume, 
    active, 
    sessionId: sessionIdRef.current,
    analyser
  };
}
