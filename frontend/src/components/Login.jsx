import React, { useState } from 'react';

export default function Login({ onLoginSuccess }) {
  // Hardcoded to use the local proxy routes to bypass CORS automatically
  const authBaseUrl = '/auth-api';
  const visitorBaseUrl = '/visitor-api';
  
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    // Persist the proxy URLs so the rest of the app uses them
    localStorage.setItem('authBaseUrl', authBaseUrl);
    localStorage.setItem('visitorBaseUrl', visitorBaseUrl);

    try {
      const cleanUsername = username.trim();
      const url = `${authBaseUrl}/login`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ 
          username: cleanUsername, 
          password: password.trim() 
        }),
      });

      const data = await res.json();

      if (res.ok && (data.success || data.status_code === 200 || data.data?.access_token)) {
        const token = data.token || data.data?.access_token || data.access_token;
        const companyId = data.company_id || data.data?.company_id || "412";
        
        if (token) {
          localStorage.setItem('authToken', token);
          localStorage.setItem('companyId', String(companyId));
          onLoginSuccess();
        } else {
          setError('Authentication successful, but no token was returned.');
        }
      } else {
        setError(data.message || data.error || 'Invalid username or password');
      }
    } catch (err) {
      setError('Connection error. Please ensure the backend server is running.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-card">
        <h1>CyberOne Assistant</h1>
        <p>Please authenticate to access the Virtual Receptionist.</p>
        
        <form onSubmit={handleLogin}>
          <div className="input-group">
            <label>Username / Mobile</label>
            <input 
              type="text" 
              value={username} 
              onChange={(e) => setUsername(e.target.value)}
              placeholder="91xxxxxxxxxx"
              required
            />
          </div>
          
          <div className="input-group">
            <label>Password</label>
            <input 
              type="password" 
              value={password} 
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="btn-live start" disabled={loading}>
            {loading ? 'Authenticating...' : 'Login & Connect'}
          </button>
        </form>
      </div>
    </div>
  );
}
