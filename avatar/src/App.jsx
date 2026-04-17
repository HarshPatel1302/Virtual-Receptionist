import React, { useRef, useState, useEffect, useCallback } from 'react'
import Avatar from './components/Avatar'
import Login from './components/Login'
import { useAssistant } from './hooks/useAssistant'
import { 
  uploadVisitorImage, 
  createVisitorEntry, 
  addVisitorLog, 
  sendFcmNotification 
} from './utils/assistantApi'
import './App.css'

function App() {
  const avatarRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  
  const [authenticated, setAuthenticated] = useState(!!localStorage.getItem('authToken'));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState("Initializing...");
  const [isCapturing, setIsCapturing] = useState(false);
  const [regStatus, setRegStatus] = useState("");

  const currentHeadRef = useRef(null);

  // --- VISITOR REGISTRATION FLOW ---
  const handleRegistration = useCallback(async (toolResult) => {
    try {
      setIsCapturing(true);
      setRegStatus("Preparing Camera...");
      
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) videoRef.current.srcObject = stream;
      
      await new Promise(r => setTimeout(r, 2000));
      
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.getContext('2d').drawImage(video, 0, 0, 400, 300);
      
      stream.getTracks().forEach(t => t.stop());
      setIsCapturing(false);

      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg'));
      const file = new File([blob], "visitor.jpg", { type: "image/jpeg" });

      setRegStatus("Uploading Photo...");
      const filePath = await uploadVisitorImage(file);

      const m = toolResult.member_info || {};
      const memberDetails = [
        {
          name: m.name || "",
          unit_id: m.unit_id || "",
          member_ids: m.member_ids || "",
          building_unit: m.building_unit || m.buildingUnit || m.unit_id || "",
          mobile_number: m.mobile_number || m.member_mobile_number || "",
        }
      ];

      setRegStatus("Creating Entry...");
      const visitorId = await createVisitorEntry({
        visitor_name: toolResult.visitor_info.name,
        visitor_mobile: toolResult.visitor_info.mobile,
        file_path: filePath,
        coming_from: toolResult.visitor_info.coming_from,
        purpose: toolResult.visitor_info.purpose
      });

      setRegStatus("Finalizing Log...");
      const logData = await addVisitorLog({
        visitor_id: visitorId,
        visitor_name: toolResult.visitor_info.name,
        visitor_mobile: toolResult.visitor_info.mobile,
        purpose: toolResult.visitor_info.purpose,
        coming_from: toolResult.visitor_info.coming_from,
        member_details: memberDetails
      });

      setRegStatus("Notifying Member...");
      await sendFcmNotification({
        ...logData,
        visitor_id: visitorId,
        visitor_name: toolResult.visitor_info.name,
        visitor_mobile: toolResult.visitor_info.mobile,
        member_details: memberDetails
      });

      setRegStatus("Registration Complete!");
      setTimeout(() => setRegStatus(""), 3000);
      
    } catch (err) {
      console.error("Registration Error:", err);
      const msg = typeof err.message === 'object' ? JSON.stringify(err.message) : err.message;
      setRegStatus("Error: " + msg);
      setIsCapturing(false);
      
      if (msg.includes('401') || msg.includes('Token')) {
        localStorage.removeItem('authToken');
        setAuthenticated(false);
      }
    }
  }, []);

  const handleToolResult = useCallback((toolName, result) => {
    if (toolName === "register_visitor" && result.success) {
      handleRegistration(result);
    }
  }, [handleRegistration]);

  const assistant = useAssistant(
    import.meta.env.VITE_GEMINI_API_KEY, 
    currentHeadRef, 
    handleToolResult
  );

  const handleInit = async (head) => {
    currentHeadRef.current = head;
    try {
      setLoading(true);
      await head.showAvatar({
        url: '/avatars/avaturn.glb',
        body: 'F',
        avatarMood: 'neutral',
        lipsyncLang: 'en',
        modelMovementFactor: 0,
      });
      head.start();
      setLoading(false);
    } catch (err) {
      setError("Failed to load avatar: " + err.message);
      setLoading(false);
    }
  };

  const handleLogout = () => {
    assistant.stop();
    localStorage.removeItem('authToken');
    setAuthenticated(false);
  };

  if (!authenticated) {
    return <Login onLoginSuccess={() => setAuthenticated(true)} />;
  }

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="header-left">
          <h1>CyberOne Assistant</h1>
        </div>
        <div className="header-right">
          <div className="status-indicator">Assistant: {assistant.status}</div>
          <button className="btn-logout" onClick={handleLogout}>Logout</button>
        </div>
      </header>

      <main className="app-main">
        <div className="avatar-wrapper">
          <Avatar 
            ref={avatarRef} 
            onInit={handleInit}
            avatarOptions={{ cameraView: "upper", lipsyncModules: ["en"] }}
          />
        </div>

        <div className="conversation-container">
          {assistant.transcript.map((msg) => (
            <div key={msg.id} className={`transcript-bubble ${msg.role}`}>
              <div className="transcript-text">
                {msg.text}
              </div>
            </div>
          ))}
        </div>
        
        {loading && <div className="overlay">Loading...</div>}
        
        {isCapturing && (
          <div className="camera-overlay">
            <video ref={videoRef} autoPlay playsInline width="400" height="300" />
            <div className="capture-text">Capturing Photo...</div>
          </div>
        )}
        
        <canvas ref={canvasRef} width="400" height="300" style={{ display: 'none' }} />
        
        {regStatus && <div className="registration-status">{regStatus}</div>}
      </main>

      <footer className="app-footer">
        <div className="footer-content">
          <div className="control-section">
            {!assistant.active ? (
              <button className="btn-live start" onClick={assistant.start} disabled={loading}>
                Start Assistant
              </button>
            ) : (
              <button className="btn-live stop" onClick={assistant.stop}>
                Stop Assistant
              </button>
            )}
          </div>
          <div className="volume-meter">
            <div className="volume-bar" style={{ width: `${assistant.volume * 500}%` }}></div>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default App
