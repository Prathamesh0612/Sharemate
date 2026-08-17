import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Connect.module.css'

export default function Connect() {
  const navigate = useNavigate()
  const [displayName, setDisplayName] = useState('')
  const [view, setView] = useState('main') // 'main' | 'create' | 'join'
  const [joinPin, setJoinPin] = useState('')
  const [timeoutMins, setTimeoutMins] = useState(10)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const urlPin = params.get('pin')
    if (urlPin) {
      setJoinPin(urlPin.trim())
      setView('join')
    }
  }, [])

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Logo ── */}
        <div className={styles.logoSection}>
          <img src="/sharemate-logo.png" alt="Sharemate" className={styles.logoImg} />
        </div>

        {/* ── Chain Icon (Glassmorphism Box) ── */}
        <div className={styles.iconBox}>
          <svg className={styles.chainSvg} viewBox="0 0 24 24" fill="none" stroke="#2c2c2c" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
        </div>

        {/* ── Hero Text ── */}
        <div className={styles.heroText}>
          <h1 className={styles.heroTitle}>Live P2P Sharing</h1>
          <h2 className={styles.heroSub}>Real-time P2P group transfers.</h2>
          <div className={styles.badge}>No App. No Server. Unlimited Size.</div>
        </div>

        {/* ── Main View ── */}
        {view === 'main' && (
          <div className={styles.connectSection}>
            {/* Display Name Card */}
            <div className={styles.nameCard}>
              <label className={styles.nameLabel}>Your Display Name</label>
              <input
                className={styles.nameInput}
                type="text"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                placeholder="e.g. Alex"
              />
            </div>

            {/* Room Options */}
            <div className={styles.roomOptions}>
              <button className={styles.roomCard} onClick={() => setView('create')}>
                <h3>Create room</h3>
                <p>Start a room and get a secure 6-digit pin.</p>
              </button>
              <button className={styles.roomCard} onClick={() => setView('join')}>
                <h3>Join room</h3>
                <p>Enter the 6-digit pin to join a live room.</p>
              </button>
            </div>
          </div>
        )}

        {/* ── Create Room View ── */}
        {view === 'create' && (
          <div className={styles.subCard}>
            <button className={styles.backBtn} onClick={() => setView('main')}>← Back</button>
            <h2 className={styles.subTitle}>Create a Room</h2>
            <label className={styles.fieldLabel}>Display Name</label>
            <input
              className={styles.nameInput}
              type="text"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="e.g. Alice"
            />
            
            <label className={styles.fieldLabel}>Session Duration</label>
            <select
              className={styles.nameInput}
              style={{ background: 'rgba(255, 255, 255, 0.5)', border: '1px solid rgba(170, 96, 200, 0.3)', borderRadius: '12px', color: 'var(--color-orchid)', width: '100%', padding: '12px', marginBottom: '20px', outline: 'none' }}
              value={timeoutMins}
              onChange={e => setTimeoutMins(Number(e.target.value))}
            >
              <option value={5}>5 Minutes</option>
              <option value={10}>10 Minutes</option>
              <option value={20}>20 Minutes</option>
              <option value={30}>30 Minutes</option>
              <option value={60}>60 Minutes</option>
            </select>

            <button
              className={styles.primaryBtn}
              onClick={() => {
                if (!displayName.trim()) {
                  alert('Please enter your name');
                  return;
                }
                const num = Math.floor(100000 + Math.random() * 900000).toString();
                const generatedPin = num.split('').join(' ');
                navigate('/connect/room', { state: { pin: generatedPin, name: displayName.trim(), isCreator: true, timeoutMins } });
              }}
            >
              Generate Secure 6-Digit PIN
            </button>
          </div>
        )}

        {/* ── Join Room View ── */}
        {view === 'join' && (
          <div className={styles.subCard}>
            <button className={styles.backBtn} onClick={() => setView('main')}>← Back</button>
            <h2 className={styles.subTitle}>Join a Room</h2>
            <div className={styles.joinRow}>
              <div className={styles.joinField}>
                <label className={styles.fieldLabel}>Your Name</label>
                <input
                  className={styles.nameInput}
                  type="text"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder="e.g. Bob"
                />
              </div>
              <div className={styles.joinField}>
                <label className={styles.fieldLabel}>Enter Room PIN</label>
                <input
                  className={styles.nameInput}
                  type="text"
                  placeholder="7 3 4 9 1 2"
                  value={joinPin}
                  onChange={e => setJoinPin(e.target.value)}
                />
              </div>
            </div>
            <button
              className={styles.primaryBtn}
              onClick={() => {
                if (!displayName.trim()) {
                  alert('Please enter your name');
                  return;
                }
                const cleanedPin = joinPin.replace(/[^0-9]/g, '');
                if (!cleanedPin) {
                  alert('Please enter the 6-digit room PIN to join');
                  return;
                }
                navigate('/connect/room', { state: { pin: cleanedPin, name: displayName.trim(), isCreator: false } });
              }}
            >
              Join Live Session
            </button>
          </div>
        )}

      </main>
      <Footer />
    </div>
  )
}
