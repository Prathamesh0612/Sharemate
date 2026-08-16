import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Support.module.css'

const FAQ_ITEMS = [
  {
    q: 'Is ShareMate really free?',
    a: 'Yes — ShareMate is 100% free to use. No account, no credit card, no storage quota. We cover our infrastructure costs through voluntary contributions.'
  },
  {
    q: 'How is my file protected?',
    a: 'Files are encrypted end-to-end in your browser using AES-256-GCM before they ever leave your device. The decryption key is embedded in the URL hash and never touches our servers.'
  },
  {
    q: 'How long are files stored?',
    a: 'Files are automatically deleted after the expiry timer you set at upload (default 10 minutes). Once the download limit is reached, files are also purged immediately.'
  },
  {
    q: 'What file size is supported?',
    a: 'ShareMate supports uploads up to 2 GB. For files above 250 MB you will need to complete a one-time human verification (Cloudflare Turnstile).'
  },
  {
    q: 'Can I send to multiple people?',
    a: 'Yes. Using the Email mode you can add up to 3 recipient emails. Using QR or PIN mode, anyone with the link/QR/PIN can access the file within the download limit you set.'
  },
  {
    q: 'What is DRM View-Only mode?',
    a: 'DRM mode lets you share files so the receiver can view them in-browser but cannot easily download, screenshot, or print them. The viewer activates a blur shield whenever the window loses focus.'
  },
]

export default function Support() {
  const navigate = useNavigate()
  const [openIdx, setOpenIdx] = useState(null)
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' })
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = (e) => {
    e.preventDefault()
    // Open mailto with pre-filled fields as fallback
    const body = encodeURIComponent(
      `Name: ${form.name}\n\nMessage:\n${form.message}`
    )
    const subject = encodeURIComponent(form.subject || 'ShareMate Support Request')
    window.location.href = `mailto:support@sharemate.live?subject=${subject}&body=${body}`
    setSubmitted(true)
  }

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Hero ── */}
        <section className={styles.hero}>
          <div className={styles.heroGlow} />
          <span className={styles.heroBadge}>💬 Help Center</span>
          <h1 className={styles.heroTitle}>How can we help?</h1>
          <p className={styles.heroSub}>
            Browse our FAQs, reach us by email, or submit a support request below.
          </p>
          <div className={styles.heroActions}>
            <a href="mailto:support@sharemate.live" className={styles.emailBtn}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                <polyline points="22,6 12,13 2,6"/>
              </svg>
              support@sharemate.live
            </a>
            <button className={styles.backBtn} onClick={() => navigate('/send')}>
              ← Back to Send
            </button>
          </div>
        </section>

        {/* ── FAQ Section ── */}
        <section className={styles.faqSection}>
          <h2 className={styles.sectionTitle}>Frequently Asked Questions</h2>
          <div className={styles.faqList}>
            {FAQ_ITEMS.map((item, idx) => (
              <div
                key={idx}
                className={`${styles.faqItem} ${openIdx === idx ? styles.faqOpen : ''}`}
                onClick={() => setOpenIdx(openIdx === idx ? null : idx)}
              >
                <div className={styles.faqQuestion}>
                  <span>{item.q}</span>
                  <span className={styles.faqChevron}>{openIdx === idx ? '▲' : '▼'}</span>
                </div>
                {openIdx === idx && (
                  <div className={styles.faqAnswer}>{item.a}</div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* ── Contact Form ── */}
        <section className={styles.contactSection}>
          <h2 className={styles.sectionTitle}>Send us a message</h2>
          <p className={styles.sectionSub}>
            Didn't find an answer? We reply to every message within 24 hours.
          </p>

          {submitted ? (
            <div className={styles.successCard}>
              <div className={styles.successIcon}>✅</div>
              <h3>Message opened in your email client!</h3>
              <p>If it didn't open, email us directly at <a href="mailto:support@sharemate.live">support@sharemate.live</a></p>
              <button onClick={() => setSubmitted(false)} className={styles.resetBtn}>Send another</button>
            </div>
          ) : (
            <form className={styles.form} onSubmit={handleSubmit}>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Your Name</label>
                  <input
                    className={styles.input}
                    type="text"
                    placeholder="John Doe"
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Your Email</label>
                  <input
                    className={styles.input}
                    type="email"
                    placeholder="you@example.com"
                    value={form.email}
                    onChange={e => setForm({ ...form, email: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label}>Subject</label>
                <input
                  className={styles.input}
                  type="text"
                  placeholder="Describe your issue briefly"
                  value={form.subject}
                  onChange={e => setForm({ ...form, subject: e.target.value })}
                  required
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label}>Message</label>
                <textarea
                  className={`${styles.input} ${styles.textarea}`}
                  rows="5"
                  placeholder="Tell us what's going on..."
                  value={form.message}
                  onChange={e => setForm({ ...form, message: e.target.value })}
                  required
                />
              </div>
              <button type="submit" className={styles.submitBtn}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13"/>
                  <polygon points="22 2 15 22 11 13 2 9 22 2"/>
                </svg>
                Send Message
              </button>
            </form>
          )}
        </section>

        {/* ── Support Contribution Banner ── */}
        <section className={styles.supportBanner}>
          <div className={styles.bannerInner}>
            <div className={styles.bannerLeft}>
              <span className={styles.bannerEmoji}>❤️</span>
              <div>
                <h3 className={styles.bannerTitle}>Keep ShareMate free</h3>
                <p className={styles.bannerSub}>
                  ShareMate is volunteer-built and costs money to run. If you find it useful, consider buying us a coffee.
                </p>
              </div>
            </div>
            <a
              href="https://buymeacoffee.com/sharemate"
              target="_blank"
              rel="noopener noreferrer"
              className={styles.coffeeBtn}
            >
              ☕ Buy us a coffee
            </a>
          </div>
        </section>

      </main>
      <Footer />
    </div>
  )
}
