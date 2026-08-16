import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Send.module.css'

const METHODS = ['Email', 'Telegram', 'QR', 'PIN', 'Connect']
const DOMAINS = ['@gmail.com', '@yahoo.com', '@outlook.com']

export default function Send() {
  const navigate = useNavigate()
  const [method, setMethod] = useState('Email')
  const [recipient, setRecipient] = useState('')
  const [alsoQR, setAlsoQR] = useState(false)
  const [alsoPIN, setAlsoPIN] = useState(false)
  const [mode, setMode] = useState('file') // 'file' | 'text'
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const [dragOver, setDragOver] = useState(false)
  const [pinLength, setPinLength] = useState(6)
  const [showAdvSecurity, setShowAdvSecurity] = useState(false)
  const [uploadResult, setUploadResult] = useState(null)
  const [isUploading, setIsUploading] = useState(false)
  const fileInputRef = useRef(null)

  // Advance Security state
  const [otpLength, setOtpLength] = useState('6')
  const [otpType, setOtpType] = useState('Numeric')
  const [linkPolicy, setLinkPolicy] = useState('Download')
  const [accessLimit, setAccessLimit] = useState('1')
  const [expiryDays, setExpiryDays] = useState(0)
  const [expiryHrs, setExpiryHrs] = useState(1)
  const [expiryMins, setExpiryMins] = useState(0)
  const [expirySec, setExpirySec] = useState(0)

  const handleFiles = (newFiles) => {
    setFiles(prev => [...prev, ...Array.from(newFiles)])
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files) handleFiles(e.dataTransfer.files)
  }

  const handleClear = () => {
    setRecipient('')
    setFiles([])
    setText('')
    setAlsoQR(false)
    setAlsoPIN(false)
    setUploadResult(null)
  }

  const handleDomainClick = (domain) => {
    if (!recipient) {
      setRecipient(`user${domain}`)
    } else if (recipient.includes('@')) {
      const prefix = recipient.split('@')[0]
      setRecipient(`${prefix}${domain}`)
    } else {
      setRecipient(`${recipient}${domain}`)
    }
  }

  const handleUpload = () => {
    if (mode === 'file' && files.length === 0) {
      alert('Please select or drop at least one file before uploading.')
      return
    }
    if (mode === 'text' && !text.trim()) {
      alert('Please enter text to encrypt.')
      return
    }
    if (method === 'Email' && !recipient.trim()) {
      alert('Please enter a recipient email address.')
      return
    }

    setIsUploading(true)
    setTimeout(() => {
      setIsUploading(false)
      const generatedPin = Math.floor(Math.pow(10, pinLength - 1) + Math.random() * (Math.pow(10, pinLength) - Math.pow(10, pinLength - 1))).toString()
      const shareUrl = `https://sharemate.live/d/${Math.random().toString(36).substring(2, 8)}`
      
      setUploadResult({
        method,
        recipient: method === 'Email' ? recipient : null,
        pin: (method === 'PIN' || alsoPIN) ? generatedPin : null,
        qr: (method === 'QR' || alsoQR) ? shareUrl : null,
        shareUrl,
        fileCount: mode === 'file' ? files.length : 1
      })
    }, 800)
  }

  const formatAutoDeleteTime = () => {
    const totalMs = (expiryDays * 86400 + expiryHrs * 3600 + expiryMins * 60 + expirySec) * 1000
    const targetDate = new Date(Date.now() + totalMs)
    return targetDate.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    })
  }

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Top Hero ── */}
        <div className={styles.heroRow}>
          <div className={styles.heroTitles}>
            <h1 className={styles.heroTitle}>Send Large Files Securely</h1>
            <h2 className={styles.heroSub}>
              Upload up to 2GB. OTP secured, no<br />sign-up needed.
            </h2>
          </div>
          <div className={styles.heroLogo}>
            <img src="/sharemate-logo.png" alt="Sharemate" className={styles.logoImg} />
          </div>
        </div>

        {/* ── Main Upload Card (Glassmorphism) ── */}
        <div className={styles.formCard}>
          {/* Card Header */}
          <div className={styles.cardHeader}>
            <div className={styles.headerLeft}>
              <h2 className={styles.cardTitle}>Secure Upload</h2>
              <p className={styles.cardSub}>Choose a delivery method below</p>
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
                onClick={() => setMethod(m)}
              >
                {m}
              </button>
            ))}
          </div>

          {/* ──────── TAB 1: EMAIL ──────── */}
          {method === 'Email' && (
            <>
              {/* Recipient Emails */}
              <div className={styles.section}>
                <label className={styles.fieldLabel}>Recipient Emails</label>
                <div className={styles.inputWrapper}>
                  <input
                    className={styles.textInput}
                    type="email"
                    placeholder="someone@example.com"
                    value={recipient}
                    onChange={e => setRecipient(e.target.value)}
                  />
                  <button
                    className={styles.addBtn}
                    title="Add email"
                    type="button"
                    onClick={() => {
                      if (recipient && !recipient.endsWith(',')) setRecipient(prev => prev + ', ')
                    }}
                  >
                    +
                  </button>
                </div>

                {/* Quick Domain Pills */}
                <div className={styles.domainChips}>
                  {DOMAINS.map(d => (
                    <button
                      key={d}
                      type="button"
                      className={styles.domainChip}
                      onClick={() => handleDomainClick(d)}
                    >
                      {d}
                    </button>
                  ))}
                </div>

                {/* Also Generate */}
                <div className={styles.alsoGenRow}>
                  <span className={styles.alsoGenLabel}>Also generate:</span>
                  <button
                    type="button"
                    className={`${styles.chipBtn} ${alsoQR ? styles.chipActive : ''}`}
                    onClick={() => setAlsoQR(v => !v)}
                  >
                    QR code
                  </button>
                  <button
                    type="button"
                    className={`${styles.chipBtn} ${alsoPIN ? styles.chipActive : ''}`}
                    onClick={() => setAlsoPIN(v => !v)}
                  >
                    PIN code
                  </button>
                </div>
              </div>

              {/* File vs Encrypted Text Mode */}
              <div className={styles.typeSelector}>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'file' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('file')}
                >
                  File(Max 2GB)
                </button>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'text' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('text')}
                >
                  Encrypted Text
                </button>
              </div>

              {/* Drop Zone or Text Area */}
              {mode === 'file' ? (
                <div
                  className={`${styles.dropZone} ${dragOver ? styles.dropOver : ''}`}
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={e => handleFiles(e.target.files)}
                  />
                  <p className={styles.dropMain}>Tap to browse or drag &amp; drop</p>
                  <p className={styles.dropSub}>support multiple files</p>
                  {files.length > 0 && (
                    <div className={styles.fileList} onClick={e => e.stopPropagation()}>
                      {files.map((f, i) => (
                        <span key={i} className={styles.fileItem}>
                          📄 {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <textarea
                  className={styles.textarea}
                  placeholder="Enter sensitive text to encrypt and share securely..."
                  value={text}
                  onChange={e => setText(e.target.value)}
                  rows={5}
                />
              )}

              {/* Captcha Card */}
              <div className={styles.captchaCard}>
                <h3 className={styles.captchaTitle}>Security Captcha Verification Required</h3>
                <p className={styles.captchaSub}>
                  Email delivery mode requires human verification to protect recipient mailboxes from spam bots.
                </p>
              </div>

              {/* Action Row */}
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.advBtn}
                  onClick={() => setShowAdvSecurity(true)}
                >
                  Advance Security
                </button>
                <button
                  type="button"
                  className={styles.uploadBtn}
                  onClick={handleUpload}
                  disabled={isUploading}
                >
                  {isUploading ? 'Uploading...' : 'Upload & Secure'}
                </button>
              </div>
            </>
          )}

          {/* ──────── TAB 2: TELEGRAM ──────── */}
          {method === 'Telegram' && (
            <>
              {/* Telegram Connect Info Card */}
              <div className={styles.telegramBox}>
                <h3 className={styles.telegramTitle}>Telegram connect</h3>
                <p className={styles.telegramSub}>Maintenance Mode</p>
                <div className={styles.telegramCard}>
                  We&apos;re upgrading our bot logic to support larger transfers and instant notifications. This feature will be back online soon!
                </div>
                <p className={styles.telegramFooter}>Engineering in Progress</p>
              </div>

              {/* File vs Encrypted Text Mode */}
              <div className={styles.typeSelector}>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'file' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('file')}
                >
                  File(Max 2GB)
                </button>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'text' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('text')}
                >
                  Encrypted Text
                </button>
              </div>

              {/* Drop Zone or Text Area */}
              {mode === 'file' ? (
                <div
                  className={`${styles.dropZone} ${dragOver ? styles.dropOver : ''}`}
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={e => handleFiles(e.target.files)}
                  />
                  <p className={styles.dropMain}>Tap to browse or drag &amp; drop</p>
                  <p className={styles.dropSub}>support multiple files</p>
                  {files.length > 0 && (
                    <div className={styles.fileList} onClick={e => e.stopPropagation()}>
                      {files.map((f, i) => (
                        <span key={i} className={styles.fileItem}>📄 {f.name}</span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <textarea
                  className={styles.textarea}
                  placeholder="Enter sensitive text to encrypt and share securely..."
                  value={text}
                  onChange={e => setText(e.target.value)}
                  rows={5}
                />
              )}

              {/* Action Row */}
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.advBtn}
                  onClick={() => setShowAdvSecurity(true)}
                >
                  Advance Security
                </button>
                <button
                  type="button"
                  className={`${styles.uploadBtn} ${styles.disabledBtn}`}
                  disabled
                >
                  Under maintenance
                </button>
              </div>
            </>
          )}

          {/* ──────── TAB 3: QR ──────── */}
          {method === 'QR' && (
            <>
              {/* QR Code Delivery Card */}
              <div className={styles.infoCard}>
                <div className={styles.infoCardIcon}>
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="7" height="7"></rect>
                    <rect x="14" y="3" width="7" height="7"></rect>
                    <rect x="14" y="14" width="7" height="7"></rect>
                    <rect x="3" y="14" width="7" height="7"></rect>
                  </svg>
                </div>
                <div className={styles.infoCardContent}>
                  <h3 className={styles.infoCardTitle}>QR Code Delivery</h3>
                  <p className={styles.infoCardText}>
                    A scannable QR code will be generated after upload. Anyone with the link or a photo of the code can access your files securely.
                  </p>
                </div>
              </div>

              {/* File vs Encrypted Text Mode */}
              <div className={styles.typeSelector}>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'file' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('file')}
                >
                  File(Max 2GB)
                </button>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'text' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('text')}
                >
                  Encrypted Text
                </button>
              </div>

              {/* Drop Zone or Text Area */}
              {mode === 'file' ? (
                <div
                  className={`${styles.dropZone} ${dragOver ? styles.dropOver : ''}`}
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={e => handleFiles(e.target.files)}
                  />
                  <p className={styles.dropMain}>Tap to browse or drag &amp; drop</p>
                  <p className={styles.dropSub}>support multiple files</p>
                  {files.length > 0 && (
                    <div className={styles.fileList} onClick={e => e.stopPropagation()}>
                      {files.map((f, i) => (
                        <span key={i} className={styles.fileItem}>📄 {f.name}</span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <textarea
                  className={styles.textarea}
                  placeholder="Enter sensitive text to encrypt and share securely..."
                  value={text}
                  onChange={e => setText(e.target.value)}
                  rows={5}
                />
              )}

              {/* Action Row */}
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.advBtn}
                  onClick={() => setShowAdvSecurity(true)}
                >
                  Advance Security
                </button>
                <button
                  type="button"
                  className={styles.uploadBtn}
                  onClick={handleUpload}
                  disabled={isUploading}
                >
                  {isUploading ? 'Uploading...' : 'Upload & Secure'}
                </button>
              </div>
            </>
          )}

          {/* ──────── TAB 4: PIN ──────── */}
          {method === 'PIN' && (
            <>
              {/* PIN Code Delivery Card */}
              <div className={styles.pinCard}>
                <div className={styles.pinCardHeader}>
                  <div className={styles.pinCardIcon}>#</div>
                  <div className={styles.infoCardContent}>
                    <h3 className={styles.infoCardTitle}>PIN Code Delivery</h3>
                    <p className={styles.infoCardText}>
                      A short numerical PIN will be generated after upload. Share it in person or over a quick chat for easy access.
                    </p>
                  </div>
                </div>

                {/* PIN Length Slider */}
                <div className={styles.sliderContainer}>
                  <div className={styles.sliderHeader}>
                    <span className={styles.sliderTitle}>PIN Length</span>
                    <span className={styles.sliderValue}>{pinLength} Digits</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="10"
                    step="1"
                    value={pinLength}
                    onChange={e => setPinLength(Number(e.target.value))}
                    className={styles.sliderInput}
                  />
                  <div className={styles.sliderTicks}>
                    {[5, 6, 7, 8, 9, 10].map(val => (
                      <span
                        key={val}
                        className={`${styles.sliderTick} ${pinLength === val ? styles.sliderTickActive : ''}`}
                        onClick={() => setPinLength(val)}
                      >
                        {val}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* File vs Encrypted Text Mode */}
              <div className={styles.typeSelector}>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'file' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('file')}
                >
                  File(Max 2GB)
                </button>
                <button
                  type="button"
                  className={`${styles.typeBtn} ${mode === 'text' ? styles.typeBtnActive : ''}`}
                  onClick={() => setMode('text')}
                >
                  Encrypted Text
                </button>
              </div>

              {/* Drop Zone or Text Area */}
              {mode === 'file' ? (
                <div
                  className={`${styles.dropZone} ${dragOver ? styles.dropOver : ''}`}
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={e => handleFiles(e.target.files)}
                  />
                  <p className={styles.dropMain}>Tap to browse or drag &amp; drop</p>
                  <p className={styles.dropSub}>support multiple files</p>
                  {files.length > 0 && (
                    <div className={styles.fileList} onClick={e => e.stopPropagation()}>
                      {files.map((f, i) => (
                        <span key={i} className={styles.fileItem}>📄 {f.name}</span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <textarea
                  className={styles.textarea}
                  placeholder="Enter sensitive text to encrypt and share securely..."
                  value={text}
                  onChange={e => setText(e.target.value)}
                  rows={5}
                />
              )}

              {/* Action Row */}
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.advBtn}
                  onClick={() => setShowAdvSecurity(true)}
                >
                  Advance Security
                </button>
                <button
                  type="button"
                  className={styles.uploadBtn}
                  onClick={handleUpload}
                  disabled={isUploading}
                >
                  {isUploading ? 'Uploading...' : 'Upload & Secure'}
                </button>
              </div>
            </>
          )}

          {/* ──────── TAB 5: CONNECT ──────── */}
          {method === 'Connect' && (
            <div className={styles.connectBox}>
              <div className={styles.connectIcon}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                </svg>
              </div>
              <h3 className={styles.connectTitle}>Live Connect — P2P</h3>
              <p className={styles.connectSub}>
                Real-time browser-to-browser transfers for up to 20 users. Files go directly no server relay, no limits.
              </p>
              <button
                type="button"
                className={styles.connectRoomBtn}
                onClick={() => navigate('/connect/room')}
              >
                Click Room Now
              </button>
            </div>
          )}
        </div>

        {/* ── Advance Security Modal ── */}
        {showAdvSecurity && (
          <div className={styles.modalBackdrop} onClick={() => setShowAdvSecurity(false)}>
            <div className={styles.modalCard} onClick={e => e.stopPropagation()}>
              <div className={styles.modalHeader}>
                <div>
                  <h2 className={styles.modalTitle}>Advance Security</h2>
                  <p className={styles.modalSub}>Policy Configuration</p>
                </div>
                <button
                  type="button"
                  className={styles.modalClose}
                  onClick={() => setShowAdvSecurity(false)}
                >
                  ✕
                </button>
              </div>

              <div className={styles.modalDivider} />

              <div className={styles.modalBody}>
                {/* D-OTP Manager */}
                <div className={styles.modalSection}>
                  <h3 className={styles.modalSectionTitle}>D-OTP Manager</h3>
                  <div className={styles.modalGrid2}>
                    <div>
                      <label className={styles.modalLabel}>OTP Length</label>
                      <input
                        className={styles.modalInput}
                        type="text"
                        value={otpLength}
                        onChange={e => setOtpLength(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={styles.modalLabel}>OTP Type</label>
                      <input
                        className={styles.modalInput}
                        type="text"
                        value={otpType}
                        onChange={e => setOtpType(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* File Access & Policy */}
                <div className={styles.modalSection}>
                  <h3 className={styles.modalSectionTitle}>File Access &amp; Policy</h3>
                  <label className={styles.modalLabel}>Link Policy</label>
                  <div className={styles.modalBtnGroup}>
                    <button
                      type="button"
                      className={`${styles.modalToggleBtn} ${linkPolicy === 'Download' ? styles.modalToggleActive : ''}`}
                      onClick={() => setLinkPolicy('Download')}
                    >
                      Download
                    </button>
                    <button
                      type="button"
                      className={`${styles.modalToggleBtn} ${linkPolicy === 'View in Browser' ? styles.modalToggleActive : ''}`}
                      onClick={() => setLinkPolicy('View in Browser')}
                    >
                      View in Browser
                    </button>
                  </div>
                </div>

                {/* File Expiry and Management */}
                <div className={styles.modalSection}>
                  <h3 className={styles.modalSectionTitle}>File Expiry and Management</h3>
                  <label className={styles.modalLabel}>Access Limit</label>
                  <input
                    className={styles.modalInput}
                    type="text"
                    value={accessLimit}
                    onChange={e => setAccessLimit(e.target.value)}
                  />

                  <div className={styles.timeCounters}>
                    <div className={styles.timeBox}>
                      <input
                        type="number"
                        min="0"
                        value={expiryDays}
                        onChange={e => setExpiryDays(Math.max(0, parseInt(e.target.value) || 0))}
                        className={styles.timeValInput}
                      />
                      <span className={styles.timeLabel}>Days</span>
                    </div>
                    <div className={styles.timeBox}>
                      <input
                        type="number"
                        min="0"
                        max="23"
                        value={expiryHrs}
                        onChange={e => setExpiryHrs(Math.max(0, parseInt(e.target.value) || 0))}
                        className={styles.timeValInput}
                      />
                      <span className={styles.timeLabel}>Hrs</span>
                    </div>
                    <div className={styles.timeBox}>
                      <input
                        type="number"
                        min="0"
                        max="59"
                        value={expiryMins}
                        onChange={e => setExpiryMins(Math.max(0, parseInt(e.target.value) || 0))}
                        className={styles.timeValInput}
                      />
                      <span className={styles.timeLabel}>Mins</span>
                    </div>
                    <div className={styles.timeBox}>
                      <input
                        type="number"
                        min="0"
                        max="59"
                        value={expirySec}
                        onChange={e => setExpirySec(Math.max(0, parseInt(e.target.value) || 0))}
                        className={styles.timeValInput}
                      />
                      <span className={styles.timeLabel}>Sec</span>
                    </div>
                  </div>

                  <div className={styles.autoDeleteBanner}>
                    <span>Auto-Delete At</span>
                    <strong>{formatAutoDeleteTime()}</strong>
                  </div>
                </div>

                <button
                  type="button"
                  className={styles.applyBtn}
                  onClick={() => setShowAdvSecurity(false)}
                >
                  Apply Configuration
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Upload Result Modal ── */}
        {uploadResult && (
          <div className={styles.modalBackdrop} onClick={() => setUploadResult(null)}>
            <div className={styles.modalCard} onClick={e => e.stopPropagation()}>
              <div className={styles.modalHeader}>
                <div>
                  <h2 className={styles.modalTitle}>Upload Successful! 🎉</h2>
                  <p className={styles.modalSub}>Files are encrypted and ready to share</p>
                </div>
                <button
                  type="button"
                  className={styles.modalClose}
                  onClick={() => setUploadResult(null)}
                >
                  ✕
                </button>
              </div>
              <div className={styles.modalDivider} />
              <div className={styles.modalBody}>
                {uploadResult.recipient && (
                  <div className={styles.resultItem}>
                    <span>Recipient:</span>
                    <strong>{uploadResult.recipient}</strong>
                  </div>
                )}
                {uploadResult.pin && (
                  <div className={styles.resultItem}>
                    <span>Security PIN:</span>
                    <strong className={styles.highlightBadge}>{uploadResult.pin}</strong>
                  </div>
                )}
                {uploadResult.qr && (
                  <div className={styles.qrResultBox}>
                    <p className={styles.qrResultLabel}>Shareable Access Link:</p>
                    <input
                      readOnly
                      value={uploadResult.shareUrl}
                      className={styles.modalInput}
                      onClick={e => e.target.select()}
                    />
                  </div>
                )}
                <button
                  type="button"
                  className={styles.applyBtn}
                  onClick={() => {
                    navigator.clipboard?.writeText(uploadResult.pin || uploadResult.shareUrl || 'Transfer Complete')
                    alert('Details copied to clipboard!')
                    setUploadResult(null)
                  }}
                >
                  Copy &amp; Done
                </button>
              </div>
            </div>
          </div>
        )}

      </main>
      <Footer />
    </div>
  )
}
