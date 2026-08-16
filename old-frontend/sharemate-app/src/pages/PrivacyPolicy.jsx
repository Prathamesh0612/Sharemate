import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './PrivacyPolicy.module.css'

const SECTIONS = [
  {
    title: 'Our Philosophy',
    body: `Sharemate is an ephemeral file-sharing platform. We don't want your data; we just want to help you move it. We employ end-to-end encryption logic and zero-retention protocols to ensure that once your transfer is done, your footprint vanishes.`,
  },
  {
    title: 'Real-Time Connect',
    body: null,
    bulletTitle: 'Our latest Bidirectional Connect feature allows for instant, live tunnels between two or more parties.',
    bullets: [
      { key: 'PIN-Based Access', val: ': Sessions are secured by unique, time-sensitive 4-digit PINs.' },
      { key: 'Live Memory Only', val: ': Data shared during a "Connect" session is kept in active memory for the duration of the session and is wiped immediately upon session closure or expiry.' },
      { key: 'Automatic Expiry', val: ': All sessions have a hard-coded time limit (default 10 minutes) after which all related data is purged.' },
    ],
  },
  {
    title: "Information We (Don't) Collect",
    body: null,
    bulletTitle: 'We minimize data collection to the absolute bare essentials:',
    bullets: [
      { key: 'Files & Text', val: ': Encrypted during transit. We never see the contents.' },
      { key: 'Recipient Details', val: ': Email addresses provided for OTP delivery are used solely for that purpose and are not stored permanently.' },
      { key: 'Usage Logs', val: ': We log IP addresses and basic browser metadata for security and optional Geo-Logging to help admins detect unauthorized access patterns. This data is rotated frequently.' },
    ],
  },
  {
    title: 'Data Security & Encryption',
    body: null,
    bulletTitle: 'Your security is hard-coded into every layer of Sharemate:',
    bullets: [
      { key: 'Local Encryption', val: ': Files are encrypted locally or at the edge before hitting our temporary buffers.' },
      { key: 'Telegram Tunneling', val: ": Static file uploads are stored temporarily using the Telegram Bot API as a secure, encrypted buffer. They inherit Telegram's robust security infrastructure." },
      { key: 'Access Controls', val: ': Enforced by one-time passcodes (OTP) and system-level blocking of dangerous file extensions.' },
    ],
  },
  {
    title: 'Third-Party Policy',
    body: null,
    bulletTitle: 'We utilize trusted infrastructure and services to maintain our high performance and provide this platform for free:',
    bullets: [
      { key: 'Telegram API', val: ': For secure, temporary cloud storage of static files.' },
      { key: 'Neon PostgreSQL', val: ': For application metadata routing strictly without raw file values.' },
      { key: 'Upstash Redis', val: ': For ephemeral state handling of live Connect sessions.' },
    ],
  },
  {
    title: 'Policy Updates',
    body: 'As we add new features (like our recent Admin Controls and Bidirectional Tunneling), we update this policy. We recommend checking back whenever you see a Version Update notification.',
  },
]

export default function PrivacyPolicy() {
  const navigate = useNavigate()

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Logo ── */}
        <div className={styles.logoSection}>
          <img src="/sharemate-logo.png" alt="Sharemate" className={styles.logoImg} />
        </div>

        {/* ── Hero ── */}
        <section className={styles.hero}>
          <h1 className={styles.heroTitle}>
            <span className={styles.light}>Privacy by </span>
            <span className={styles.bold}>Design.</span>
          </h1>
          <p className={styles.heroDesc}>
            Version 2.0. Sharemate is built on the principle that your data should never outstay its welcome.
            This policy explains our zero-retention philosophy.
          </p>
          <div className={styles.dateBadge}>LAST UPDATED: August 2026</div>
        </section>

        {/* ── Policy Sections (Glassmorphism Cards) ── */}
        <div className={styles.sections}>
          {SECTIONS.map(({ title, body, bulletTitle, bullets }) => (
            <div key={title} className={styles.policyCard}>
              <h2 className={styles.cardTitle}>{title}</h2>
              {body && <p className={styles.bodyText}>{body}</p>}
              {bulletTitle && <p className={styles.bodyText}>{bulletTitle}</p>}
              {bullets && (
                <ul className={styles.bulletList}>
                  {bullets.map(({ key, val }) => (
                    <li key={key}>
                      <b>{key}</b>{val}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>

        {/* ── Contact Card ── */}
        <div className={styles.contactCard}>
          <h2 className={styles.cardTitle}>Contact Us</h2>
          <div className={styles.contactInner}>
            <p className={styles.contactDesc}>Questions about your data or security? Reach out to the team at:</p>
            <a className={styles.contactEmail} href="mailto:support@sharemate.live">
              support@sharemate.live
            </a>
          </div>
        </div>

        {/* ── Bottom CTA ── */}
        <section className={styles.ctaSection}>
          <h2 className={styles.ctaTitle}>Ready to Share Securely?</h2>
          <p className={styles.ctaSub}>Built for speed, secured for privacy.</p>
          <button className={styles.ctaBtn} onClick={() => navigate('/home')}>
            Back to Home
          </button>
        </section>

      </main>
      <Footer />
    </div>
  )
}
