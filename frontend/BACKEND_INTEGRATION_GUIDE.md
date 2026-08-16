# Sharemate – Backend Integration & API Hookup Guide

This guide is designed for **developers and AI assistants** integrating backend APIs (Node.js, Express, FastAPI, Django, Go, WebSockets, Supabase, Redis, etc.) into the **Sharemate Frontend**.

---

## 📌 Golden Rules

1. **Keep CSS Modules Intact**: Do not modify CSS classes or change structural wrapper elements (`<div className={styles.page}>`, `<div className={styles.formCard}>`, etc.).
2. **Handle Loading & Error States Gracefully**: Use the existing input/button states. Do not replace entire DOM trees with raw error text.
3. **Use Environment Variables**: Store your API base URL in `sharemate-app/.env` as `VITE_API_BASE_URL`.

```bash
# sharemate-app/.env
VITE_API_BASE_URL=http://localhost:5000/api
VITE_WS_URL=ws://localhost:5000/ws
```

---

## 🔌 Page-by-Page Integration Points

### 1. `Send.jsx` (`/send`)

#### UI State Already Implemented:
- `method`: `'Email' | 'Telegram' | 'QR' | 'PIN' | 'Connect'`
- `recipient`: String (email address)
- `mode`: `'file' | 'text'`
- `files`: Array of `File` objects
- `text`: String (sensitive text to encrypt)
- `alsoQR`: Boolean
- `alsoPIN`: Boolean
- **Advance Security State**: `otpLength`, `otpType`, `linkPolicy`, `accessLimit`, `expiryDays`, `expiryHrs`, `expiryMins`, `expirySec`

#### Hookup Point:
Find the `Upload & Secure` button click handler:
```jsx
// In sharemate-app/src/pages/Send.jsx
const handleUpload = async () => {
  const formData = new FormData()
  
  if (mode === 'file') {
    files.forEach(f => formData.append('files', f))
  } else {
    formData.append('text', text)
  }

  formData.append('deliveryMethod', method)
  formData.append('recipient', recipient)
  formData.append('generateQR', alsoQR)
  formData.append('generatePIN', alsoPIN)
  
  // Advance Security Payload
  formData.append('securityConfig', JSON.stringify({
    otpLength,
    otpType,
    linkPolicy,
    accessLimit,
    expiry: { days: expiryDays, hrs: expiryHrs, mins: expiryMins, sec: expirySec }
  }))

  try {
    const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/upload`, {
      method: 'POST',
      body: formData,
    })
    const data = await res.json()
    // Handle response (e.g. show success modal, display generated PIN/QR code)
  } catch (err) {
    console.error('Upload failed:', err)
  }
}
```

---

### 2. `Receive.jsx` (`/receive`)

#### UI State Already Implemented:
- `mode`: `'Email OTP' | 'PIN Code' | 'Direct Link'`
- `code`: String (entered OTP/PIN/link)
- `status`: `{ type: 'error' | 'success', msg: string }`

#### Hookup Point:
Find `handleValidate`:
```jsx
// In sharemate-app/src/pages/Receive.jsx
const handleValidate = async () => {
  if (!code.trim()) {
    setStatus({ type: 'error', msg: 'Please enter a valid code' })
    return
  }

  try {
    const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, code }),
    })
    const data = await res.json()
    
    if (res.ok) {
      setStatus({ type: 'success', msg: 'Verification successful! Downloading file...' })
      // Trigger browser file download with decrypted blob or download URL:
      window.location.href = data.downloadUrl
    } else {
      setStatus({ type: 'error', msg: data.message || 'Invalid or expired code' })
    }
  } catch (err) {
    setStatus({ type: 'error', msg: 'Server connection error' })
  }
}
```

---

### 3. `Connect.jsx` (`/connect`)

#### UI State Already Implemented:
- `displayName`: String
- `joinPin`: String

#### Hookup Point:
- **Create Room**: Trigger API/WebSocket to allocate room session and navigate to `/connect/room` with session info:
```jsx
const handleCreateRoom = async () => {
  const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/room/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName }),
  })
  const { pin, roomId } = await res.json()
  navigate('/connect/room', { state: { pin, roomId, displayName } })
}
```
- **Join Room**:
```jsx
const handleJoinRoom = async () => {
  const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/room/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: joinPin, displayName }),
  })
  if (res.ok) {
    const { roomId } = await res.json()
    navigate('/connect/room', { state: { pin: joinPin, roomId, displayName } })
  }
}
```

---

### 4. `ConnectRoom.jsx` (`/connect/room`)

#### UI State Already Implemented:
- `messages`: Array of `{ text, from: 'me' | 'other', time }`
- File upload input (`roomFileInput`)
- Message input & Send button

#### Hookup Point (WebSocket / WebRTC / Socket.io):
```jsx
// In sharemate-app/src/pages/ConnectRoom.jsx
useEffect(() => {
  const socket = new WebSocket(`${import.meta.env.VITE_WS_URL}/room/${roomId}`)
  
  socket.onmessage = (event) => {
    const incoming = JSON.parse(event.data)
    setMessages(prev => [...prev, {
      text: incoming.text,
      from: incoming.sender === displayName ? 'me' : 'other',
      time: incoming.time
    }])
  }

  return () => socket.close()
}, [roomId])

const handleSend = () => {
  if (!message.trim()) return
  socket.send(JSON.stringify({ text: message, sender: displayName, time: new Date().toLocaleTimeString() }))
  setMessage('')
}
```

---

## 📂 Static Asset Protection

These assets MUST remain at `sharemate-app/public/`:
- `public/sharemate-logo.png` — High-resolution brand logo (with airplane and house icons, tight bounds).
- `public/sharemate-balls.png` — 3D spheres background graphic used in `Home.jsx`.
