import layout from './Transfer.module.css'
import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import QRCode from 'react-qr-code'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Send.module.css'
import { cfUpload, cfUploadText, cfDeleteUpload } from '../cf-api'

const METHODS = ['Email', 'QR', 'PIN', 'Connect'] //'Telegram'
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
  const [uploadStage, setUploadStage] = useState('')
  const [uploadProgress, setUploadProgress] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const fileInputRef = useRef(null)

  // Turnstile security verification
  const [turnstileToken, setTurnstileToken] = useState(null)
  const [turnstileLoaded, setTurnstileLoaded] = useState(false)
  const [turnstileWidgetId, setTurnstileWidgetId] = useState(null)
  const turnstileRef = useRef(null)

  const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  const totalSelectedBytes = mode === 'file' ? files.reduce((sum, f) => sum + (f.size || 0), 0) : 0
  const isLargeFileUpload = mode === 'file' && totalSelectedBytes > 245 * 1024 * 1024 // ~245MB threshold (accounts for encryption overhead reaching 250MB)
  const requiresTurnstile = !isLocal && (method === 'Email' || isLargeFileUpload)

  // Turnstile widget loader
  useEffect(() => {
    if (!requiresTurnstile) {
      setTurnstileToken(null)
      if (turnstileWidgetId && window.turnstile) {
        try { window.turnstile.remove(turnstileWidgetId) } catch (e) { }
        setTurnstileWidgetId(null)
      }
      return
    }

    if (!window.turnstile) {
      if (!document.getElementById('cloudflare-turnstile-script')) {
        const script = document.createElement('script')
        script.id = 'cloudflare-turnstile-script'
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        script.async = true
        script.defer = true
        script.onload = () => setTurnstileLoaded(true)
        document.body.appendChild(script)
      } else {
        setTurnstileLoaded(true)
      }
    } else {
      setTurnstileLoaded(true)
    }
  }, [requiresTurnstile])

  // Render Turnstile widget inside dedicated box
  useEffect(() => {
    let localWidgetId = null
    let isMounted = true

    if (requiresTurnstile && turnstileLoaded && window.turnstile && turnstileRef.current) {
      try {
        turnstileRef.current.innerHTML = ''
        setTurnstileToken(null)
        localWidgetId = window.turnstile.render(turnstileRef.current, {
          sitekey: '0x4AAAAAADW1ZGdGr1xg-L7l',
          theme: 'light',
          callback: (token) => {
            if (isMounted) setTurnstileToken(token)
          },
          'expired-callback': () => {
            if (isMounted) setTurnstileToken(null)
          },
          'error-callback': () => {
            if (isMounted) setTurnstileToken(null)
          }
        })
        setTurnstileWidgetId(localWidgetId)
      } catch (e) {
        console.warn('Turnstile render notice:', e)
      }
    }

    return () => {
      isMounted = false
      if (localWidgetId && window.turnstile) {
        try { window.turnstile.remove(localWidgetId) } catch (e) { }
        setTurnstileWidgetId(null)
      }
    }
  }, [turnstileLoaded, requiresTurnstile, method])

  // Advance Security state
  const [otpLength, setOtpLength] = useState('6')
  const [otpType, setOtpType] = useState('Numeric')
  const [linkPolicy, setLinkPolicy] = useState('Download')
  const [accessLimit, setAccessLimit] = useState('3')
  const [expiryDays, setExpiryDays] = useState(0)
  const [expiryHrs, setExpiryHrs] = useState(0)
  const [expiryMins, setExpiryMins] = useState(10)
  const [expirySec, setExpirySec] = useState(0)
  const [blockScreenshots, setBlockScreenshots] = useState(false)
  const [watermark, setWatermark] = useState(false)
  const [oneDownloadPerDevice, setOneDownloadPerDevice] = useState(false)
  const [copiedPin, setCopiedPin] = useState(false)

  const handleFiles = (newFiles) => {
    const incoming = Array.from(newFiles)
    setFiles(prev => {
      const combined = [...prev, ...incoming]
      if (combined.length > 500) {
        setErrorMsg('Maximum 500 files can be bundled at once.')
        return prev
      }
      const totalBytes = combined.reduce((s, f) => s + (f.size || 0), 0)
      if (totalBytes > 2 * 1024 * 1024 * 1024) {
        setErrorMsg('Total selected file size exceeds the 2 GB maximum limit.')
        return prev
      }
      setErrorMsg('')
      return combined
    })
  }

  const removeFile = (index) => {
    setFiles(prev => prev.filter((_, idx) => idx !== index))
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
    setErrorMsg('')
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

  const handleUpload = async () => {
    if (mode === 'file' && files.length === 0) {
      alert('Please select or drop at least one file before uploading.')
      return
    }
    if (mode === 'text' && !text.trim()) {
      alert('Please enter text to encrypt.')
      return
    }
    let parsedEmails = []
    if (method === 'Email') {
      if (!recipient.trim()) {
        alert('Please enter a recipient email address.')
        return
      }
      // Robust email regex: local@domain.tld (min 2-char TLD, allows + and . in local)
      const emailRegex = /^[a-zA-Z0-9](?:[a-zA-Z0-9._%+\-]*[a-zA-Z0-9])?@[a-zA-Z0-9](?:[a-zA-Z0-9\-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9\-]*[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/
      parsedEmails = recipient
        .split(/[,;\s]+/)
        .map(e => e.trim())
        .filter(Boolean)

      if (parsedEmails.length === 0) {
        alert('Please enter a valid recipient email address.')
        return
      }

      for (const singleEmail of parsedEmails) {
        if (!emailRegex.test(singleEmail)) {
          alert(`Invalid email address format: "${singleEmail}". Please enter a valid email (e.g. user@example.com).`)
          return
        }
      }
    }

    if (requiresTurnstile && !turnstileToken) {
      alert('Please complete the security captcha verification before uploading.')
      return
    }

    setIsUploading(true)
    setErrorMsg('')
    setUploadProgress(0)
    setUploadStage('Initializing...')

    const expirySeconds = (expiryDays * 86400) + (expiryHrs * 3600) + (expiryMins * 60) + expirySec;
    let modes = [method.toLowerCase()];
    if (method === 'Email') {
      modes = ['email'];
      if (alsoQR) modes.push('qr');
      if (alsoPIN) modes.push('pin');
    }
    const deliveryMode = modes.join(',');

    try {
      let res;
      if (mode === 'text') {
        res = await cfUploadText({
          text,
          deliveryMode,
          recipientEmails: parsedEmails,
          expirySeconds,
          maxDownloads: Number(accessLimit),
          viewOption: linkPolicy === 'Download' ? 'download' : 'open',
          blockScreenshots,
          watermark,
          otpLength: Number(otpLength),
          otpType: otpType.toLowerCase(),
          pinLength: Number(pinLength) || 6,
          oneDownloadPerDevice: method === 'QR' ? oneDownloadPerDevice : false,
          turnstileToken,
          onProgress: (percent, stage) => {
            setUploadProgress(percent);
            setUploadStage(stage);
          }
        });
      } else {
        res = await cfUpload({
          files,
          deliveryMode,
          recipientEmails: parsedEmails,
          expirySeconds,
          maxDownloads: Number(accessLimit),
          viewOption: linkPolicy === 'Download' ? 'download' : 'open',
          blockScreenshots,
          watermark,
          otpLength: Number(otpLength),
          otpType: otpType.toLowerCase(),
          pinLength: Number(pinLength) || 6,
          oneDownloadPerDevice: method === 'QR' ? oneDownloadPerDevice : false,
          turnstileToken,
          onProgress: (percent, stage) => {
            setUploadProgress(percent);
            setUploadStage(stage);
          }
        });
        res = res[0]; // cfUpload returns array
      }

      const isEmail = method === 'Email';
      const showQR = method === 'QR' || (isEmail && alsoQR);
      const showPIN = method === 'PIN' || (isEmail && alsoPIN);
      const showLink = Boolean(res.shareUrl);

      setUploadResult({
        method,
        recipient: isEmail ? recipient : null,
        pin: res.pin,
        shareUrl: res.shareUrl,
        deleteToken: res.deleteToken,
        showQR,
        showPIN,
        showLink,
        fileCount: mode === 'file' ? files.length : 1
      });
    } catch (err) {
      console.error('Upload error:', err);
      setErrorMsg(err.message || 'Secure upload failed. Please try again.');
    } finally {
      setIsUploading(false);
    }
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
    <div className={layout.page}>
      <Header />
      <main className={layout.main}>

        {/* ── Top Hero ── */}
        <div className={layout.heroRow}>
          <div className={layout.heroTitles}>
            <h1 className={layout.heroTitle}>Send Large Files Securely</h1>
            <h2 className={layout.heroSub}>
              Upload up to 2GB. OTP secured, no<br />sign-up needed.
            </h2>
          </div>
          <div className={layout.heroLogo}>
            <img src="/sharemate-logo.png" alt="Sharemate" className={layout.logoImg} />
          </div>
        </div>

        {/* ── Main Upload Card (Glassmorphism) ── */}
        <div className={layout.card}>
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
                        <span key={i} className={styles.fileItem} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span>📄 {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)</span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); removeFile(i); }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--color-orchid)',
                              cursor: 'pointer',
                              padding: '0',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '9px',
                              fontWeight: 'bold',
                              borderRadius: '50%',
                              width: '15px',
                              height: '15px',
                              backgroundColor: 'rgba(170, 96, 200, 0.1)',
                              transition: 'all 0.2s'
                            }}
                            title="Remove file"
                          >
                            ✕
                          </button>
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
              {requiresTurnstile && (
                <div className={styles.captchaCard}>
                  <h3 className={styles.captchaTitle}>Security Captcha Verification Required</h3>
                  <p className={styles.captchaSub}>
                    {isLargeFileUpload
                      ? 'Large file uploads (> 250 MB) and Email delivery require human verification to protect server bandwidth.'
                      : 'Email delivery mode requires human verification to protect recipient mailboxes from spam bots.'}
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px', minHeight: '65px' }}>
                    <div ref={turnstileRef} id="send-turnstile-widget" />
                  </div>
                </div>
              )}

              {/* Progress & Error Feedback */}
              {isUploading && (
                <div style={{ margin: '15px 0', textAlign: 'center' }}>
                  <p style={{ color: '#aa60c8', fontSize: '12px', fontWeight: 'bold' }}>{uploadStage} ({uploadProgress}%)</p>
                  <div style={{ width: '100%', height: '4px', backgroundColor: 'rgba(0,0,0,0.1)', borderRadius: '2px', marginTop: '6px', overflow: 'hidden' }}>
                    <div style={{ width: `${uploadProgress}%`, height: '100%', backgroundColor: '#aa60c8', transition: 'width 0.2s' }} />
                  </div>
                </div>
              )}
              {errorMsg && (
                <div style={{ color: '#ef4444', backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '10px 15px', borderRadius: '15px', fontSize: '12px', margin: '15px 0', textAlign: 'center' }}>
                  {errorMsg}
                </div>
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
                        <span key={i} className={styles.fileItem} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span>📄 {f.name}</span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); removeFile(i); }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--color-orchid)',
                              cursor: 'pointer',
                              padding: '0',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '9px',
                              fontWeight: 'bold',
                              borderRadius: '50%',
                              width: '15px',
                              height: '15px',
                              backgroundColor: 'rgba(170, 96, 200, 0.1)',
                              transition: 'all 0.2s'
                            }}
                            title="Remove file"
                          >
                            ✕
                          </button>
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
                        <span key={i} className={styles.fileItem} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span>📄 {f.name}</span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); removeFile(i); }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--color-orchid)',
                              cursor: 'pointer',
                              padding: '0',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '9px',
                              fontWeight: 'bold',
                              borderRadius: '50%',
                              width: '15px',
                              height: '15px',
                              backgroundColor: 'rgba(170, 96, 200, 0.1)',
                              transition: 'all 0.2s'
                            }}
                            title="Remove file"
                          >
                            ✕
                          </button>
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

              {/* Captcha Card for Large Files (> 250 MB) */}
              {requiresTurnstile && (
                <div className={styles.captchaCard}>
                  <h3 className={styles.captchaTitle}>Security Captcha Verification Required</h3>
                  <p className={styles.captchaSub}>
                    Files larger than 250 MB require human verification to protect storage nodes from automated abuse.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px', minHeight: '65px' }}>
                    <div ref={turnstileRef} id="send-turnstile-widget-qr" />
                  </div>
                </div>
              )}

              {/* Progress & Error Feedback */}
              {isUploading && (
                <div style={{ margin: '15px 0', textAlign: 'center' }}>
                  <p style={{ color: '#aa60c8', fontSize: '12px', fontWeight: 'bold' }}>{uploadStage} ({uploadProgress}%)</p>
                  <div style={{ width: '100%', height: '4px', backgroundColor: 'rgba(0,0,0,0.1)', borderRadius: '2px', marginTop: '6px', overflow: 'hidden' }}>
                    <div style={{ width: `${uploadProgress}%`, height: '100%', backgroundColor: '#aa60c8', transition: 'width 0.2s' }} />
                  </div>
                </div>
              )}
              {errorMsg && (
                <div style={{ color: '#ef4444', backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '10px 15px', borderRadius: '15px', fontSize: '12px', margin: '15px 0', textAlign: 'center' }}>
                  {errorMsg}
                </div>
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
                        <span key={i} className={styles.fileItem} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span>📄 {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)</span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); removeFile(i); }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--color-orchid)',
                              cursor: 'pointer',
                              padding: '0',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '9px',
                              fontWeight: 'bold',
                              borderRadius: '50%',
                              width: '15px',
                              height: '15px',
                              backgroundColor: 'rgba(170, 96, 200, 0.1)',
                              transition: 'all 0.2s'
                            }}
                            title="Remove file"
                          >
                            ✕
                          </button>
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

              {/* Captcha Card for Large Files (> 250 MB) */}
              {requiresTurnstile && (
                <div className={styles.captchaCard}>
                  <h3 className={styles.captchaTitle}>Security Captcha Verification Required</h3>
                  <p className={styles.captchaSub}>
                    Files larger than 250 MB require human verification to protect storage nodes from automated abuse.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px', minHeight: '65px' }}>
                    <div ref={turnstileRef} id="send-turnstile-widget-pin" />
                  </div>
                </div>
              )}

              {/* Progress & Error Feedback */}
              {isUploading && (
                <div style={{ margin: '15px 0', textAlign: 'center' }}>
                  <p style={{ color: '#aa60c8', fontSize: '12px', fontWeight: 'bold' }}>{uploadStage} ({uploadProgress}%)</p>
                  <div style={{ width: '100%', height: '4px', backgroundColor: 'rgba(0,0,0,0.1)', borderRadius: '2px', marginTop: '6px', overflow: 'hidden' }}>
                    <div style={{ width: `${uploadProgress}%`, height: '100%', backgroundColor: '#aa60c8', transition: 'width 0.2s' }} />
                  </div>
                </div>
              )}
              {errorMsg && (
                <div style={{ color: '#ef4444', backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '10px 15px', borderRadius: '15px', fontSize: '12px', margin: '15px 0', textAlign: 'center' }}>
                  {errorMsg}
                </div>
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
                onClick={() => navigate('/connect')}
              >
                Create or Join Room Now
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
                      <select
                        className={styles.modalInput}
                        value={otpType}
                        onChange={e => setOtpType(e.target.value)}
                      >
                        <option value="Numeric">Numeric</option>
                        <option value="Alphanumeric">Alphanumeric</option>
                      </select>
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

                {/* DRM Protection Options — Active when View in Browser is selected */}
                {linkPolicy === 'View in Browser' && (
                  <div className={styles.modalSection} style={{ animation: 'fadeIn 0.3s ease' }}>
                    <h3 className={styles.modalSectionTitle} style={{ color: '#aa60c8', fontSize: '13px', fontWeight: '800' }}>DRM Configurations</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '10px' }}>
                      <div
                        onClick={() => setBlockScreenshots(!blockScreenshots)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '12px 16px',
                          background: blockScreenshots ? 'rgba(170, 96, 200, 0.15)' : 'rgba(255, 255, 255, 0.15)',
                          border: blockScreenshots ? '1.5px solid #aa60c8' : '1.5px solid rgba(255, 255, 255, 0.3)',
                          borderRadius: '20px',
                          cursor: 'pointer',
                          transition: 'all 0.2s ease',
                          color: '#aa60c8'
                        }}
                      >
                        <div style={{
                          width: '14px',
                          height: '14px',
                          border: '1.5px solid #aa60c8',
                          borderRadius: '4px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: blockScreenshots ? '#aa60c8' : 'transparent',
                          color: '#ffffff',
                          fontSize: '10px',
                          fontWeight: 'bold',
                          flexShrink: 0
                        }}>
                          {blockScreenshots && '✓'}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <span style={{ fontSize: '12px', fontWeight: '700', lineHeight: 1.2 }}>Block Copy</span>
                          <span style={{ fontSize: '9px', opacity: 0.7 }}>DRM Shield</span>
                        </div>
                      </div>

                      <div
                        onClick={() => setWatermark(!watermark)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '12px 16px',
                          background: watermark ? 'rgba(170, 96, 200, 0.15)' : 'rgba(255, 255, 255, 0.15)',
                          border: watermark ? '1.5px solid #aa60c8' : '1.5px solid rgba(255, 255, 255, 0.3)',
                          borderRadius: '20px',
                          cursor: 'pointer',
                          transition: 'all 0.2s ease',
                          color: '#aa60c8'
                        }}
                      >
                        <div style={{
                          width: '14px',
                          height: '14px',
                          border: '1.5px solid #aa60c8',
                          borderRadius: '4px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: watermark ? '#aa60c8' : 'transparent',
                          color: '#ffffff',
                          fontSize: '10px',
                          fontWeight: 'bold',
                          flexShrink: 0
                        }}>
                          {watermark && '✓'}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <span style={{ fontSize: '12px', fontWeight: '700', lineHeight: 1.2 }}>Watermark</span>
                          <span style={{ fontSize: '9px', opacity: 0.7 }}>Dynamic Overlay</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* QR Multi-User Policy — Active only in QR mode */}
                {method === 'QR' && (
                  <div className={styles.modalSection}>
                    <h3 className={styles.modalSectionTitle}>QR Multi-User Policy</h3>
                    <div
                      onClick={() => setOneDownloadPerDevice(prev => !prev)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '14px 18px',
                        background: oneDownloadPerDevice ? 'rgba(170, 96, 200, 0.16)' : 'rgba(255, 255, 255, 0.25)',
                        border: oneDownloadPerDevice ? '1.5px solid #aa60c8' : '1.5px solid rgba(255, 255, 255, 0.4)',
                        borderRadius: '20px',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        userSelect: 'none',
                      }}
                    >
                      <div
                        style={{
                          width: '18px',
                          height: '18px',
                          border: '1.5px solid #aa60c8',
                          borderRadius: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: oneDownloadPerDevice ? '#aa60c8' : 'transparent',
                          color: '#ffffff',
                          fontSize: '12px',
                          fontWeight: 'bold',
                          flexShrink: 0
                        }}
                      >
                        {oneDownloadPerDevice && '✓'}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '13px', fontWeight: '700', color: '#aa60c8' }}>
                          1 Download Per Device Permission
                        </span>
                        <span style={{ fontSize: '11px', color: '#7a3b94', opacity: 0.85, marginTop: '2px' }}>
                          Multiple people can scan together, but each phone or device is allowed only 1 download.
                        </span>
                      </div>
                    </div>
                  </div>
                )}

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
                {uploadResult.showQR && uploadResult.shareUrl && (
                  <div className={styles.qrCodeCard}>
                    <div className={styles.qrCodeFrame}>
                      <QRCode
                        id="sharemate-qr-svg"
                        value={uploadResult.shareUrl}
                        size={170}
                        fgColor="#aa60c8"
                        bgColor="#ffffff"
                        viewBox="0 0 256 256"
                        style={{ height: 'auto', maxWidth: '100%', width: '100%' }}
                      />
                    </div>
                    <button
                      type="button"
                      className={styles.copyInlineBtn}
                      style={{ marginTop: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '16px' }}
                      onClick={() => {
                        const svg = document.getElementById('sharemate-qr-svg')
                        if (!svg) return
                        const svgData = new XMLSerializer().serializeToString(svg)
                        const canvas = document.createElement('canvas')
                        const ctx = canvas.getContext('2d')
                        const img = new Image()
                        img.onload = () => {
                          canvas.width = img.width + 40
                          canvas.height = img.height + 40
                          ctx.fillStyle = '#ffffff'
                          ctx.fillRect(0, 0, canvas.width, canvas.height)
                          ctx.drawImage(img, 20, 20)
                          const pngFile = canvas.toDataURL('image/png')
                          const downloadLink = document.createElement('a')
                          downloadLink.download = `sharemate-qr-${uploadResult.pin || 'code'}.png`
                          downloadLink.href = pngFile
                          downloadLink.click()
                        }
                        img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)))
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                      </svg>
                      Download QR Code
                    </button>
                    <p className={styles.qrCodeHint}>Scan with any phone camera to receive instantly</p>
                  </div>
                )}
                {uploadResult.recipient && (
                  <div className={styles.resultItem}>
                    <span>Recipient Email:</span>
                    <strong>{uploadResult.recipient}</strong>
                  </div>
                )}
                {uploadResult.showPIN && uploadResult.pin && (
                  <div className={styles.resultItem} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>Security PIN:</span>
                      <strong className={styles.highlightBadge} style={{ fontSize: '18px', letterSpacing: '2px' }}>{uploadResult.pin}</strong>
                    </div>
                    <button
                      type="button"
                      className={styles.copyInlineBtn}
                      onClick={() => {
                        navigator.clipboard?.writeText(uploadResult.pin)
                        setCopiedPin(true)
                        setTimeout(() => setCopiedPin(false), 2000)
                      }}
                    >
                      {copiedPin ? '✓ Copied' : 'Copy PIN'}
                    </button>
                  </div>
                )}
                {uploadResult.showLink && uploadResult.shareUrl && (
                  <div className={styles.qrResultBox}>
                    <p className={styles.qrResultLabel}>Shareable Access Link:</p>
                    <div className={styles.linkCopyWrapper}>
                      <input
                        readOnly
                        value={uploadResult.shareUrl}
                        className={styles.linkInput}
                        onClick={e => e.target.select()}
                      />
                      <button
                        type="button"
                        className={styles.copyInlineBtn}
                        onClick={() => {
                          navigator.clipboard?.writeText(uploadResult.shareUrl)
                          setCopiedLink(true)
                          setTimeout(() => setCopiedLink(false), 2000)
                        }}
                      >
                        {copiedLink ? '✓ Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                )}
                {uploadResult.method === 'Email' && !uploadResult.showQR && !uploadResult.showPIN && (
                  <div className={styles.resultItem} style={{ justifyContent: 'center', textAlign: 'center', padding: '16px' }}>
                    <span style={{ fontWeight: '600', fontSize: '13px' }}>📧 Encrypted access link and OTP have been delivered to recipient.</span>
                  </div>
                )}
                <div className={styles.modalActionButtons}>
                  {uploadResult.deleteToken && (
                    <button
                      type="button"
                      className={styles.deleteResultBtn}
                      disabled={isDeleting}
                      onClick={async () => {
                        if (!deleteConfirm) {
                          setDeleteConfirm(true)
                          return
                        }
                        setIsDeleting(true)
                        try {
                          await cfDeleteUpload(uploadResult.deleteToken)
                          alert('Upload deleted successfully!')
                          setUploadResult(null)
                          setDeleteConfirm(false)
                          handleClear()
                        } catch (err) {
                          alert(err.message || 'Failed to delete upload')
                        } finally {
                          setIsDeleting(false)
                        }
                      }}
                    >
                      {isDeleting ? 'Deleting...' : deleteConfirm ? 'Confirm Delete?' : 'Delete Upload'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.applyBtn}
                    onClick={() => {
                      setUploadResult(null)
                      setDeleteConfirm(false)
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      </main>
      <Footer />
    </div>
  )
}
