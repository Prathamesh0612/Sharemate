import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './ConnectRoom.module.css'

const DEMO_PIN = '7 3 4 9'

export default function ConnectRoom() {
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState([])
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSend = () => {
    if (!message.trim()) return
    setMessages(prev => [
      ...prev,
      {
        text: message,
        from: 'me',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ])
    setMessage('')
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
            <h2 className={styles.cardTitle}>Live Connect</h2>
            <div className={styles.pinBadge}>
              <span className={styles.pinLabel}>PIN:</span>
              <strong className={styles.pinVal}>{DEMO_PIN}</strong>
            </div>
          </div>

          {/* Messages Area */}
          <div className={styles.messagesArea}>
            {messages.length === 0 ? (
              <div className={styles.emptyWrap}>
                <p className={styles.emptyMsg}>Send your first message or file</p>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  className={`${styles.bubble} ${m.from === 'me' ? styles.myBubble : styles.otherBubble}`}
                >
                  <span className={styles.bubbleText}>{m.text}</span>
                  <span className={styles.time}>{m.time}</span>
                </div>
              ))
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
            <input id="roomFileInput" type="file" hidden />

            <input
              className={styles.msgInput}
              type="text"
              placeholder="Type your message....."
              value={message}
              onChange={e => setMessage(e.target.value)}
              onKeyDown={handleKeyDown}
            />

            <button className={styles.circleBtn} onClick={handleSend} title="Send">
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
