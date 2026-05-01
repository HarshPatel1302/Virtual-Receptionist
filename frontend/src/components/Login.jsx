import React, { useState } from 'react';

export default function Login({ onLoginSuccess }) {
  const defaultAuthBaseUrl = import.meta.env.DEV ? '/auth-api' : 'https://societybackend.cubeone.in/api';
  const defaultVisitorBaseUrl = import.meta.env.DEV ? '/visitor-api' : 'https://stggateapi.cubeone.in/api';
  const storedAuthBaseUrl = localStorage.getItem('authBaseUrl');
  const storedVisitorBaseUrl = localStorage.getItem('visitorBaseUrl');
  const [authBaseUrl, setAuthBaseUrl] = useState(
    import.meta.env.DEV && storedAuthBaseUrl === '/api' ? defaultAuthBaseUrl : (storedAuthBaseUrl || defaultAuthBaseUrl)
  );
  const [visitorBaseUrl, setVisitorBaseUrl] = useState(
    import.meta.env.DEV && storedVisitorBaseUrl === '/api' ? defaultVisitorBaseUrl : (storedVisitorBaseUrl || defaultVisitorBaseUrl)
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    localStorage.setItem('authBaseUrl', authBaseUrl);
    localStorage.setItem('visitorBaseUrl', visitorBaseUrl);

    try {
      const cleanUsername = username.trim();

      const baseUrlClean = authBaseUrl.replace(/\/+$/, "");
      const url = `${baseUrlClean}/login`;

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
      setError('Connection error. Please verify your Auth Base URL.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-card">
        <h1>CyberOne Assistant</h1>
        <p>Configure your API endpoints and authenticate.</p>
        
        <form onSubmit={handleLogin}>
          <div className="input-group">
            <label>Auth Base URL</label>
            <input 
              type="text" 
              value={authBaseUrl} 
              onChange={(e) => setAuthBaseUrl(e.target.value)}
              placeholder="https://societybackend.cubeone.in/api"
              required
            />
          </div>

          <div className="input-group">
            <label>Visitor API Base URL</label>
            <input 
              type="text" 
              value={visitorBaseUrl} 
              onChange={(e) => setVisitorBaseUrl(e.target.value)}
              placeholder="https://stggateapi.cubeone.in/api"
              required
            />
          </div>

          <div style={{ display: 'flex', gap: '1rem' }}>
            <div className="input-group" style={{ flex: 1 }}>
              <label>Username / Mobile</label>
              <input 
                type="text" 
                value={username} 
                onChange={(e) => setUsername(e.target.value)}
                placeholder="91xxxxxxxxxx"
                required
              />
            </div>
            
            <div className="input-group" style={{ flex: 1 }}>
              <label>Password</label>
              <input 
                type="password" 
                value={password} 
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>
          </div>

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="btn-live start" disabled={loading}>
            {loading ? 'Authenticating...' : 'Connect & Login'}
          </button>
        </form>
      </div>
    </div>
  );
}
