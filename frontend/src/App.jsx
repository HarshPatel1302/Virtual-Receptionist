import React, { useRef, useState, useEffect, useCallback } from 'react'
import Avatar from './components/Avatar'
import Login from './features/auth/Login'
import Waveform from './components/Waveform'
import { useAssistant } from './features/assistant/useAssistant'
import {
  uploadVisitorImage,
  createVisitorEntry,
  addVisitorLog,
  sendFcmNotification,
} from './api/visitor'
import './App.css'

function App() {
  // --- 1. STATE & REFS ---
  const [authenticated, setAuthenticated] = useState(!!localStorage.getItem('authToken'));
  const [currentTime, setCurrentTime] = useState(new Date());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [regStatus, setRegStatus] = useState("");
  const [visitorData, setVisitorData] = useState({
    residentName: "",
    visitorName: "",
    mobile: "",
    purpose: ""
  });
  const [popups, setPopups] = useState([]);
  const [selectionData, setSelectionData] = useState(null);

  const avatarRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const currentHeadRef = useRef(null);
  const popupSideRef = useRef('left');

  // --- 2. UTILS ---
  const showPopup = useCallback((text) => {
    if (!text) return;
    const id = Date.now() + Math.random();
    const side = popupSideRef.current;
    popupSideRef.current = side === 'left' ? 'right' : 'left';
    
    setPopups(prev => [...prev, { id, text, side }]);
    
    // Auto-destroy after 3 seconds as requested
    setTimeout(() => {
      setPopups(prev => prev.filter(p => p.id !== id));
    }, 3000);
  }, []);

  const dismissPopup = useCallback((id) => {
    setPopups(prev => prev.filter(p => p.id !== id));
  }, []);

  // --- 3. REGISTRATION FLOW ---
  const handleRegistration = useCallback(async (toolResult) => {
    try {
      setIsCapturing(true);
      showPopup("FINALIZING REGISTRATION");
      
      const v = toolResult.visitor_info || {};
      const m = toolResult.member_info || {};
      
      setVisitorData({
        visitorName: v.name || "",
        mobile: v.mobile || "",
        purpose: v.purpose || "",
        residentName: m.name || ""
      });

      if (currentHeadRef.current) {
        currentHeadRef.current.playGesture("thumbup", 3);
      }
      
      console.log("Starting camera for registration...");
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { width: 640, height: 480 } 
      });
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
          console.log("Video playing successfully");
        } catch (e) {
          console.warn("Video play failed/interrupted, continuing anyway", e);
        }
      }
      
      // Wait for camera exposure to settle
      await new Promise(r => setTimeout(r, 3000));
      
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (canvas && video) {
        const ctx = canvas.getContext('2d');
        // Clear and draw
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        console.log("Frame captured to canvas");
      }
      
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
        console.log("Camera tracks stopped");
      }
      setIsCapturing(false);

      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.9));
      if (!blob) throw new Error("Failed to create image blob");
      
      console.log("Uploading visitor image (size:", blob.size, ")...");
      const filePath = await uploadVisitorImage(blob, v.mobile);

      const memberDetails = [{
        name: m.name || "",
        unit_id: m.unit_id || "",
        member_id: m.member_id || m.member_ids || "",
        member_ids: m.member_ids || m.member_id || "",
        building_unit: m.building_unit || m.unit_id || "",
        mobile_number: m.mobile_number || m.member_mobile_number || "",
      }];

      const visitorId = await createVisitorEntry({
        visitor_name: v.name,
        visitor_mobile: v.mobile,
        file_path: filePath,
        coming_from: v.coming_from || "Guest",
        purpose: v.purpose
      });

      const logData = await addVisitorLog({
        visitor_id: visitorId,
        visitor_name: v.name,
        visitor_mobile: v.mobile,
        purpose: v.purpose,
        coming_from: v.coming_from || "Guest",
        member_details: memberDetails
      });

      await sendFcmNotification({
        ...logData,
        visitor_id: visitorId,
        visitor_name: v.name,
        visitor_mobile: v.mobile,
        member_details: memberDetails
      });

      showPopup("REGISTRATION COMPLETE!");

      // Wait for assistant to finish the closing sentence then refresh
      setTimeout(() => {
        window.location.reload();
      }, 8000);
      
    } catch (err) {
      console.error("Registration Error:", err);
      showPopup("ERROR DURING REGISTRATION");
      setIsCapturing(false);
    }
  }, [showPopup]);

  const handleToolResult = useCallback((toolName, result) => {
    if (toolName === "find_member" && result.success) {
      if (result.multiple) {
        setSelectionData(result.data);
        showPopup(`MULTIPLE RESIDENTS FOUND`);
      } else {
        const name = result.data?.name || result.name;
        setVisitorData(prev => {
          if (prev.residentName !== name) showPopup(`CONFIRMED: ${name}`);
          return { ...prev, residentName: name };
        });
      }
    }

    if (toolName === "update_visitor_info" && result.success) {
      // Clear ambiguity selection if it exists
      setSelectionData(null);
      
      if (currentHeadRef.current) {
        currentHeadRef.current.playGesture("nod", 1);
      }
      const d = result.data;
      setVisitorData(prev => {
        if (d.visitor_name && prev.visitorName !== d.visitor_name) showPopup(`VISITOR: ${d.visitor_name}`);
        if (d.visitor_mobile && prev.mobile !== d.visitor_mobile) showPopup(`PHONE RECORDED`);
        if (d.purpose && prev.purpose !== d.purpose) showPopup(`PURPOSE: ${d.purpose}`);

        return {
          ...prev,
          visitorName: d.visitor_name || prev.visitorName,
          mobile: d.visitor_mobile || prev.mobile,
          purpose: d.purpose || prev.purpose,
          residentName: d.resident_name || prev.residentName
        };
      });
    }

    if (toolName === "register_visitor" && result.success) {
      handleRegistration(result);
    }
  }, [handleRegistration, showPopup]);

  const assistant = useAssistant(
    import.meta.env.VITE_GEMINI_API_KEY, 
    currentHeadRef, 
    handleToolResult
  );

  const handleMemberSelect = (member) => {
    setVisitorData(prev => ({ ...prev, residentName: member.name }));
    setSelectionData(null);
    showPopup(`SELECTED: ${member.name}`);
  };

  // --- 4. EFFECTS ---
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleAuthExpired = () => {
      assistant.stop();
      setAuthenticated(false);
    };

    window.addEventListener("auth:expired", handleAuthExpired);
    return () => window.removeEventListener("auth:expired", handleAuthExpired);
  }, [assistant.stop]);

  useEffect(() => {
    if (assistant.active && currentHeadRef.current) {
      setTimeout(() => {
        currentHeadRef.current?.playGesture("handup", 3);
      }, 2000);
      // Removed automatic zoom-in (setView("head")) as requested
    }
    if (!assistant.active) {
      setVisitorData({ residentName: "", visitorName: "", mobile: "", purpose: "" });
      setSelectionData(null);
      setPopups([]);
    }
  }, [assistant.active]);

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
    localStorage.removeItem('companyId');
    setAuthenticated(false);
  };

  if (!authenticated) {
    return <Login onLoginSuccess={() => setAuthenticated(true)} />;
  }

  return (
    <div className="app-container">
      {/* Layer 1: Universal Background */}
      <div className="background-layer" />

      {/* Hidden Utility Elements */}
      <canvas ref={canvasRef} width="640" height="480" style={{display: 'none'}} />

      {/* Camera Preview Overlay */}
      {isCapturing && (
        <div className="camera-preview-overlay">
          <div className="camera-header">VISITOR BIOMETRIC SCAN IN PROGRESS...</div>
          <video ref={videoRef} autoPlay muted playsInline />
          <div className="camera-scan-line" />
        </div>
      )}

      {/* Layer 2: Avatar (Standing behind the reception table) */}
      <div className="avatar-layer">
        <div className="avatar-container">
          <Avatar 
            ref={avatarRef} 
            onInit={handleInit}
            avatarOptions={{ cameraView: "upper", lipsyncModules: ["en"] }}
          />
        </div>
      </div>

      {/* Waveform Overlay */}
      <div className="waveform-overlay">
        <Waveform analyser={assistant.analyser} active={assistant.active} />
      </div>

      {/* Event Popups */}
      <div className="popups-container left">
        {popups.filter(p => p.side === 'left').map(p => (
          <div key={p.id} className="confirmation-popup" onClick={() => dismissPopup(p.id)}>
            {p.text}
          </div>
        ))}
      </div>

      <div className="popups-container right">
        {popups.filter(p => p.side === 'right').map(p => (
          <div key={p.id} className="confirmation-popup" onClick={() => dismissPopup(p.id)}>
            {p.text}
          </div>
        ))}
      </div>

      {/* Member Selection Popups */}
      {selectionData && (
        <div className="popups-container selection">
          <div className="selection-title">AMBIGUITY DETECTED: SELECT RESIDENT</div>
          {selectionData.map((m, idx) => (
            <div 
              key={idx} 
              className="confirmation-popup" 
              onClick={() => handleMemberSelect(m)}
            >
              {m.name} (Unit {m.unit_id})
            </div>
          ))}
          <div 
            className="confirmation-popup cancel-btn" 
            onClick={() => setSelectionData(null)}
          >
            CANCEL SELECTION
          </div>
        </div>
      )}

      {/* Footer Controls */}
      <footer className="app-footer">
        <div className="control-section">
          {!assistant.active ? (
            <button className="btn-live start" onClick={assistant.start} disabled={loading}>
              START ASSISTANCE
            </button>
          ) : (
            <button className="btn-live stop" onClick={assistant.stop}>
              STOP ASSISTANCE
            </button>
          )}
        </div>
        <div className="volume-meter">
          <div className="volume-bar" style={{ width: `${assistant.volume * 500}%` }}></div>
        </div>
      </footer>

      {/* System Tray */}
      <div className="system-tray">
        <div className="tray-left">{currentTime.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
        <div className="tray-right">
          <span>NETWORK: ACTIVE</span>
        </div>
      </div>
    </div>
  )
}

export default App
