import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Service.module.css'

const CORE_FEATURES = [
  {
    title: 'End-to-End Encryption',
    desc: "Your files are encrypted the moment you upload and only decrypted by the recipient. Your privacy is not a feature; it's our foundation.",
  },
  {
    title: 'Zero-Friction Sharing',
    desc: 'No accounts. No tracking. No history. Just a secure link between you and your recipient, powered by a one-time passcode.',
  },
  {
    title: 'Self-Destructing Files',
    desc: 'Your data is yours. Files are automatically and permanently deleted after a set time or download limit, leaving no trace behind.',
  },
  {
    title: 'Global & Instant',
    desc: 'Powered by a robust cloud backend, your files are delivered securely anywhere in the world in an instant. No delays, just delivery.',
  },
]

const CONTROLS = [
  { title: 'Custom Expiry Time', desc: 'Set files to expire in minutes or seconds for maximum urgency and security.' },
  { title: 'Download Limits', desc: 'Ensure a file can only be downloaded a specific number of times before it is deleted.' },
  { title: 'Custom OTPs', desc: 'Choose your preferred OTP length and type for a tailored security experience.' },
  { title: 'Display Options', desc: 'Decide if the recipient should download the file directly or view it in the browser.' },
]

export default function Service() {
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
            <span className={styles.light}>Your Trust,</span>{' '}
            <span className={styles.bold}>Our Technology.</span>
          </h1>
          <p className={styles.heroDesc}>
            Sharemate is more than a tool — it's a promise. We deliver a secure, anonymous, and effortless
            file-sharing experience, designed for the moments that matter.
          </p>
        </section>

        {/* ── Core Features (Glassmorphism 2x2 Grid) ── */}
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Core Features, Masterfully Engineered</h2>
          <div className={styles.grid2}>
            {CORE_FEATURES.map(({ title, desc }) => (
              <div key={title} className={styles.featureCard}>
                <h3>{title}</h3>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Total Control Bar (Glassmorphism) ── */}
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Total Control at Your Fingertips</h2>
          <div className={styles.controlBar}>
            {CONTROLS.map(({ title, desc }, i) => (
              <div key={title} className={styles.controlItem}>
                {i > 0 && <div className={styles.divider} />}
                <div className={styles.controlContent}>
                  <h4>{title}</h4>
                  <p>{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── CTA ── */}
        <section className={styles.ctaSection}>
          <h2 className={styles.ctaTitle}>Experience the Future of Sharing.</h2>
          <p className={styles.ctaSub}>Simple, Secure, and Ready When You Are.</p>
          <button className={styles.ctaBtn} onClick={() => navigate('/upload')}>
            Start Sharing Now →
          </button>
        </section>

      </main>
      <Footer />
    </div>
  )
}
