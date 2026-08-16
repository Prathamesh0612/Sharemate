import { useState } from 'react'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Receive.module.css'

const METHODS = ['Email', 'PIN', 'Telegram']

export default function Receive() {
  const [method, setMethod] = useState('Email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState(null)
  const [isValidated, setIsValidated] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)

  const handleClear = () => {
    setEmail('')
    setOtp('')
    setPin('')
    setStatus(null)
    setIsValidated(false)
  }

  const handleValidate = () => {
    if (!email.trim() || !otp.trim()) {
      setStatus({ type: 'error', msg: 'Please enter both your email address and OTP code.' })
      return
    }
    setIsValidated(true)
    setStatus({ type: 'success', msg: 'OTP successfully verified! You can now download your files.' })
  }

  const handleResend = () => {
    if (!email.trim()) {
      setStatus({ type: 'error', msg: 'Please enter your email address first to resend OTP.' })
      return
    }
    setStatus({ type: 'success', msg: `A fresh 6-digit OTP has been sent to ${email}.` })
  }

  const handleDownload = () => {
    if (!isValidated && (!email || !otp)) {
      setStatus({ type: 'error', msg: 'Please validate your OTP before downloading.' })
      return
    }
    setIsDownloading(true)
    setStatus({ type: 'success', msg: 'Decrypting files and preparing download bundle...' })

    setTimeout(() => {
      setIsDownloading(false)
      // Create a mock download blob
      const blob = new Blob(['Sharemate Secure Transfer Content\nThank you for using Sharemate!'], { type: 'text/plain' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'sharemate-decrypted-package.txt'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      setStatus({ type: 'success', msg: 'Download complete! File decrypted and saved to your device.' })
    }, 1200)
  }

  const handleGetFilesByPin = () => {
    if (!pin.trim()) {
      setStatus({ type: 'error', msg: 'Please enter your 5-10 digit PIN code.' })
      return
    }
    if (pin.length < 5 || pin.length > 10) {
      setStatus({ type: 'error', msg: 'PIN must be between 5 and 10 digits.' })
      return
    }
    setIsDownloading(true)
    setStatus({ type: 'success', msg: `PIN verified! Retrieving and decrypting package...` })

    setTimeout(() => {
      setIsDownloading(false)
      const blob = new Blob([`Sharemate Secure Transfer Content for PIN ${pin}\nThank you for using Sharemate!`], { type: 'text/plain' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `sharemate-package-${pin}.txt`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      setStatus({ type: 'success', msg: 'Files retrieved successfully and downloaded to your device!' })
    }, 1200)
  }

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Top Hero ── */}
        <div className={styles.heroRow}>
          <div className={styles.heroTitles}>
            <h1 className={styles.heroTitle}>Securely Receive Files</h1>
            <h2 className={styles.heroSub}>
              Enter your OTP or PIN code to verify<br />and download.
            </h2>
          </div>
          <div className={styles.heroLogo}>
            <img src="/sharemate-logo.png" alt="Sharemate" className={styles.logoImg} />
          </div>
        </div>

        {/* ── Main Receive Card (Glassmorphism) ── */}
        <div className={styles.card}>
          {/* Card Header */}
          <div className={styles.cardHeader}>
            <div className={styles.headerLeft}>
              <h2 className={styles.cardTitle}>Receive File</h2>
              <p className={styles.cardSub}>Verify your identity to unlock</p>
            </div>
            <button className={styles.clearBtn} onClick={handleClear} type="button">
              Clear
            </button>
          </div>

          {/* Delivery Method Pills Bar */}
          <div className={styles.methodBar}>
            {METHODS.map(m => (
              <button
                key={m}
                type="button"
                className={`${styles.methodBtn} ${method === m ? styles.methodActive : ''}`}
                onClick={() => {
                  setMethod(m)
                  setStatus(null)
                }}
              >
                {m}
              </button>
            ))}
          </div>

          {/* Status Message */}
          {status && (
            <div className={status.type === 'error' ? styles.errorMsg : styles.successMsg}>
              {status.msg}
            </div>
          )}

          {/* ──────── TAB 1: EMAIL ──────── */}
          {method === 'Email' && (
            <>
              {/* Your Email Address */}
              <div className={styles.inputGroup}>
                <label className={styles.fieldLabel}>Your Email Address</label>
                <input
                  className={styles.textInput}
                  type="email"
                  placeholder="someone@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </div>

              {/* Your OTP */}
              <div className={styles.inputGroup}>
                <label className={styles.fieldLabel}>Your OTP</label>
                <input
                  className={styles.textInput}
                  type="text"
                  placeholder="Enter OTP (e.g. 849201)"
                  value={otp}
                  onChange={e => setOtp(e.target.value)}
                />
              </div>

              {/* Captcha Card */}
              <div className={styles.captchaCard}>
                <h3 className={styles.captchaTitle}>Security Captcha Verification Required</h3>
                <p className={styles.captchaSub}>
                  Email delivery mode requires human verification to protect recipient mailboxes from spam bots.
                </p>
              </div>

              {/* Action Buttons Row */}
              <div className={styles.emailActionRow}>
                <button
                  type="button"
                  className={styles.validateBtn}
                  onClick={handleValidate}
                >
                  Validate
                </button>
                <button
                  type="button"
                  className={styles.downloadBtn}
                  onClick={handleDownload}
                  disabled={isDownloading}
                >
                  {isDownloading ? 'Downloading...' : 'Download File'}
                </button>
                <button
                  type="button"
                  className={styles.resendBtn}
                  onClick={handleResend}
                >
                  Resend
                </button>
              </div>
            </>
          )}

          {/* ──────── TAB 2: PIN ──────── */}
          {method === 'PIN' && (
            <>
              <div className={styles.inputGroup}>
                <label className={styles.fieldLabel}>Enter PIN (5-10 Digits)</label>
                <input
                  className={`${styles.textInput} ${styles.pinInput}`}
                  type="text"
                  placeholder="......."
                  value={pin}
                  onChange={e => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                  maxLength={10}
                />
              </div>

              <div className={styles.pinActionRow}>
                <button
                  type="button"
                  className={styles.getFilesBtn}
                  onClick={handleGetFilesByPin}
                  disabled={isDownloading}
                >
                  {isDownloading ? 'Retrieving...' : 'Get Files'}
                </button>
              </div>
            </>
          )}

          {/* ──────── TAB 3: TELEGRAM ──────── */}
          {method === 'Telegram' && (
            <div className={styles.telegramBox}>
              <div className={styles.telegramIconCircle}>
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13"></line>
                  <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                </svg>
              </div>
              <h3 className={styles.telegramTitle}>Telegram Retrieval</h3>
              <p className={styles.telegramSub}>Under Synchronization</p>
              <div className={styles.telegramCard}>
                We&apos;re re-linking our bot&apos;s secure retrieval nodes to ensure faster file delivery. We&apos;ll be back online momentarily!
              </div>
            </div>
          )}

        </div>
      </main>
      <Footer />
    </div>
  )
}
