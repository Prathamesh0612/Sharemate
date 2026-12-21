import layout from './Transfer.module.css'
import { useState, useEffect, useRef } from 'react'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Receive.module.css'
import { cfReceive, cfValidateOtp, cfResendOtp, cfConsumeDownload, triggerDownload, MAX_TOTAL_UNCOMPRESSED_BYTES, MAX_ZIP_ENTRIES, MAX_COMPRESSION_RATIO } from '../cf-api'
import JSZip from 'jszip'
import DrmViewer from '../components/DrmViewer'

const METHODS = ['Email', 'PIN']  //'Telegram'

export default function Receive() {
  const [method, setMethod] = useState('Email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [pin, setPin] = useState('')
  const [activeLookupPin, setActiveLookupPin] = useState('')
  const [status, setStatus] = useState(null)
  const [isValidated, setIsValidated] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState(null)
  const [turnstileLoaded, setTurnstileLoaded] = useState(false)
  const [turnstileWidgetId, setTurnstileWidgetId] = useState(null)
  const [decryptedText, setDecryptedText] = useState('')
  const [decryptedFilename, setDecryptedFilename] = useState('')
  const [copiedText, setCopiedText] = useState(false)
  const [unlockedFiles, setUnlockedFiles] = useState([])
  const [downloadingFileId, setDownloadingFileId] = useState(null)
  const [isExtracting, setIsExtracting] = useState(false)
  const [activeDrmFile, setActiveDrmFile] = useState(null)
  const [viewModePolicy, setViewModePolicy] = useState('download')
  const [blockScreenshotsPolicy, setBlockScreenshotsPolicy] = useState(false)
  const [watermarkPolicy, setWatermarkPolicy] = useState(false)
  const [remainingViews, setRemainingViews] = useState(null)
  const [downloadedFilesMap, setDownloadedFilesMap] = useState({}) // { [fileId]: true }
  const [isZipDownloaded, setIsZipDownloaded] = useState(false)
  const [isSessionConsumed, setIsSessionConsumed] = useState(false)
  const turnstileRef = useRef(null)

  // Auto-detect environments for turnstile captcha bypass
  const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  const requiresTurnstile = !isLocal && method === 'Email'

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

  // Render Turnstile
  useEffect(() => {
    let localWidgetId = null
    let isMounted = true

    if (requiresTurnstile && turnstileLoaded && window.turnstile && turnstileRef.current) {
      try {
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
  }, [turnstileLoaded, requiresTurnstile])

  const handleClear = () => {
    setEmail('')
    setOtp('')
    setPin('')
    setStatus(null)
    setIsValidated(false)
    setDownloadedFilesMap({})
    setIsZipDownloaded(false)
    setIsSessionConsumed(false)
  }

  // Helper: Extract PIN/file_id from query string and Key from URL hash
  // Email-mode URLs: /receive?id=<file_id>&mode=email#key=<password>
  // PIN-mode URLs:   /receive?pin=<pin>#key=<password>
  const getKeysFromUrl = () => {
    const searchParams = new URLSearchParams(window.location.search)
    const hash = window.location.hash
    const hashParams = hash ? new URLSearchParams(hash.substring(1)) : new URLSearchParams()
    return {
      pinParam: searchParams.get('pin') || hashParams.get('pin') || '',
      fileIdParam: searchParams.get('id') || '',
      keyParam: hashParams.get('key') || ''
    }
  }

  // Auto-detect URL query params from QR scan or direct link
  useEffect(() => {
    const { pinParam, fileIdParam, keyParam } = getKeysFromUrl()
    const searchParams = new URLSearchParams(window.location.search)
    const modeParam = searchParams.get('mode')

    if (pinParam) {
      setPin(pinParam)
      setActiveLookupPin(pinParam)
      setMethod('PIN')
      // If full key is in hash (from QR scan / direct link), auto-unlock
      if (keyParam) {
        setIsDownloading(true)
        setStatus({ type: 'success', msg: 'QR Code verified! Decrypting package client-side...' })
        cfReceive(pinParam, keyParam, (percent, stage) => {
          setStatus({ type: 'success', msg: `${stage} (${percent}%)` })
        })
          .then(res => handleDecryptedResult(res))
          .catch(err => {
            console.error('Auto QR receive failed:', err)
            setStatus({ type: 'error', msg: err.message || 'Failed to decrypt package from QR link.' })
          })
          .finally(() => setIsDownloading(false))
      }
    } else if (fileIdParam || modeParam === 'email') {
      setMethod('Email')
      if (fileIdParam) {
        setActiveLookupPin(fileIdParam)
      }
    }
  }, [])

  const formatSize = (bytes) => {
    if (!bytes || bytes <= 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const handleDecryptedResult = async (result) => {
    setDownloadedFilesMap({})
    setIsZipDownloaded(false)
    setIsSessionConsumed(false)
    if (result.viewOption) setViewModePolicy(result.viewOption)
    if (result.blockScreenshots) setBlockScreenshotsPolicy(true)
    if (result.watermark) setWatermarkPolicy(true)
    if (result.downloadsRemaining !== undefined && result.downloadsRemaining !== null) {
      setRemainingViews(result.downloadsRemaining)
    } else if (result.maxDownloads) {
      setRemainingViews(Math.max(0, result.maxDownloads - (result.downloadCount || 0)))
    }

    if (result.type === 'text') {
      setDecryptedText(result.text)
      setDecryptedFilename(result.filename || 'text_snippet.txt')
      setUnlockedFiles([])
      setStatus({ type: 'success', msg: 'Verification successful! Text snippet unlocked.' })

      // Auto-open in DRM Viewer if viewOption is open
      if (result.viewOption === 'open') {
        setActiveDrmFile({
          name: result.filename || 'text_snippet.txt',
          isText: true,
          textContent: result.text
        })
      }
      return
    }

    setDecryptedText('')
    setIsExtracting(true)
    setStatus({ type: 'success', msg: 'Identity verified! Decrypting package client-side...' })

    try {
      const isZip = result.filename?.toLowerCase().endsWith('.zip') || result.contentType === 'application/zip'
      const rawPayload = result.decryptedBuffer || result.decryptedBlob
      const payloadSize = result.fileSize || result.decryptedBlob?.size || result.decryptedBuffer?.byteLength || 0

      // Only inspect ZIP contents in-browser if <= 250 MB (prevents OOM & ZIP bomb attacks on client)
      if (isZip && rawPayload && payloadSize <= 250 * 1024 * 1024) {
        try {
          const zip = await JSZip.loadAsync(rawPayload)
          const entries = []
          let totalUncompressed = 0
          let zipBombDetected = false
          let zipBombReason = ''

          zip.forEach((relativePath, zipEntry) => {
            if (!zipEntry.dir) {
              const uncompressedSize = zipEntry._data?.uncompressedSize || 0
              const compressedSize = zipEntry._data?.compressedSize || 0

              // Client-side ZIP bomb protection checks
              if (entries.length >= MAX_ZIP_ENTRIES) {
                zipBombDetected = true
                zipBombReason = `Archive contains more than ${MAX_ZIP_ENTRIES} files.`
                return
              }
              if (compressedSize > 1024 && uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO && uncompressedSize > 50 * 1024 * 1024) {
                zipBombDetected = true
                zipBombReason = `Suspicious compression ratio detected in "${zipEntry.name}" (ZIP bomb protection).`
                return
              }
              totalUncompressed += uncompressedSize
              if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
                zipBombDetected = true
                zipBombReason = `Total uncompressed size exceeds the 2 GB safety limit (ZIP bomb protection).`
                return
              }

              entries.push({
                id: zipEntry.name,
                name: zipEntry.name,
                size: uncompressedSize,
                entry: zipEntry,
                isZipEntry: true,
              })
            }
          })

          if (zipBombDetected) {
            // Do NOT extract entries in browser — offer safe raw .zip download only
            setUnlockedFiles([{
              id: 'single_file',
              name: result.filename,
              size: payloadSize,
              blob: result.decryptedBlob,
              buffer: result.decryptedBuffer,
              contentType: result.contentType || 'application/zip',
            }])
            setStatus({ type: 'error', msg: `⚠️ Client-side unzipping blocked: ${zipBombReason} You can still download the raw .zip archive safely.` })
          } else if (entries.length > 1) {
            setUnlockedFiles([
              {
                id: 'full_zip',
                name: result.filename,
                size: payloadSize,
                blob: result.decryptedBlob,
                buffer: result.decryptedBuffer,
                contentType: result.contentType || 'application/zip',
                isFullZip: true,
              },
              ...entries,
            ])
            setStatus({ type: 'success', msg: `Archive decrypted client-side! ${entries.length} files available.` })
          } else if (entries.length === 1) {
            setUnlockedFiles([{
              id: entries[0].name,
              name: entries[0].name,
              size: entries[0].size,
              entry: entries[0].entry,
              isZipEntry: true,
            }])
            setStatus({ type: 'success', msg: 'File decrypted client-side and ready to view/download.' })
          } else {
            setUnlockedFiles([{
              id: 'single_file',
              name: result.filename,
              size: payloadSize,
              blob: result.decryptedBlob,
              buffer: result.decryptedBuffer,
              contentType: result.contentType,
            }])
            setStatus({ type: 'success', msg: 'File decrypted client-side and ready to view/download.' })
          }
        } catch (zipErr) {
          console.warn('Failed to parse as ZIP, treating as single file:', zipErr)
          setUnlockedFiles([{
            id: 'single_file',
            name: result.filename,
            size: payloadSize,
            blob: result.decryptedBlob,
            buffer: result.decryptedBuffer,
            contentType: result.contentType,
          }])
          setStatus({ type: 'success', msg: 'File decrypted client-side and ready to view/download.' })
        }
      } else {
        const singleFileObj = {
          id: 'single_file',
          name: result.filename,
          size: payloadSize,
          blob: result.decryptedBlob,
          buffer: result.decryptedBuffer,
          contentType: result.contentType,
        }
        setUnlockedFiles([singleFileObj])
        setStatus({ type: 'success', msg: 'File decrypted client-side and ready to view/download.' })

        // Auto-open single file in DRM Viewer if viewOption is open (and buffer is available)
        if (result.viewOption === 'open' && (result.decryptedBuffer || result.decryptedBlob)) {
          setActiveDrmFile({
            name: result.filename,
            buffer: result.decryptedBuffer,
            blobUrl: result.blobUrl,
            contentType: result.contentType
          })
        }
      }
    } finally {
      setIsExtracting(false)
    }
  }

  // Helper: check if file type supports inline viewing
  const isViewableFile = (fileName) => {
    const ext = (fileName || '').split('.').pop().toLowerCase()
    const viewableExts = [
      'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp',
      'mp4', 'webm', 'mov', 'ogg', 'mkv',
      'mp3', 'wav', 'm4a', 'aac', 'flac',
      'pdf',
      'txt', 'text', 'js', 'jsx', 'ts', 'tsx', 'py', 'json', 'html', 'htm', 'css', 'scss',
      'md', 'markdown', 'c', 'cpp', 'h', 'java', 'rs', 'go', 'sql', 'sh',
      'yaml', 'yml', 'xml', 'env', 'log', 'ini', 'csv'
    ]
    return viewableExts.includes(ext)
  }

  const handleOpenDrmViewer = async (file) => {
    if (viewModePolicy === 'open' && remainingViews !== null && remainingViews <= 0) {
      setStatus({ type: 'error', msg: 'View limit reached! You cannot view this file anymore.' })
      return
    }

    // View follows same session lock policy as download
    if (file.isFullZip) {
      setStatus({ type: 'error', msg: 'Cannot preview full ZIP archive. Use individual file view instead.' })
      return
    }
    if (isZipDownloaded) {
      setStatus({ type: 'error', msg: 'ZIP was downloaded this session. Re-enter PIN to view individual files.' })
      return
    }
    if (Object.keys(downloadedFilesMap).length > 0 && !downloadedFilesMap[file.id]) {
      // Individual mode active, but this specific file hasn't been touched — allow view
    }

    let buf = file.buffer
    if (!buf && file.blob && file.blob.size <= 250 * 1024 * 1024) {
      buf = await file.blob.arrayBuffer()
    } else if (!buf && file.entry) {
      if ((file.size || 0) > 250 * 1024 * 1024) {
        setStatus({ type: 'error', msg: 'File is too large for inline browser preview. Please download it instead.' })
        return
      }
      buf = await file.entry.async('arraybuffer')
    }
    setActiveDrmFile({
      name: file.name,
      buffer: buf,
      contentType: file.contentType,
      isText: file.isText,
      textContent: file.textContent
    })
  }

  const handleDownloadSingle = async (file) => {
    // If this is the full ZIP archive entry, treat it exactly like handleDownloadAll
    if (file.isFullZip) {
      await handleDownloadAll()
      return
    }

    if (isZipDownloaded) {
      setStatus({ type: 'error', msg: 'Full ZIP archive was already downloaded in this session. Please re-enter your PIN above to download individual files.' })
      return
    }

    if (downloadedFilesMap[file.id]) {
      setStatus({ type: 'error', msg: `"${file.name}" has already been downloaded in this session. Re-enter your PIN above to download it again.` })
      return
    }

    if (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) {
      setStatus({ type: 'error', msg: 'Download limit reached! No remaining downloads for this package.' })
      return
    }

    setDownloadingFileId(file.id)
    try {
      // 1. Mark this specific file as downloaded (1/1 in this session)
      setDownloadedFilesMap(prev => ({ ...prev, [file.id]: true }))

      // 2. Consume 1 quota for this package session if not yet consumed
      if (!isSessionConsumed) {
        setIsSessionConsumed(true)
        setRemainingViews(prev => (prev !== null ? Math.max(0, prev - 1) : null))
        const targetPin = activeLookupPin || pin
        if (targetPin) {
          cfConsumeDownload({ pin: targetPin, count: 1 })
            .then(res => {
              if (res && res.downloadsRemaining !== undefined) {
                setRemainingViews(res.downloadsRemaining)
              }
            })
            .catch(err => console.warn('Could not record download on backend:', err))
        }
      }

      // 3. Trigger local file extraction/download (uses Blob directly for large files!)
      if (file.blob || file.buffer) {
        triggerDownload(file.blob || file.buffer, file.name, file.contentType || 'application/octet-stream')
      } else if (file.entry) {
        const fileBlob = await file.entry.async('blob')
        if (fileBlob.size > MAX_TOTAL_UNCOMPRESSED_BYTES) {
          throw new Error('Extracted file exceeds 2 GB safety limit (ZIP bomb protection).')
        }
        triggerDownload(fileBlob, file.name, 'application/octet-stream')
      }
    } catch (err) {
      console.error('Download error:', err)
      alert(err.message || 'Failed to download file.')
    } finally {
      setDownloadingFileId(null)
    }
  }

  const handleDownloadAll = async () => {
    if (isZipDownloaded) {
      setStatus({ type: 'error', msg: 'ZIP archive has already been downloaded for this session. Re-enter PIN above to download again.' })
      return
    }

    if (Object.keys(downloadedFilesMap).length > 0) {
      setStatus({ type: 'error', msg: 'Individual file download mode is active for this session. ZIP download is disabled. Re-enter PIN to download full ZIP.' })
      return
    }

    if (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) {
      setStatus({ type: 'error', msg: 'Download limit reached! No remaining downloads for this package.' })
      return
    }

    // 1. Mark ZIP as downloaded in this session
    setIsZipDownloaded(true)

    // 2. Consume 1 quota for this package session if not yet consumed
    if (!isSessionConsumed) {
      setIsSessionConsumed(true)
      setRemainingViews(prev => (prev !== null ? Math.max(0, prev - 1) : null))
      const targetPin = activeLookupPin || pin
      if (targetPin) {
        cfConsumeDownload({ pin: targetPin, count: 1 })
          .then(res => {
            if (res && res.downloadsRemaining !== undefined) {
              setRemainingViews(res.downloadsRemaining)
            }
          })
          .catch(err => console.warn('Could not record download on backend:', err))
      }
    }

    // 3. Trigger download of full zip or all individual files
    const fullZip = unlockedFiles.find(f => f.isFullZip)
    if (fullZip) {
      triggerDownload(fullZip.blob || fullZip.buffer, fullZip.name, fullZip.contentType || 'application/zip')
      return
    }
    for (const f of unlockedFiles) {
      if (f.blob || f.buffer) {
        triggerDownload(f.blob || f.buffer, f.name, f.contentType || 'application/octet-stream')
      } else if (f.entry) {
        const fileBlob = await f.entry.async('blob')
        triggerDownload(fileBlob, f.name, 'application/octet-stream')
      }
    }
  }

  const handleValidate = async () => {
    if (!email.trim() || !otp.trim()) {
      setStatus({ type: 'error', msg: 'Please enter both your email address and OTP code.' })
      return
    }

    if (requiresTurnstile && !turnstileToken) {
      setStatus({ type: 'error', msg: 'Please complete the security captcha verification before validating.' })
      return
    }

    setIsDownloading(true)
    setStatus({ type: 'success', msg: 'Validating OTP and securing files...' })
    setDecryptedText('')

    try {
      const { pinParam, fileIdParam, keyParam } = getKeysFromUrl()
      // For email mode: pass file_id as the pin lookup (backend accepts both)
      const lookupPin = pinParam || fileIdParam || pin || ''
      setActiveLookupPin(lookupPin.trim())

      // cfValidateOtp(pin, email, otp, keyFromHash, onProgress, bypassToken, turnstileToken)
      const result = await cfValidateOtp(
        lookupPin.trim(),
        email.trim(),
        otp.trim(),
        keyParam,
        (percent, stage) => {
          setStatus({ type: 'success', msg: `${stage} (${percent}%)` })
        },
        null,
        turnstileToken
      )

      setIsValidated(true)
      await handleDecryptedResult(result)
    } catch (err) {
      console.error(err)
      setStatus({ type: 'error', msg: err.message || 'OTP validation failed. Make sure the link is correct.' })
    } finally {
      setIsDownloading(false)
    }
  }

  const handleResend = async () => {
    if (!email.trim()) {
      setStatus({ type: 'error', msg: 'Please enter your email address first to resend OTP.' })
      return
    }

    if (requiresTurnstile && !turnstileToken) {
      setStatus({ type: 'error', msg: 'Please complete the security captcha verification before resending OTP.' })
      return
    }

    setStatus({ type: 'success', msg: 'Resending OTP...' })

    try {
      const { pinParam, fileIdParam } = getKeysFromUrl()
      const lookupPin = pinParam || fileIdParam || pin || ''

      // cfResendOtp(pin, email, shareUrl, turnstileToken)
      await cfResendOtp(lookupPin.trim(), email.trim(), window.location.href, turnstileToken)
      setStatus({ type: 'success', msg: `A fresh OTP code has been sent to ${email}.` })
    } catch (err) {
      setStatus({ type: 'error', msg: err.message || 'Resend request failed.' })
    }
  }

  const handleDownload = () => {
    handleValidate()
  }

  const handleGetFilesByPin = async () => {
    if (!pin.trim()) {
      setStatus({ type: 'error', msg: 'Please enter your PIN code.' })
      return
    }

    setIsDownloading(true)
    setStatus({ type: 'success', msg: 'Retrieving and decrypting secure package...' })
    setDecryptedText('')

    try {
      const { keyParam } = getKeysFromUrl()
      const keyToUse = keyParam || pin.trim()
      if (!keyToUse) {
        throw new Error('Please enter a valid PIN or use the full link.')
      }
      setActiveLookupPin(pin.trim())

      // cfReceive(pin, keyToUse, onProgress)
      const result = await cfReceive(
        pin.trim(),
        keyToUse,
        (percent, stage) => {
          setStatus({ type: 'success', msg: `${stage} (${percent}%)` })
        }
      )

      await handleDecryptedResult(result)
    } catch (err) {
      console.error(err)
      setStatus({ type: 'error', msg: err.message || 'Invalid PIN or Decryption Key mismatch.' })
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <div className={layout.page}>
      <Header />
      <main className={layout.main}>

        {/* ── Top Hero ── */}
        <div className={layout.heroRow}>
          <div className={layout.heroTitles}>
            <h1 className={layout.heroTitle}>Securely Receive Files</h1>
            <h2 className={layout.heroSub}>
              Enter your OTP or PIN code to verify<br />and download.
            </h2>
          </div>
          <div className={layout.heroLogo}>
            <img src="/sharemate-logo.png" alt="Sharemate" className={layout.logoImg} />
          </div>
        </div>

        {/* ── Main Receive Card (Glassmorphism) ── */}
        <div className={layout.card}>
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
              {requiresTurnstile && (
                <div className={styles.captchaCard}>
                  <h3 className={styles.captchaTitle}>Security Captcha Verification Required</h3>
                  <p className={styles.captchaSub}>
                    Email delivery mode requires human verification to protect recipient mailboxes from spam bots.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px', minHeight: '65px' }}>
                    <div ref={turnstileRef} id="receive-turnstile-widget" />
                  </div>
                </div>
              )}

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
                <label className={styles.fieldLabel}>Enter Security PIN (4-12 Digits)</label>
                <input
                  className={`${styles.textInput} ${styles.pinInput}`}
                  type="text"
                  placeholder="e.g. 849201"
                  value={pin}
                  onChange={e => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                  maxLength={12}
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
          {/* Unlocked Files List */}
          {unlockedFiles.length > 0 && (
            <div style={{ marginTop: '24px', padding: '24px', background: 'rgba(255, 255, 255, 0.45)', borderRadius: '24px', border: '1.5px solid rgba(255, 255, 255, 0.8)', boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: '#eafbe7', border: '1.5px solid #81c784', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2e7d32', fontWeight: 'bold' }}>
                    ✓
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h4 style={{ margin: 0, color: 'var(--color-orchid)', fontWeight: '800', fontSize: '16px' }}>Package Unlocked &amp; Decrypted</h4>
                      {remainingViews !== null && (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          background: remainingViews === 0 ? 'rgba(239, 68, 68, 0.15)' : 'rgba(170, 96, 200, 0.15)',
                          border: remainingViews === 0 ? '1.2px solid rgba(239, 68, 68, 0.45)' : '1.2px solid rgba(170, 96, 200, 0.45)',
                          color: remainingViews === 0 ? '#ef4444' : 'var(--color-orchid)',
                          padding: '3px 12px',
                          borderRadius: 'var(--radius-pill)',
                          fontSize: '11.5px',
                          fontWeight: '800',
                          letterSpacing: '0.2px'
                        }}>
                          <span>{remainingViews === 0 ? '🔒' : (viewModePolicy === 'open' ? '👁️' : '📥')}</span>
                          <span>{remainingViews === 0 ? 'Download Limit Reached (0 Left)' : `${remainingViews} ${viewModePolicy === 'open' ? (remainingViews === 1 ? 'View' : 'Views') : (remainingViews === 1 ? 'Download' : 'Downloads')} Left`}</span>
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '12px', color: 'var(--color-orchid)', opacity: 0.85, fontWeight: '600' }}>
                      {isZipDownloaded
                        ? '✓ Full ZIP package downloaded for this session • Re-enter PIN above to download again'
                        : (Object.keys(downloadedFilesMap).length > 0
                          ? `⚡ Individual Mode: ${Object.keys(downloadedFilesMap).length}/${unlockedFiles.filter(f => !f.isFullZip).length} files downloaded (ZIP locked for this session)`
                          : (unlockedFiles.length > 1
                            ? '⚡ Download 1-by-1 (each file once) OR Download All (.zip)'
                            : '1 file ready for secure download'))}
                    </span>
                  </div>
                </div>

                {unlockedFiles.some(f => f.isFullZip) && viewModePolicy !== 'open' && (
                  <button
                    type="button"
                    disabled={(remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || isZipDownloaded || Object.keys(downloadedFilesMap).length > 0}
                    onClick={handleDownloadAll}
                    style={{
                      background: (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || isZipDownloaded || Object.keys(downloadedFilesMap).length > 0 ? 'rgba(170, 96, 200, 0.35)' : 'var(--color-orchid)',
                      color: 'white',
                      border: 'none',
                      borderRadius: 'var(--radius-pill)',
                      padding: '10px 20px',
                      cursor: (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || isZipDownloaded || Object.keys(downloadedFilesMap).length > 0 ? 'not-allowed' : 'pointer',
                      opacity: (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || isZipDownloaded || Object.keys(downloadedFilesMap).length > 0 ? 0.6 : 1,
                      fontSize: '13.5px',
                      fontWeight: '700',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      boxShadow: '0 4px 12px rgba(170, 96, 200, 0.3)',
                      transition: 'all 0.2s'
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="7 10 12 15 17 10"></polyline>
                      <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    {(remainingViews !== null && remainingViews <= 0 && !isSessionConsumed)
                      ? '🔒 Limit Reached'
                      : (isZipDownloaded
                        ? '✓ ZIP Downloaded'
                        : (Object.keys(downloadedFilesMap).length > 0
                          ? '🔒 ZIP Locked'
                          : 'Download All (.zip)'))}
                  </button>
                )}
              </div>

              {/* Individual File Items */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {unlockedFiles.map((file) => (
                  <div
                    key={file.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 18px',
                      background: file.isFullZip ? 'rgba(170, 96, 200, 0.12)' : 'rgba(255, 255, 255, 0.5)',
                      border: file.isFullZip ? '1.5px solid rgba(170, 96, 200, 0.35)' : '1px solid rgba(255, 255, 255, 0.7)',
                      borderRadius: '16px',
                      gap: '12px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <span style={{ fontSize: '18px', flexShrink: 0 }}>{file.isFullZip ? '📦' : '📄'}</span>
                      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <span style={{ fontSize: '13.5px', fontWeight: '700', color: 'var(--color-orchid)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {file.isFullZip ? `[Full Archive] ${file.name}` : file.name}
                        </span>
                        <span style={{ fontSize: '11px', color: downloadedFilesMap[file.id] ? '#10b981' : 'var(--color-orchid)', opacity: downloadedFilesMap[file.id] ? 1 : 0.75, fontWeight: downloadedFilesMap[file.id] ? '700' : '500' }}>
                          {formatSize(file.size)} • {downloadedFilesMap[file.id] ? '✓ Downloaded (1/1 in this session)' : (isZipDownloaded ? '🔒 Included in downloaded ZIP' : '1 download allowed')}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                      {/* View button: only for non-ZIP viewable files, follows session lock policy */}
                      {!file.isFullZip && isViewableFile(file.name) && (
                        <button
                          type="button"
                          onClick={() => handleOpenDrmViewer(file)}
                          disabled={(remainingViews !== null && remainingViews <= 0) || isZipDownloaded}
                          style={{
                            background: 'rgba(170, 96, 200, 0.15)',
                            color: 'var(--color-orchid)',
                            border: '1.5px solid var(--color-orchid)',
                            borderRadius: 'var(--radius-pill)',
                            padding: '8px 14px',
                            cursor: (remainingViews !== null && remainingViews <= 0) || isZipDownloaded ? 'not-allowed' : 'pointer',
                            opacity: (remainingViews !== null && remainingViews <= 0) || isZipDownloaded ? 0.5 : 1,
                            fontSize: '12px',
                            fontWeight: '700',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            transition: 'all 0.2s'
                          }}
                          title="View with DRM protection"
                        >
                          {(remainingViews !== null && remainingViews <= 0) ? '🔒 Limit Reached' : (isZipDownloaded ? '🔒 Locked' : `👁️ View ${viewModePolicy === 'open' ? '(DRM)' : ''}`)}
                        </button>
                      )}

                      {viewModePolicy !== 'open' && (
                        <button
                          type="button"
                          disabled={downloadingFileId === file.id || (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || Boolean(downloadedFilesMap[file.id]) || isZipDownloaded}
                          onClick={() => handleDownloadSingle(file)}
                          style={{
                            background: file.isFullZip ? 'var(--color-orchid)' : 'white',
                            color: file.isFullZip ? 'white' : 'var(--color-orchid)',
                            border: file.isFullZip ? 'none' : '1.5px solid var(--color-orchid)',
                            borderRadius: 'var(--radius-pill)',
                            padding: '8px 16px',
                            cursor: (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || Boolean(downloadedFilesMap[file.id]) || isZipDownloaded ? 'not-allowed' : 'pointer',
                            opacity: (remainingViews !== null && remainingViews <= 0 && !isSessionConsumed) || Boolean(downloadedFilesMap[file.id]) || isZipDownloaded ? 0.5 : 1,
                            fontSize: '12px',
                            fontWeight: '700',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            transition: 'all 0.2s'
                          }}
                        >
                          {(remainingViews !== null && remainingViews <= 0 && !isSessionConsumed)
                            ? '🔒 Limit Reached'
                            : (downloadedFilesMap[file.id]
                              ? '✓ Downloaded'
                              : (isZipDownloaded
                                ? '🔒 Re-enter PIN'
                                : (downloadingFileId === file.id ? 'Extracting...' : (
                                  <>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                      <polyline points="7 10 12 15 17 10"></polyline>
                                      <line x1="12" y1="15" x2="12" y2="3"></line>
                                    </svg>
                                    Download
                                  </>
                                ))))}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Next Session Guidance Banner */}
              {(isZipDownloaded || Object.keys(downloadedFilesMap).length > 0) && remainingViews !== null && remainingViews > 0 && (
                <div style={{ marginTop: '18px', padding: '14px 20px', background: 'rgba(170, 96, 200, 0.12)', border: '1.5px solid rgba(170, 96, 200, 0.35)', borderRadius: '18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '20px' }}>⚡</span>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: '800', color: 'var(--color-orchid)' }}>
                        {isZipDownloaded ? 'ZIP Package Downloaded!' : `Individual Mode Active (${Object.keys(downloadedFilesMap).length}/${unlockedFiles.filter(f => !f.isFullZip).length} downloaded)`}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-orchid)', opacity: 0.85, marginTop: '2px' }}>
                        You have <strong>{remainingViews}</strong> total downloads left. Re-enter your PIN above anytime to start a fresh download session.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockedFiles([])
                      setDecryptedText('')
                      setStatus({ type: 'success', msg: `Please enter your PIN code (${remainingViews} downloads remaining).` })
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                    style={{
                      background: 'var(--color-orchid)',
                      color: 'white',
                      border: 'none',
                      borderRadius: 'var(--radius-pill)',
                      padding: '8px 18px',
                      fontSize: '12.5px',
                      fontWeight: '800',
                      cursor: 'pointer',
                      boxShadow: '0 4px 12px rgba(170, 96, 200, 0.3)'
                    }}
                  >
                    Re-enter PIN for New Session ➔
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Decrypted Code/Text Reader Container */}
          {decryptedText && (
            <div style={{ marginTop: '24px', background: '#090d16', borderRadius: '24px', border: '1.5px solid rgba(255, 255, 255, 0.15)', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,0.5)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 22px', background: 'rgba(255, 255, 255, 0.05)', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '16px' }}>📄</span>
                  <h4 style={{ margin: 0, color: '#c084fc', fontWeight: 'bold', fontSize: '14.5px', fontFamily: 'monospace' }}>
                    {decryptedFilename} ({decryptedText.split('\n').length} lines)
                  </h4>
                  {remainingViews !== null && (
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: remainingViews === 0 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(168, 85, 247, 0.2)',
                      border: remainingViews === 0 ? '1.2px solid rgba(239, 68, 68, 0.45)' : '1.2px solid rgba(168, 85, 247, 0.45)',
                      color: remainingViews === 0 ? '#ef4444' : '#c084fc',
                      padding: '2px 8px',
                      borderRadius: 'var(--radius-pill)',
                      fontSize: '11px',
                      fontWeight: '700'
                    }}>
                      <span>{remainingViews === 0 ? '🔒' : (viewModePolicy === 'open' ? '👁️' : '📥')}</span>
                      <span>{remainingViews === 0 ? 'Limit Reached (0 Left)' : `${remainingViews} ${viewModePolicy === 'open' ? (remainingViews === 1 ? 'View' : 'Views') : (remainingViews === 1 ? 'Download' : 'Downloads')} Left`}</span>
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {viewModePolicy !== 'open' ? (
                    <button
                      type="button"
                      disabled={remainingViews !== null && remainingViews <= 0}
                      onClick={() => {
                        if (remainingViews !== null && remainingViews <= 0) {
                          setStatus({ type: 'error', msg: 'Download limit reached! No remaining downloads.' })
                          return
                        }
                        setRemainingViews(prev => (prev !== null ? Math.max(0, prev - 1) : 0))
                        const targetPin = activeLookupPin || pin
                        if (targetPin) {
                          cfConsumeDownload({ pin: targetPin, count: 1 })
                            .then(res => {
                              if (res && res.downloadsRemaining !== undefined) {
                                setRemainingViews(res.downloadsRemaining)
                              }
                            })
                            .catch(() => {})
                        }
                        const blob = new Blob([decryptedText], { type: 'text/plain;charset=utf-8' })
                        const u = URL.createObjectURL(blob)
                        const a = document.createElement('a')
                        a.href = u
                        a.download = decryptedFilename || 'text_snippet.txt'
                        document.body.appendChild(a)
                        a.click()
                        document.body.removeChild(a)
                        URL.revokeObjectURL(u)
                      }}
                      style={{
                        background: 'rgba(168, 85, 247, 0.18)',
                        border: '1.5px solid rgba(168, 85, 247, 0.45)',
                        color: '#c084fc',
                        borderRadius: '8px',
                        padding: '6px 14px',
                        cursor: (remainingViews !== null && remainingViews <= 0) ? 'not-allowed' : 'pointer',
                        opacity: (remainingViews !== null && remainingViews <= 0) ? 0.5 : 1,
                        fontSize: '12.5px',
                        fontWeight: 'bold',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        transition: 'all 0.2s'
                      }}
                      title="Download as a .txt file"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                      </svg>
                      {(remainingViews !== null && remainingViews <= 0) ? '🔒 Limit Reached' : 'Download .txt'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleOpenDrmViewer({ name: decryptedFilename, isText: true, textContent: decryptedText })}
                      style={{
                        background: 'rgba(168, 85, 247, 0.18)',
                        border: '1.5px solid rgba(168, 85, 247, 0.45)',
                        color: '#c084fc',
                        borderRadius: '8px',
                        padding: '6px 14px',
                        cursor: 'pointer',
                        fontSize: '12.5px',
                        fontWeight: 'bold',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      🔒 DRM View Shield
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(decryptedText)
                      setCopiedText(true)
                      setTimeout(() => setCopiedText(false), 2000)
                    }}
                    style={{
                      background: '#a855f7',
                      color: 'white',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '6px 14px',
                      cursor: 'pointer',
                      fontSize: '12.5px',
                      fontWeight: 'bold',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    {copiedText ? (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                        <span>✓ Copied</span>
                      </>
                    ) : (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', maxHeight: '420px', overflow: 'auto', background: '#07090e', fontFamil: 'monospace' }}>
                <div style={{ padding: '16px 12px 16px 16px', background: 'rgba(0, 0, 0, 0.4)', color: '#475569', textAlign: 'right', userSelect: 'none', fontSize: '12.5px', fontFamily: 'monospace', borderRight: '1px solid rgba(255, 255, 255, 0.06)' }}>
                  {decryptedText.split('\n').map((_, i) => (
                    <div key={i} style={{ lineHeight: '1.6' }}>{i + 1}</div>
                  ))}
                </div>
                <pre style={{
                  flex: 1,
                  padding: '16px 20px',
                  margin: 0,
                  color: '#e2e8f0',
                  fontSize: '13.5px',
                  fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
                  whiteSpace: 'pre',
                  lineHeight: '1.6',
                  tabSize: 4,
                  overflowX: 'auto'
                }}>
                  {decryptedText}
                </pre>
              </div>
            </div>
          )}

        </div>
      </main>

      {/* ── DRM Viewer Modal Overlay ── */}
      {activeDrmFile && (
        <DrmViewer
          file={activeDrmFile}
          watermarkText={watermarkPolicy ? (email || pin || 'SHAREMATE USER') : ''}
          blockScreenshots={blockScreenshotsPolicy}
          allowCopy={true}
          remainingViews={remainingViews}
          onClose={() => {
            setActiveDrmFile(null)
            if (viewModePolicy === 'open') {
              setRemainingViews(prev => (prev !== null && prev > 0 ? prev - 1 : 0))
              const targetPin = activeLookupPin || pin
              if (targetPin) {
                cfConsumeDownload({ pin: targetPin, count: 1 })
                  .then(res => {
                    if (res && res.downloadsRemaining !== undefined) {
                      setRemainingViews(res.downloadsRemaining)
                    }
                  })
                  .catch(() => {})
              }
            }
          }}
        />
      )}

      <Footer />
    </div>
  )
}
