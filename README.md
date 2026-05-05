# CyberOne Virtual Assistant (Production Edition)

A conversational Virtual Assistant that registers visitors and identifies residents using Gemini 2.5 Flash Native Audio API and a 3D Avatar interface.

## Tech Stack
- **AI Core:** Gemini 2.5 Flash Native Audio (via WebSockets)
- **Backend:** Node.js + Express (Proxy support for CORS-free local testing)
- **Frontend:** React (Vite) + 3D Avatar (Three.js)
- **Database:** Redis (Stationary Member Registry & Session Storage)

## Project Structure
```text
root/
├── backend/            # Server-side logic, member search, and proxy
├── frontend/           # React 3D Avatar UI
├── docs/               # Technical documentation
├── scripts/            # Admin and test scripts
├── public/uploads      # Visitor photo storage
└── server.js           # Main entry point (Binds to 0.0.0.0 for Docker)
```

## Setup & Prerequisites

### 1. Requirements
- Node.js (v18+)
- **Redis Server** (Use `redis://redis:6379` for Docker Compose)
- **Gemini API Key** (for voice interaction)

### 2. Installation
```bash
# Install all dependencies (Backend + Frontend)
npm run install:all
```

### 3. Environment Configuration

#### Root `.env` (Backend)
Used for server-side logic and Docker deployment.
```env
PORT=3000
WS_PORT=3001
HOST=0.0.0.0              # Required for Docker reachability
JWT_SECRET=your_secret    # Required for secure sessions
GEMINI_API_KEY=your_key
REDIS_URL=redis://localhost:6379
ALLOWED_ORIGINS=https://virtualrp.cubeone.in
```

#### `frontend/.env` (Frontend Build)
Vite requires the `VITE_` prefix for frontend variables.
```env
VITE_API_BASE=            # Leave empty for relative proxy (Recommended)
VITE_WS_URL=              # Leave empty for auto-detection (Recommended)
VITE_GEMINI_API_KEY=your_key
```

## Running the Project

### Production Mode (Docker/Cloud Ready)
```bash
# Build the UI
npm run build

# Start the server
npm start
```
*The assistant will be available at http://localhost:3000*

### Development Mode
```bash
# Start backend (with hot-reload if using nodemon)
node server.js

# Start Frontend (Vite with Proxy)
npm run dev --prefix frontend
```

## Deployment Notes (Cloud Team)
- **Docker Binding:** The backend binds to `0.0.0.0` to be reachable via port mapping.
- **Secure WebSockets:** The frontend dynamically detects the protocol (`ws` vs `wss`) to prevent mixed-content errors on HTTPS.
- **CORS Bypass:** The backend includes proxy routes (`/auth-api`, `/visitor-api`) to forward requests to production servers securely from local origins.
- **Simplified Login:** The UI has been simplified to a Username/Password interface. Endpoint routing is handled automatically in the background.

## Documentation
- [AUDIO_PIPELINE.md](./docs/AUDIO_PIPELINE.md) - Deep dive into voice logic.
- [IMPLEMENTATION_STATUS.md](./docs/IMPLEMENTATION_STATUS.md) - Current feature list.
