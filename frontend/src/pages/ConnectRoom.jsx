import { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './ConnectRoom.module.css'
import Peer from 'peerjs'

const MAX_CHUNK = 16 * 1024; // 16 KB (Safe WebRTC transmission chunk size)
const MAX_P2P_FILE_SIZE = 250 * 1024 * 1024; // 250 MB limit for direct transfer

export default function ConnectRoom() {
  const navigate = useNavigate()
  const location = useLocation()
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState([])
  const [connected, setConnected] = useState(false)
  const [participantsCount, setParticipantsCount] = useState(1)
  const bottomRef = useRef(null)

  const pin = location.state?.pin || ''
  const myName = location.state?.name || ''
  const isCreator = !!location.state?.isCreator

  // Transfer states
  const [copiedPin, setCopiedPin] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState(null)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [downloadProgress, setDownloadProgress] = useState(0)
  const [uploadingFile, setUploadingFile] = useState('')
  const [downloadingFile, setDownloadingFile] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)

  // Peer & Connection Refs
  const peerRef = useRef(null)
  const connsRef = useRef(new Map())
  const fileInputRef = useRef(null)
  const pendingFiles = useRef({})
  const sentMsgIds = useRef(new Set())
  const connectionSetupDone = useRef(new Set())

  // Timeout/Timer states
  const sessionStartRef = useRef(null)
  const timerIntervalRef = useRef(null)
  const stateTimeout = location.state?.timeoutMins ? location.state.timeoutMins * 60 * 1000 : 10 * 60 * 1000
  const [timeLeft, setTimeLeft] = useState(stateTimeout)
  const durationRef = useRef(stateTimeout)

  useEffect(() => {
    if (!pin || !myName) {
      navigate('/connect')
    }
  }, [pin, myName, navigate])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const addMsg = (msg) => {
    setMessages(prev => [
      ...prev,
      {
        ...msg,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }
    ])
  }

  const broadcastToAll = useCallback((data, excludeConnId = null) => {
    for (const [id, c] of connsRef.current.entries()) {
      if (id !== excludeConnId && c.open) {
        try { c.send(data); } catch (e) { console.error('Send error:', e); }
      }
    }
  }, [])

  const handleSessionExpired = useCallback(() => {
    if (isCreator) {
      broadcastToAll({ type: 'room-closed' })
    }
    for (const c of connsRef.current.values()) { c.close() }
    connsRef.current.clear()
    peerRef.current?.destroy()
    addMsg({ type: 'system', text: '⏰ Session expired.' })
    setConnected(false)
    setTimeout(() => navigate('/connect'), 4000)
  }, [isCreator, navigate, broadcastToAll])

  const startSessionTimer = useCallback(() => {
    if (sessionStartRef.current) return
    sessionStartRef.current = Date.now()
    clearInterval(timerIntervalRef.current)
    timerIntervalRef.current = setInterval(() => {
      const remaining = durationRef.current - (Date.now() - sessionStartRef.current)
      setTimeLeft(Math.max(0, remaining))
      if (remaining <= 0) {
        clearInterval(timerIntervalRef.current)
        handleSessionExpired()
      }
    }, 1000)
  }, [handleSessionExpired])

  useEffect(() => {
    return () => {
      clearInterval(timerIntervalRef.current)
    }
  }, [])

  // Setup connection handlers (relays if host, accumulates if client)
  const setupConnection = useCallback((conn, isHost) => {
    if (connectionSetupDone.current.has(conn.peer)) return
    connectionSetupDone.current.add(conn.peer)

    conn.on('open', () => {
      connsRef.current.set(conn.peer, conn)
      setConnected(true)

      if (isHost) {
        const newCount = connsRef.current.size + 1
        setParticipantsCount(newCount)
        const remainingTime = sessionStartRef.current ? (durationRef.current - (Date.now() - sessionStartRef.current)) : durationRef.current
        broadcastToAll({ type: 'metadata', count: newCount, timeLeft: remainingTime })
        addMsg({ type: 'system', text: `🟢 A user joined the room.` })
      } else {
        addMsg({ type: 'system', text: `🟢 Connected to live session!` })
        setTimeout(() => {
          try { conn.send({ type: 'user-joined', senderName: myName }); } catch (e) {}
        }, 200)
      }
    })

    conn.on('data', (data) => {
      if (isHost) {
        broadcastToAll(data, conn.peer)
      }

      switch (data.type) {
        case 'user-joined':
          if (isHost) {
            const newCount = connsRef.current.size + 1
            setParticipantsCount(newCount)
            const remainingTime = sessionStartRef.current ? (durationRef.current - (Date.now() - sessionStartRef.current)) : durationRef.current
            broadcastToAll({ type: 'metadata', count: newCount, timeLeft: remainingTime })
            addMsg({ type: 'system', text: `🟢 ${data.senderName} joined.` })
          } else {
            addMsg({ type: 'system', text: `🟢 ${data.senderName} joined.` })
          }
          break

        case 'metadata':
          if (data.count) setParticipantsCount(data.count)
          if (data.timeLeft !== undefined) {
            durationRef.current = data.timeLeft
            sessionStartRef.current = Date.now()
            setTimeLeft(data.timeLeft)
            startSessionTimer()
          }
          break

        case 'text':
          if (data.id && sentMsgIds.current.has(data.id)) break
          addMsg({ type: 'text', text: data.content, from: 'them', senderName: data.senderName })
          break

        case 'file-meta': {
          const size = Number(data.size)
          if (!data.id || !Number.isFinite(size) || size <= 0 || size > MAX_P2P_FILE_SIZE) {
            addMsg({ type: 'system', text: '⚠️ Rejected an invalid file transfer.' })
            break
          }
          pendingFiles.current[data.id] = {
            name: data.name,
            fileType: data.fileType || 'application/octet-stream',
            size,
            chunks: [],
            received: 0
          }
          if (!data.senderId || !sentMsgIds.current.has(data.senderId)) {
            setDownloadingFile(data.name)
            setIsDownloading(true)
            setDownloadProgress(0)
            addMsg({ type: 'system', text: `📥 Receiving "${data.name}" from ${data.senderName || 'someone'}…` })
          }
          break
        }

        case 'file-chunk': {
          const f = pendingFiles.current[data.id]
          if (!f) break

          let chunkData = data.chunk
          if (chunkData && chunkData.type === 'Buffer' && Array.isArray(chunkData.data)) {
            chunkData = new Uint8Array(chunkData.data).buffer
          } else if (chunkData instanceof Uint8Array) {
            chunkData = chunkData.buffer
          }

          const chunkSize = chunkData?.byteLength || chunkData?.length || 0
          if (!Number.isFinite(chunkSize) || chunkSize <= 0 || chunkSize > MAX_CHUNK || f.received + chunkSize > f.size + MAX_CHUNK) {
            delete pendingFiles.current[data.id]
            addMsg({ type: 'system', text: '⚠️ File transfer corrupted.' })
            break
          }

          f.chunks[data.index] = chunkData
          f.received += chunkSize

          if (!data.senderId || !sentMsgIds.current.has(data.senderId)) {
            setDownloadProgress(Math.min(100, Math.floor((f.received / f.size) * 100)))
          }

          if (f.received >= f.size) {
            if (!data.senderId || !sentMsgIds.current.has(data.senderId)) {
              const validChunks = f.chunks.filter(c => c !== undefined)
              const blob = new Blob(validChunks, { type: f.fileType })
              const url = URL.createObjectURL(blob)
              addMsg({ type: 'file', name: f.name, url, from: 'them', senderName: data.senderName })
              setIsDownloading(false)
              setDownloadProgress(0)
              setDownloadingFile('')
            }
            delete pendingFiles.current[data.id]
          }
          break
        }

        case 'room-closed':
          addMsg({ type: 'system', text: '🔴 The host has closed this room.' })
          conn.close()
          if (!isHost) {
            setTimeout(() => navigate('/connect'), 3000)
          }
          break

        default:
          break
      }
    })

    conn.on('close', () => {
      connsRef.current.delete(conn.peer)
      connectionSetupDone.current.delete(conn.peer)

      if (isHost) {
        const newCount = connsRef.current.size + 1
        setParticipantsCount(newCount)
        broadcastToAll({ type: 'metadata', count: newCount })
        addMsg({ type: 'system', text: `🔴 A user disconnected.` })
      } else {
        setConnected(false)
        addMsg({ type: 'system', text: `🔴 Disconnected from host.` })
      }
    })
  }, [broadcastToAll, myName, isCreator, navigate])

  // Initialize PeerJS
  useEffect(() => {
    if (!pin || !myName) return

    const cleanPin = pin.replace(/\s+/g, '')
    const peerId = isCreator ? `sharemate_room_${cleanPin}` : undefined
    const peer = new Peer(peerId, {
      host: '0.peerjs.com',
      secure: true,
      port: 443,
      path: '/',
      debug: 2,
      config: {
        iceServers: [
          // STUN servers for NAT discovery
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:global.stun.twilio.com:3478' },
          // Free TURN relay servers (Open Relay Project) for symmetric NAT / mobile carriers
          {
            urls: 'turn:openrelay.metered.ca:80',
            username: 'openrelayproject',
            credential: 'openrelayproject'
          },
          {
            urls: 'turn:openrelay.metered.ca:443',
            username: 'openrelayproject',
            credential: 'openrelayproject'
          },
          {
            urls: 'turn:openrelay.metered.ca:443?transport=tcp',
            username: 'openrelayproject',
            credential: 'openrelayproject'
          }
        ]
      }
    })

    peerRef.current = peer
    let retryCount = 0
    const MAX_RETRIES = 3

    peer.on('open', (id) => {
      if (isCreator) {
        setConnected(true)
        addMsg({ type: 'system', text: `🟢 Live room active! 6-Digit PIN is ${pin}.` })
        startSessionTimer()
        peer.on('connection', (conn) => setupConnection(conn, true))
      } else {
        const attemptConnect = () => {
          const targetPeerId = `sharemate_room_${cleanPin}`
          addMsg({ type: 'system', text: `🔄 Connecting to room...${retryCount > 0 ? ` (attempt ${retryCount + 1})` : ''}` })
          const conn = peer.connect(targetPeerId, { reliable: true, serialization: 'binary' })

          // If connection doesn't open within 8 seconds, retry
          const connectTimeout = setTimeout(() => {
            if (!conn.open && retryCount < MAX_RETRIES) {
              retryCount++
              addMsg({ type: 'system', text: `⏳ Connection slow, retrying...` })
              conn.close()
              attemptConnect()
            } else if (!conn.open) {
              addMsg({ type: 'system', text: `❌ Could not connect after ${MAX_RETRIES + 1} attempts. Check PIN and try again.` })
            }
          }, 8000)

          conn.on('open', () => {
            clearTimeout(connectTimeout)
            retryCount = 0
          })

          setupConnection(conn, false)
        }
        attemptConnect()
      }
    })

    peer.on('error', (err) => {
      let customErr = err.message
      if (err.type === 'unavailable-id') {
        customErr = 'This room PIN is currently in use. Please create a new PIN.'
      } else if (err.type === 'peer-unavailable') {
        customErr = 'Room not found. Make sure the host has the room open and PIN is correct.'
      } else if (err.type === 'network') {
        customErr = 'Network error. Check your internet connection and try again.'
      } else if (err.type === 'disconnected') {
        customErr = 'Lost connection to server. Attempting to reconnect...'
        peer.reconnect()
      }
      addMsg({ type: 'system', text: `⚠️ Connection alert: ${customErr}` })
    })

    peer.on('disconnected', () => {
      addMsg({ type: 'system', text: '⚠️ Disconnected from signaling server. Reconnecting...' })
      setTimeout(() => {
        if (!peer.destroyed) {
          peer.reconnect()
        }
      }, 2000)
    })

    return () => {
      if (isCreator) {
        broadcastToAll({ type: 'room-closed' })
      }
      peer.destroy()
    }
  }, [pin, isCreator, myName, setupConnection, broadcastToAll, startSessionTimer])

  const handleSend = () => {
    if (!message.trim() || !connected) return
    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    sentMsgIds.current.add(msgId)

    broadcastToAll({ type: 'text', content: message.trim(), id: msgId, senderName: myName })
    addMsg({ type: 'text', text: message.trim(), from: 'me', senderName: myName })
    setMessage('')
  }

  const handleSendFile = (e) => {
    const file = e.target.files?.[0]
    if (!file || !connected) return

    if (file.size > MAX_P2P_FILE_SIZE) {
      alert('P2P file size is limited to 250 MB.')
      return
    }

    const id = Math.random().toString(36).slice(2)
    const senderId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    sentMsgIds.current.add(senderId)

    broadcastToAll({
      type: 'file-meta',
      id,
      name: file.name,
      fileType: file.type || 'application/octet-stream',
      size: file.size,
      senderId,
      senderName: myName
    })

    setUploadingFile(file.name)
    setIsUploading(true)
    setUploadProgress(0)
    addMsg({ type: 'system', text: `📤 Sending "${file.name}" (${(file.size / 1024 / 1024).toFixed(2)} MB)…` })

    let offset = 0
    let chunkIndex = 0
    const reader = new FileReader()

    const readNextChunk = () => {
      if (offset >= file.size) {
        addMsg({ type: 'file', name: file.name, url: URL.createObjectURL(file), from: 'me', senderName: myName })
        addMsg({ type: 'system', text: `✅ "${file.name}" sent successfully!` })
        setIsUploading(false)
        setUploadProgress(100)
        setUploadingFile('')
        return
      }
      reader.readAsArrayBuffer(file.slice(offset, offset + MAX_CHUNK))
    }

    reader.onload = (event) => {
      if (peerRef.current?.destroyed) {
        setIsUploading(false)
        return
      }
      const buffer = event.target.result
      broadcastToAll({
        type: 'file-chunk',
        id,
        index: chunkIndex++,
        chunk: buffer,
        senderId
      })
      offset += buffer.byteLength
      setUploadProgress(Math.min(99, Math.floor((offset / file.size) * 100)))
      setTimeout(readNextChunk, 20)
    }

    reader.onerror = () => {
      alert('Failed to read file.')
      setIsUploading(false)
    }

    readNextChunk()
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Logo ── */}
        <div className={styles.logoSection}>
          <img src="/sharemate-logo.png" alt="Sharemate" className={styles.logoImg} />
        </div>

        {/* ── Chat Card (Glassmorphism) ── */}
        <div className={styles.chatCard}>
          {/* Card Header */}
          <div className={styles.cardHeader}>
            <button className={styles.backBtn} onClick={() => navigate('/connect')}>
              ← Back
            </button>
            <h2 className={styles.cardTitle}>Live Connect ({participantsCount})</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                background: 'rgba(234, 189, 230, 0.5)',
                borderRadius: '9999px',
                padding: '6px 14px',
                fontSize: '14px',
                fontWeight: 'bold',
                fontFamily: 'monospace',
                color: timeLeft < 60 * 1000 ? '#f85149' : 'var(--color-orchid)',
                border: timeLeft < 60 * 1000 ? '1px solid rgba(248, 81, 73, 0.4)' : 'none'
              }} title="Session Time Remaining">
                ⏱️ {(() => {
                  const s = Math.floor(timeLeft / 1000);
                  const mins = Math.floor(s / 60);
                  const secs = s % 60;
                  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
                })()}
              </div>

              <div className={styles.pinBadge} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className={styles.pinLabel}>PIN:</span>
                <strong className={styles.pinVal}>{pin}</strong>
                <button 
                  onClick={() => {
                    navigator.clipboard.writeText(pin.replace(/\s+/g, ''));
                    setCopiedPin(true);
                    setTimeout(() => setCopiedPin(false), 2000);
                  }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-orchid)', display: 'flex', alignItems: 'center', padding: '2px' }}
                  title="Copy PIN"
                >
                  {copiedPin ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Active file transfer progress bar */}
          {(isUploading || isDownloading) && (
            <div style={{ padding: '12px 32px', background: 'rgba(170, 96, 200, 0.1)', borderBottom: '1px solid rgba(170, 96, 200, 0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--color-orchid)', marginBottom: '4px', fontWeight: 'bold' }}>
                <span>{isUploading ? `Uploading: ${uploadingFile}` : `Downloading: ${downloadingFile}`}</span>
                <span>{isUploading ? `${uploadProgress}%` : `${downloadProgress}%`}</span>
              </div>
              <div style={{ width: '100%', height: '6px', background: 'rgba(170, 96, 200, 0.2)', borderRadius: '3px', overflow: 'hidden' }}>
                <div style={{ width: `${isUploading ? uploadProgress : downloadProgress}%`, height: '100%', background: 'var(--color-orchid)', transition: 'width 0.1s' }} />
              </div>
            </div>
          )}

          {/* Messages Area */}
          <div className={styles.messagesArea}>
            {messages.length === 0 ? (
              <div className={styles.emptyWrap}>
                <p className={styles.emptyMsg}>Send your first message or file</p>
              </div>
            ) : (
              messages.map((m, i) => {
                if (m.type === 'system') {
                  return (
                    <div key={i} style={{ alignSelf: 'center', background: 'rgba(170, 96, 200, 0.1)', color: 'var(--color-orchid)', padding: '6px 16px', borderRadius: '12px', fontSize: '13px', fontWeight: '600', margin: '6px 0' }}>
                      {m.text}
                    </div>
                  )
                }

                if (m.type === 'file') {
                  return (
                    <div
                      key={i}
                      className={`${styles.bubble} ${m.from === 'me' ? styles.myBubble : styles.otherBubble}`}
                    >
                      {m.from !== 'me' && <span style={{ fontSize: '11px', fontWeight: 'bold', display: 'block', marginBottom: '2px' }}>{m.senderName}</span>}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0' }}>
                        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                          <polyline points="14 2 14 8 20 8" />
                        </svg>
                        <span style={{ fontWeight: '600', textDecoration: 'underline' }}>{m.name}</span>
                      </div>
                      <a href={m.url} download={m.name} style={{ display: 'inline-block', background: 'white', color: 'var(--color-orchid)', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', marginTop: '4px', textDecoration: 'none', textAlign: 'center' }}>
                        Download File
                      </a>
                      <span className={styles.time}>{m.time}</span>
                    </div>
                  )
                }

                return (
                  <div
                    key={i}
                    className={`${styles.bubble} ${m.from === 'me' ? styles.myBubble : styles.otherBubble}`}
                    style={{ position: 'relative', paddingRight: '40px' }}
                  >
                    {m.from !== 'me' && <span style={{ fontSize: '11px', fontWeight: 'bold', display: 'block', marginBottom: '2px' }}>{m.senderName}</span>}
                    <span className={styles.bubbleText} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', display: 'block' }}>{m.text}</span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(m.text);
                        setCopiedMsgId(i);
                        setTimeout(() => setCopiedMsgId(null), 2000);
                      }}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        top: '8px',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: m.from === 'me' ? 'rgba(255,255,255,0.75)' : 'var(--color-orchid)',
                        padding: '4px',
                        display: 'flex',
                        alignItems: 'center'
                      }}
                      title="Copy Message"
                    >
                      {copiedMsgId === i ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                      )}
                    </button>
                    <span className={styles.time}>{m.time}</span>
                  </div>
                )
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Bar */}
          <div className={styles.inputBar}>
            <label className={styles.circleBtn} htmlFor="roomFileInput" title="Upload file">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2.2">
                <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
                <path d="M12 13V8m0 0-3 3m3-3 3 3" />
              </svg>
            </label>
            <input id="roomFileInput" type="file" onChange={handleSendFile} hidden ref={fileInputRef} />

            <input
              className={styles.msgInput}
              type="text"
              placeholder={connected ? "Type your message....." : "Connecting to room..."}
              value={message}
              onChange={e => setMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={!connected}
            />

            <button className={styles.circleBtn} onClick={handleSend} disabled={!connected} title="Send">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2.2">
                <path d="m22 2-7 20-4-9-9-4Z" />
                <path d="M22 2 11 13" />
              </svg>
            </button>
          </div>
        </div>

      </main>
      <Footer />
    </div>
  )
}
