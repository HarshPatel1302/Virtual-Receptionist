# Local Testing Guide (Audio Enhancement Branch)

This document explains the current local-first configuration for the `enhance-audio-processing` branch. To ensure a safe testing environment for audio improvements, the project has been modified to handle all API requests locally.

## Current Local Configuration
- **Auth Base URL:** `http://localhost:3000/api`
- **Visitor API Base URL:** `http://localhost:3000/api`
- **Mock Login:** Any username/password will work (returns `mock-token-123456789`).
- **Data Storage:** Visitor logs are saved locally to `visitor_logs.json`.
- **Photo Uploads:** Images are saved to `public/uploads/`.

---

## How to Revert to Production
Once audio testing is complete and you are ready to merge into `master`, follow these steps to restore the production connection:

### 1. Update Frontend URLs (`public/index.html`)
Change the default values and placeholders back to the production endpoints:
- **Auth Base URL:** `https://societybackend.cubeone.in/api`
- **Visitor API Base URL:** `https://stggateapi.cubeone.in/api`

### 2. Clean Up Backend Routes (`serverApp.js`)
Remove the mock `/api/login` and the `apiRouter` logic from `serverApp.js`. 
Ensure that the visitor endpoints are only mounted to their original non-prefixed paths if the production API expects them that way.

### 3. Clear Local Storage
In your browser console, run:
```javascript
localStorage.removeItem("authBaseUrl");
localStorage.removeItem("visitorBaseUrl");
localStorage.removeItem("authToken");
```
This forces the UI to pick up the new default production URLs.

---

## Why this was done
To enhance audio processing, we need to perform many "dummy" registrations and voice tests. Using the local environment prevents:
1.  **Polluting Production Data:** No fake visitor logs are sent to the live society database.
2.  **API Rate Limiting:** We can test the login and registration flow as many times as needed without hitting production limits.
3.  **Network Latency:** Local API calls are near-instant, allowing for faster debugging of the audio-to-tool-execution loop.
