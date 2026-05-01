# API Configuration Guide

This project supports production Auth + Visitor APIs (recommended) and an optional local-first mode for safe testing.

## Production Configuration (Default UI Values)
- **Auth Base URL:** `https://societybackend.cubeone.in/api`
- **Visitor API Base URL:** `https://stggateapi.cubeone.in/api`
- **Login token field:** `data.access_token` (used as `Authorization: Bearer <token>` for all Visitor API calls)

---

## Local-First Testing (Optional)
If you want to test without hitting production, set the base URLs back to local and enable mock login:

### 1. Frontend base URLs (`public/index.html`)
- **Auth Base URL:** `http://localhost:3000/api`
- **Visitor API Base URL:** `http://localhost:3000/api`

### 2. Mock login
- Set `MOCK_LOGIN=true` (or run with `NODE_ENV=test`) to allow any username/password against the local `/api/login`.

### 3. Clear Local Storage
In your browser console, run:
```javascript
localStorage.removeItem("authBaseUrl");
localStorage.removeItem("visitorBaseUrl");
localStorage.removeItem("authToken");
```
This forces the UI to pick up the new default production URLs.

---

## Notes
- Visitor logs and uploads are persisted locally only in local-first mode (`visitor_logs.json`, `public/uploads/`).
