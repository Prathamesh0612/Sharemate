import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import QRCode from 'react-qr-code'
import { Heart, Copy, Check, ExternalLink, ArrowLeft, ShieldCheck, Zap, Server, Sparkles } from 'lucide-react'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Donate.module.css'

const UPI_ID = 'prathamesh0612@indie'
const UPI_NAME = 'ShareMate'
const PRESET_AMOUNTS = [21, 51, 101, 251, 501]

export default function Donate() {
  const navigate = useNavigate()
  const [copied, setCopied] = useState(false)
  const [selectedAmt, setSelectedAmt] = useState(null)
  const [customAmt, setCustomAmt] = useState('')

  const activeAmount = customAmt ? Number(customAmt) : selectedAmt

  const upiUrl = activeAmount && activeAmount > 0
    ? `upi://pay?pa=${UPI_ID}&pn=${encodeURIComponent(UPI_NAME)}&am=${activeAmount}&cu=INR&tn=${encodeURIComponent('Support ShareMate')}`
    : `upi://pay?pa=${UPI_ID}&pn=${encodeURIComponent(UPI_NAME)}&cu=INR&tn=${encodeURIComponent('Support ShareMate')}`

  const copyUpi = () => {
    navigator.clipboard.writeText(UPI_ID).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    })
  }

  const handleSelectPreset = (amt) => {
    if (selectedAmt === amt && !customAmt) {
      setSelectedAmt(null)
    } else {
      setSelectedAmt(amt)
      setCustomAmt('')
    }
  }

  const handleCustomChange = (e) => {
    const val = e.target.value.replace(/[^0-9]/g, '')
    setCustomAmt(val)
    if (val) setSelectedAmt(null)
  }

  return (
    <div className={styles.page}>
      <Header />

      <main className={styles.main}>
        {/* ── Hero Section ── */}
        <section className={styles.hero}>
          <div className={styles.heroBadge}>
            <Heart size={14} className={styles.heartIcon} fill="currentColor" />
            <span>Support Free Privacy</span>
          </div>

          <h1 className={styles.heroTitle}>
            Help Keep ShareMate <span className={styles.highlight}>100% Free</span>
          </h1>

          <p className={styles.heroSub}>
            No ads, no data selling, no paywalls. ShareMate is powered by voluntary community contributions.
            Every rupee directly helps pay for high-speed storage servers and bandwidth!
          </p>
        </section>

        {/* ── Main Payment Card ── */}
        <div className={styles.donationCard}>
          {/* Left: QR Display */}
          <div className={styles.qrCol}>
            <div className={styles.qrFrame}>
              <div className={styles.qrHeader}>
                <span className={styles.qrLiveBadge}>
                  <span className={styles.livePulse}></span>
                  Instant UPI
                </span>
                {activeAmount ? (
                  <span className={styles.qrAmountTag}>₹{activeAmount}</span>
                ) : (
                  <span className={styles.qrAnyTag}>Any Amount</span>
                )}
              </div>

              <div className={styles.qrCodeBox}>
                <QRCode
                  value={upiUrl}
                  size={190}
                  style={{ height: 'auto', maxWidth: '100%', width: '100%' }}
                  viewBox={`0 0 190 190`}
                  fgColor="#4a154b"
                  bgColor="#ffffff"
                />
              </div>

              <p className={styles.qrHint}>
                Scan with <strong>GPay</strong>, <strong>PhonePe</strong>, <strong>Paytm</strong>, or any UPI app
              </p>
            </div>
          </div>

          {/* Right: Interactive UPI Controls */}
          <div className={styles.detailsCol}>
            {/* UPI ID Copy Bar */}
            <div className={styles.upiBar}>
              <div className={styles.upiInfo}>
                <span className={styles.upiLabel}>DIRECT UPI VPA</span>
                <span className={styles.upiVpa}>{UPI_ID}</span>
              </div>
              <button
                type="button"
                className={`${styles.copyBtn} ${copied ? styles.copied : ''}`}
                onClick={copyUpi}
                title="Copy UPI ID"
              >
                {copied ? (
                  <>
                    <Check size={16} strokeWidth={2.5} />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy size={16} strokeWidth={2} />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {/* Quick Amount Selector */}
            <div className={styles.amountSection}>
              <div className={styles.amountHeader}>
                <span className={styles.amountTitle}>Select Contribution</span>
                <span className={styles.amountSub}>Choose or enter custom</span>
              </div>

              <div className={styles.presetsGrid}>
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`${styles.presetBtn} ${selectedAmt === amt && !customAmt ? styles.presetActive : ''}`}
                    onClick={() => handleSelectPreset(amt)}
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>

              {/* Custom Amount Input */}
              <div className={styles.customAmountWrap}>
                <span className={styles.currencySymbol}>₹</span>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="Custom amount (e.g. 100)"
                  className={styles.customInput}
                  value={customAmt}
                  onChange={handleCustomChange}
                  maxLength={6}
                />
                {customAmt && (
                  <button
                    type="button"
                    className={styles.clearAmtBtn}
                    onClick={() => setCustomAmt('')}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Direct App Launch Button */}
            <div className={styles.actionSection}>
              <a href={upiUrl} className={styles.payAppBtn}>
                <Sparkles size={18} />
                <span>Pay via UPI App</span>
                <ExternalLink size={15} className={styles.payIconRight} />
              </a>

              <div className={styles.upiAppsRow}>
                <span className={styles.upiAppsLabel}>Supported:</span>
                <div className={styles.appBadges}>
                  <span className={styles.appBadge}>Google Pay</span>
                  <span className={styles.appBadge}>PhonePe</span>
                  <span className={styles.appBadge}>Paytm</span>
                  <span className={styles.appBadge}>BHIM</span>
                  <span className={styles.appBadge}>Cred</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── Why We Need Support ── */}
        <section className={styles.featuresSection}>
          <h2 className={styles.featuresHeading}>Where your contribution goes</h2>
          <div className={styles.featuresGrid}>
            <div className={styles.featureCard}>
              <div className={styles.featureIconWrap}>
                <Server size={24} />
              </div>
              <h3 className={styles.featureTitle}>Storage & Node Servers</h3>
              <p className={styles.featureDesc}>
                High-capacity distributed storage nodes to handle multi-gigabyte transfers smoothly.
              </p>
            </div>

            <div className={styles.featureCard}>
              <div className={styles.featureIconWrap}>
                <ShieldCheck size={24} />
              </div>
              <h3 className={styles.featureTitle}>Privacy & DRM Protection</h3>
              <p className={styles.featureDesc}>
                Zero tracking, client-side AES-256 encryption, anti-screenshot shielding, and auto-purge pipelines.
              </p>
            </div>

            <div className={styles.featureCard}>
              <div className={styles.featureIconWrap}>
                <Zap size={24} />
              </div>
              <h3 className={styles.featureTitle}>Continuous Development</h3>
              <p className={styles.featureDesc}>
                Building faster P2P connections, Telegram/WhatsApp bot bots, and instant device syncing.
              </p>
            </div>
          </div>
        </section>

        {/* Back Link */}
        <button
          type="button"
          className={styles.backBtn}
          onClick={() => navigate('/upload')}
        >
          <ArrowLeft size={16} />
          <span>Back to Sharing</span>
        </button>
      </main>

      <Footer />
    </div>
  )
}
