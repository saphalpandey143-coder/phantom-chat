# 👻 Phantom Chat

Ephemeral · Private · Untraceable

A privacy-first real-time communication PWA.  
No database. No message history. No logs. Everything vanishes on disconnect.

---

## 🚀 Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start the server
npm start

# 3. Open in browser
http://localhost:3000
```

---

## 📁 Project Structure

```
/client
  index.html       → App UI (all screens)
  style.css        → Dark neon theme
  app.js           → Client logic (Socket.IO + WebRTC)
  manifest.json    → PWA manifest (Android installable)
  sw.js            → Service Worker (offline shell)

/server
  server.js        → Node.js + Express + Socket.IO backend

package.json       → Dependencies & scripts
```

---

## 📱 Convert to Android App

1. Deploy your app to a public HTTPS URL (use Render, Railway, or Vercel)
2. Go to **pwabuilder.com**
3. Enter your URL
4. Click **Build** → **Android**
5. Download the APK

---

## 🔧 Features

- ✅ Ephemeral usernames (no signup)
- ✅ Real-time 1-on-1 messaging
- ✅ Group rooms (Socket.IO rooms)
- ✅ WebRTC audio + video calls
- ✅ Group calls (mesh, max 4 users)
- ✅ PWA — installable on Android
- ✅ Zero database — all in-memory
- ✅ Dark neon UI

---

## 🌐 Add TURN Server (for production calls)

Edit `client/app.js` RTC_CONFIG:

```js
const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    {
      urls: 'turn:your.turn.server:3478',
      username: 'your_user',
      credential: 'your_password'
    }
  ]
};
```

Free TURN: Use **Metered.ca** free tier or self-host **Coturn**.

---

## ⚡ Privacy Rules

- Messages are NEVER stored
- Call logs are NEVER stored  
- All state clears on disconnect
- No cookies, no tracking
