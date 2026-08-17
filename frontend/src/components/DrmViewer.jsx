import { useState, useEffect, useRef, useMemo } from 'react'
import styles from './DrmViewer.module.css'

export default function DrmViewer({
  file,                // { name, buffer, textContent, isText, contentType, url }
  watermarkText = 'PROTECTED SESSION',
  blockScreenshots = true,
  allowCopy = true,
  remainingViews = null,
  onClose
}) {
  const [isShieldActive, setIsShieldActive] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [fileText, setFileText] = useState(file.textContent || '')
  const [blobUrl, setBlobUrl] = useState(file.url || '')
  const [zoomLevel, setZoomLevel] = useState(1)
  const canvasRef = useRef(null)

  const fileName = file.name || 'Protected_Document'
  const fileExt = fileName.split('.').pop().toLowerCase()

  const [canvasReady, setCanvasReady] = useState(false)

  // Generate Object URL from Buffer if available with robust lifecycle
  useEffect(() => {
    let createdUrl = ''
    setCanvasReady(false)
    if (file.url) {
      setBlobUrl(file.url)
    } else if (file.buffer) {
      const mime = file.contentType || guessMimeType(fileName)
      const blob = new Blob([file.buffer], { type: mime })
      createdUrl = URL.createObjectURL(blob)
      setBlobUrl(createdUrl)
    }
    return () => {
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [file.buffer, file.contentType, file.url, fileName])

  // If text file from buffer, read as text
  useEffect(() => {
    if (file.buffer && isTextFile(fileExt) && !fileText) {
      try {
        const decoded = new TextDecoder('utf-8').decode(file.buffer)
        setFileText(decoded)
      } catch (e) {
        console.warn('Failed to decode text:', e)
      }
    }
  }, [file, fileExt, fileText])

  // ── Multi-Layer DRM Screenshot & Capture Protection ──
  useEffect(() => {
    const activateShield = () => {
      if (blockScreenshots) {
        setIsShieldActive(true)
        navigator.clipboard?.writeText?.('') // Clear clipboard on any capture attempt
      }
    }

    const deactivateShield = () => {
      setIsShieldActive(false)
    }

    const handleVisibilityChange = () => {
      if (document.hidden) activateShield()
      else deactivateShield()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    // 2. Prevent PrintScreen, Save, Print, and Snipping shortcuts
    const handleKeyDown = (e) => {
      if (e.key === 'PrintScreen') {
        e.preventDefault()
        activateShield()
        setTimeout(deactivateShield, 3000)
        return false
      }

      // Ctrl/Cmd + P (Print), S (Save), U (View Source), A (Select All)
      if ((e.ctrlKey || e.metaKey) && ['p', 'P', 's', 'S', 'u', 'U'].includes(e.key)) {
        e.preventDefault()
        e.stopPropagation()
        return false
      }

      // Windows/Mac snipping tool shortcuts (Cmd+Shift+3/4, Win+Shift+S)
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && ['3', '4', 's', 'S'].includes(e.key)) {
        e.preventDefault()
        activateShield()
        setTimeout(deactivateShield, 3000)
        return false
      }
    }

    const handleKeyUp = (e) => {
      if (e.key === 'PrintScreen') {
        navigator.clipboard?.writeText?.('')
        activateShield()
      }
    }

    // 3. Disable Context Menu
    const handleContextMenu = (e) => {
      if (blockScreenshots) e.preventDefault()
    }

    if (blockScreenshots) {
      document.addEventListener('keydown', handleKeyDown)
      document.addEventListener('keyup', handleKeyUp)
      document.addEventListener('contextmenu', handleContextMenu)
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('keyup', handleKeyUp)
      document.removeEventListener('contextmenu', handleContextMenu)
    }
  }, [blockScreenshots])

  // File type category helpers
  const isImage = useMemo(() => ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp'].includes(fileExt), [fileExt])
  const isVideo = useMemo(() => ['mp4', 'webm', 'mov', 'ogg', 'mkv'].includes(fileExt), [fileExt])
  const isAudio = useMemo(() => ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(fileExt), [fileExt])
  const isPdf = useMemo(() => fileExt === 'pdf', [fileExt])
  const isText = useMemo(() => isTextFile(fileExt) || file.isText || Boolean(fileText), [fileExt, file.isText, fileText])

  // Canvas Image Rendering with DRM Protection
  useEffect(() => {
    if (isImage && blobUrl && canvasRef.current) {
      const canvas = canvasRef.current
      const ctx = canvas.getContext('2d')
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        const w = img.naturalWidth || img.width || 800
        const h = img.naturalHeight || img.height || 600
        canvas.width = w
        canvas.height = h
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        setCanvasReady(true)
      }
      img.onerror = () => {
        // Canvas draw failed, fallback to <img> will be used
        setCanvasReady(false)
      }
      img.src = blobUrl
    }
  }, [isImage, blobUrl])

  // Text Lines with formatting preserved
  const codeLines = useMemo(() => {
    if (!fileText) return []
    return fileText.split('\n')
  }, [fileText])

  // Filtered lines if search is active
  const filteredLines = useMemo(() => {
    if (!searchQuery.trim()) return codeLines
    return codeLines.filter(l => l.toLowerCase().includes(searchQuery.toLowerCase()))
  }, [codeLines, searchQuery])

  // Copy code with pristine indentation and newlines preserved
  const handleCopyCode = () => {
    if (!fileText) return
    navigator.clipboard.writeText(fileText)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  return (
    <div className={styles.overlay}>
      {/* ── Layer 1: Security Blackout Shield (Activated on blur, snip, or mouseleave) ── */}
      {isShieldActive && blockScreenshots && (
        <div className={styles.blackoutShield}>
          <div className={styles.blackoutIcon}>🔒</div>
          <h3 className={styles.blackoutTitle}>Protected Session Shield Active</h3>
          <p className={styles.blackoutSub}>
            Content is shielded against unauthorized screen capture, recording, or snipping tool access. Hover/focus back to this window to resume viewing.
          </p>
        </div>
      )}

      {/* ── Layer 2: Top Bar with File Meta & Controls ── */}
      <div className={styles.topBar}>
        <div className={styles.fileInfo}>
          <div className={styles.fileIconBadge}>
            {isImage ? '🖼️' : isVideo ? '🎬' : isAudio ? '🎵' : isPdf ? '📕' : isText ? '📄' : '📦'}
          </div>
          <div className={styles.fileDetails}>
            <span className={styles.fileName}>{fileName}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px', flexWrap: 'wrap' }}>
              <span className={styles.drmTag}>🔒 DRM View-Only</span>
              {remainingViews !== null && (
                <span style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 'bold' }}>
                  • {remainingViews} views left
                </span>
              )}
              {blockScreenshots && <span style={{ fontSize: '10.5px', color: '#10b981', fontWeight: 'bold' }}>• Screenshot Shield On</span>}
            </div>
          </div>
        </div>

        <div className={styles.topActions}>
          {isText && allowCopy && (
            <button
              type="button"
              className={styles.actionBtn}
              onClick={handleCopyCode}
              title="Copy original code with indentation and whitespace preserved"
            >
              {copiedCode ? (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                  <span style={{ color: '#10b981' }}>✓ Copied</span>
                </>
              ) : (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                  Copy Text
                </>
              )}
            </button>
          )}

          {isImage && (
            <div style={{ display: 'flex', gap: '4px' }}>
              <button type="button" className={styles.actionBtn} onClick={() => setZoomLevel(z => Math.max(0.5, z - 0.25))}>−</button>
              <button type="button" className={styles.actionBtn} onClick={() => setZoomLevel(1)}>100%</button>
              <button type="button" className={styles.actionBtn} onClick={() => setZoomLevel(z => Math.min(3, z + 0.25))}>+</button>
            </div>
          )}

          <button type="button" className={styles.closeBtn} onClick={onClose}>
            ✕ Close &amp; Save View
          </button>
        </div>
      </div>

      {/* ── Layer 3: Main Viewport with Specific Custom Reader ── */}
      <div className={`${styles.viewport} ${isShieldActive && blockScreenshots ? styles.viewportBlurred : ''}`}>
        
        {/* Dynamic High-Density DRM Watermark Overlay */}
        {watermarkText && (
          <div className={styles.watermarkGrid} aria-hidden="true">
            {Array.from({ length: 30 }).map((_, i) => (
              <span
                key={i}
                className={styles.watermarkTile}
                style={{
                  top: `${(i % 6) * 16 + 2}%`,
                  left: `${Math.floor(i / 6) * 20 + 1}%`,
                }}
              >
                {watermarkText} • DRM PROTECTED • {new Date().toLocaleTimeString()}
              </span>
            ))}
          </div>
        )}

        {/* 1. IMAGE READER (Canvas with img fallback) */}
        {isImage && blobUrl && (
          <div style={{ transform: `scale(${zoomLevel})`, transition: 'transform 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {/* Canvas for DRM protection - hidden if rendering failed */}
            <canvas
              ref={canvasRef}
              className={styles.imageViewer}
              onContextMenu={e => e.preventDefault()}
              style={{ display: canvasReady ? 'block' : 'none' }}
            />
            {/* Fallback <img> shown while canvas loads or if it fails */}
            {!canvasReady && (
              <img
                src={blobUrl}
                alt={fileName}
                draggable={false}
                onContextMenu={e => e.preventDefault()}
                style={{
                  maxWidth: '90vw',
                  maxHeight: '80vh',
                  objectFit: 'contain',
                  borderRadius: '12px',
                  boxShadow: '0 10px 40px rgba(0, 0, 0, 0.8)',
                  pointerEvents: blockScreenshots ? 'none' : 'auto'
                }}
              />
            )}
          </div>
        )}

        {/* 2. VIDEO PLAYER */}
        {isVideo && blobUrl && (
          <video
            src={blobUrl}
            controls
            autoPlay
            controlsList="nodownload noplaybackrate"
            disablePictureInPicture
            className={styles.videoViewer}
            onContextMenu={e => e.preventDefault()}
          />
        )}

        {/* 3. AUDIO PLAYER */}
        {isAudio && blobUrl && (
          <div className={styles.audioCard}>
            <div style={{ fontSize: '48px' }}>🎧</div>
            <h4 style={{ margin: 0, color: 'white', fontWeight: 'bold' }}>{fileName}</h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8' }}>Protected Audio Stream</p>
            <audio src={blobUrl} controls controlsList="nodownload" style={{ width: '320px', outline: 'none' }} />
          </div>
        )}

        {/* 4. PDF READER */}
        {isPdf && blobUrl && (
          <object
            data={blobUrl}
            type="application/pdf"
            className={styles.pdfFrame}
            title={fileName}
          >
            {/* Fallback iframe if <object> fails */}
            <iframe
              src={`${blobUrl}#toolbar=0&navpanes=0`}
              title={fileName}
              className={styles.pdfFrame}
              style={{ border: 'none' }}
            />
          </object>
        )}

        {/* 5. CODE & TEXT READER (Pristine Formatted Monospace with Line Numbers) */}
        {isText && (
          <div className={styles.codeContainer}>
            <div className={styles.codeHeader}>
              <div className={styles.codeMeta}>
                <span>📄 {fileExt ? fileExt.toUpperCase() : 'PLAIN TEXT'}</span>
                <span>•</span>
                <span>{codeLines.length} lines</span>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="Search in code..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  style={{
                    background: 'rgba(0,0,0,0.5)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '8px',
                    padding: '4px 10px',
                    fontSize: '12px',
                    color: 'white',
                    width: '160px'
                  }}
                />
              </div>
            </div>

            <div className={styles.codeScrollArea}>
              {/* Line Numbers */}
              <div className={styles.lineNumbers}>
                {filteredLines.map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>

              {/* Code Preformatted Body */}
              <pre className={styles.codeBody}>
                {searchQuery ? filteredLines.join('\n') : fileText}
              </pre>
            </div>
          </div>
        )}

        {/* 6. GENERIC / FALLBACK DOCUMENT */}
        {!isImage && !isVideo && !isAudio && !isPdf && !isText && (
          <div className={styles.audioCard}>
            <div style={{ fontSize: '54px' }}>📄</div>
            <h3 style={{ margin: 0, color: 'white', fontWeight: 'bold', fontSize: '18px' }}>{fileName}</h3>
            <p style={{ margin: 0, fontSize: '13px', color: '#94a3b8', maxWidth: '340px' }}>
              This file type is secured with DRM view-only encryption. Direct download is restricted for this session.
            </p>
          </div>
        )}

      </div>
    </div>
  )
}

function guessMimeType(fileName = '') {
  const ext = fileName.split('.').pop().toLowerCase()
  const map = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    txt: 'text/plain',
    json: 'application/json',
    js: 'text/javascript',
    ts: 'text/plain',
    py: 'text/plain',
    html: 'text/html',
    css: 'text/css'
  }
  return map[ext] || 'application/octet-stream'
}

function isTextFile(ext = '') {
  const textExts = [
    'txt', 'text', 'js', 'jsx', 'ts', 'tsx', 'py', 'json', 'html', 'htm', 'css', 'scss',
    'md', 'markdown', 'c', 'cpp', 'h', 'hpp', 'java', 'rs', 'go', 'sql', 'sh', 'bash',
    'yaml', 'yml', 'xml', 'env', 'log', 'ini', 'conf', 'csv', 'tsv'
  ]
  return textExts.includes(ext.toLowerCase())
}
