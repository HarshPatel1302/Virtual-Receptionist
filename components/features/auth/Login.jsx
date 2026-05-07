'use client';

import React, { useState } from "react";
import {
  HugeiconsIcon,
  ShieldKeyIcon,
  ArrowRight01Icon,
} from "@/lib/design/icons";
import "./Login.css";

function trimSlash(s) {
  return String(s || "").replace(/\/+$/, "");
}

const authBaseUrl = trimSlash(process.env.NEXT_PUBLIC_AUTH_API_BASE || "/auth-api");
const visitorBaseUrl = trimSlash(process.env.NEXT_PUBLIC_VISITOR_API_BASE || "/visitor-api");

function IconEye() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function IconEyeOff() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    localStorage.setItem("authBaseUrl", authBaseUrl);
    localStorage.setItem("visitorBaseUrl", visitorBaseUrl);

    try {
      const cleanUsername = username.trim();
      const url = `${authBaseUrl}/login`;

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          username: cleanUsername,
          password: password,
        }),
      });

      const raw = await res.text();
      let data = null;
      if (raw) {
        try { data = JSON.parse(raw); } catch { data = null; }
      }

      if (res.ok && data && (data.success || data.status_code === 200 || data.data?.access_token)) {
        const token = data.token || data.data?.access_token || data.access_token;
        const companyId = data.company_id || data.data?.company_id || "412";

        if (token) {
          localStorage.setItem("authToken", token);
          localStorage.setItem("companyId", String(companyId));
          onLoginSuccess();
        } else {
          setError("Authentication succeeded but no token was returned.");
        }
      } else if (data) {
        setError(
          typeof data.message === "string"
            ? data.message
            : typeof data.error === "string"
              ? data.error
              : "Invalid username or password."
        );
      } else {
        const isLocalDev = typeof window !== "undefined" && window.location?.port === "5173";
        const hint = isLocalDev
          ? " Start the API on port 3000 (repo root: npm start). If it is running, the auth service may have returned an HTML error page."
          : " The auth service may be down or returned a non-JSON error page.";
        setError(`Sign-in failed (HTTP ${res.status || "?"}). Response was not JSON.${hint}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/failed to fetch|networkerror|load failed/i.test(msg)) {
        setError(
          "Cannot reach the auth server. If you use direct CubeOne URLs from http://localhost:5173, the browser blocks the request (CORS). Set NEXT_PUBLIC_AUTH_API_BASE=/auth-api and NEXT_PUBLIC_VISITOR_API_BASE=/visitor-api for local dev, or ask the API team to allow origin http://localhost:5173."
        );
      } else {
        setError(msg || "Sign-in failed. Check your connection and API configuration.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-panel">
        <p className="login-eyebrow">CyberOne · Reception</p>
        <h1 className="login-title">Sign in</h1>
        <p className="login-subtitle">
          Use your society credentials to bring the kiosk online.
        </p>

        <form className="login-form" onSubmit={handleLogin}>
          <div>
            <label className="login-label" htmlFor="login-username">
              Username or mobile
            </label>
            <input
              id="login-username"
              className="login-input"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="91xxxxxxxxxx"
              required
            />
          </div>

          <div>
            <label className="login-label" htmlFor="login-password">
              Password
            </label>
            <div className="login-password-field">
              <input
                id="login-password"
                className="login-input"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="login-password-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <IconEyeOff /> : <IconEye />}
              </button>
            </div>
          </div>

          {error ? <p className="login-error">{error}</p> : null}

          <button type="submit" className="login-submit" disabled={loading}>
            {loading ? "Signing in…" : (
              <>
                Sign in
                <HugeiconsIcon icon={ArrowRight01Icon} size={18} strokeWidth={1.5} />
              </>
            )}
          </button>
        </form>

        <div className="login-trust">
          <HugeiconsIcon icon={ShieldKeyIcon} size={12} strokeWidth={1.5} />
          Encrypted end-to-end
        </div>
      </div>
    </div>
  );
}
