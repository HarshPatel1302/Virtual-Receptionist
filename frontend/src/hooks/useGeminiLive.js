import { useState, useRef, useCallback } from 'react';
import { AudioProcessor } from '../utils/audio-processor';

export function useGeminiLive(apiKey, headRef) {
  const [active, setActive] = useState(false);
  const [transcript, setStatus] = useState("");
  const wsRef = useRef(null);
  const audioProcessorRef = useRef(null);

  const stop = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (audioProcessorRef.current) {
      audioProcessorRef.current.stop();
      audioProcessorRef.current = null;
    }
    if (headRef.current) {
      headRef.current.streamStop();
    }
    setActive(false);
    setStatus("Disconnected");
  }, [headRef]);

  const sendText = useCallback((text) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      const message = {
        realtime_input: {
          user_content: [{
            parts: [{ text }]
          }]
        }
      };
      console.log("Sending Text to Gemini:", text);
      wsRef.current.send(JSON.stringify(message));
    }
  }, []);

  const start = useCallback(async () => {
    if (!apiKey) {
      console.error("Gemini API Key missing!");
      setStatus("Error: API Key Missing");
      return;
    }

    const head = headRef.current;
    try {
      setStatus("Connecting to Gemini Live...");
      const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=${apiKey}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log("Gemini WebSocket connected");
        setStatus("Connected. Configuring...");

        // Step 1: Send Setup
        const setupMessage = {
          setup: {
            model: "models/gemini-2.5-flash-native-audio-preview-12-2025",
            generation_config: {
              response_modalities: ["AUDIO"]
            }
          }
        };
        console.log("Sending Setup:", setupMessage);
        ws.send(JSON.stringify(setupMessage));
      };

      ws.onmessage = async (event) => {
        let message;
        if (event.data instanceof Blob) {
          const text = await event.data.text();
          message = JSON.parse(text);
        } else {
          message = JSON.parse(event.data);
        }

        console.log("Gemini Message Received:", message);

        if (message.setupComplete) {
          console.log("Gemini Setup Complete");
          setStatus("Ready. Speak now!");
          setActive(true);

          // Start Audio Capture
          audioProcessorRef.current = new AudioProcessor(16000);
          await audioProcessorRef.current.start((pcmData) => {
            if (ws.readyState === WebSocket.OPEN) {
              const base64Audio = AudioProcessor.arrayBufferToBase64(pcmData.buffer);
              ws.send(JSON.stringify({
                realtime_input: {
                  media_chunks: [{
                    data: base64Audio,
                    mime_type: "audio/pcm;rate=16000"
                  }]
                }
              }));
            }
          });

          // Start Avatar Streaming
          if (head) {
            head.streamStart({
              sampleRate: 24000, // Gemini returns 24kHz usually
              lipsyncType: 'words'
            });
          }
        }

        if (message.serverContent) {
          const { modelTurn } = message.serverContent;
          if (modelTurn && modelTurn.parts) {
            for (const part of modelTurn.parts) {
              if (part.inlineData && part.inlineData.mimeType.startsWith("audio/pcm")) {
                const audioData = AudioProcessor.base64ToUint8Array(part.inlineData.data);
                if (head) {
                  // Feed audio to avatar. 
                  // Note: Gemini Live doesn't provide word timestamps in audio chunks yet,
                  // so we'll have to see if the avatar moves naturally.
                  head.streamAudio({ audio: audioData });
                }
              }
              if (part.text) {
                console.log("Gemini Text:", part.text);
                // We could potentially feed text to head.streamAudio for better lip-sync 
                // if we had alignment data.
              }
            }
          }

          if (message.serverContent.turnComplete) {
            console.log("Gemini Turn Complete");
          }

          if (message.serverContent.interrupted) {
            console.log("Gemini Interrupted");
            if (head) head.streamInterrupt();
          }
        }
      };

      ws.onerror = (error) => {
        console.error("Gemini WebSocket Error:", error);
        setStatus("Error: WebSocket connection failed.");
      };

      ws.onclose = (event) => {
        console.log(`Gemini WebSocket closed. Code: ${event.code}, Reason: ${event.reason}, WasClean: ${event.wasClean}`);
        if (event.code === 1006) {
          setStatus("Disconnected (Check API Key or Network)");
        } else {
          setStatus(`Disconnected (Code: ${event.code})`);
        }
        stop();
      };

    } catch (err) {
      console.error("Failed to start Gemini Live:", err);
      setStatus("Failed to start");
    }
  }, [apiKey, headRef, stop]);

  return { start, stop, sendText, active, status: transcript };
}
