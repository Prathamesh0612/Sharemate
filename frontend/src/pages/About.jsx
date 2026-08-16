import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './About.module.css'

const STEPS = [
  { n: '1', title: 'Select File', desc: 'Pick any file up to 2GB from your device.' },
  { n: '2', title: 'Enter Email', desc: "Add recipient's email no account needed." },
  { n: '3', title: 'Upload & Send', desc: 'We send a secure OTP to the recipient.' },
  { n: '4', title: 'Download', desc: 'They verify with OTP and download instantly.' },
]

const FEATURES = [
  { title: 'No Sign-Up Required', desc: "Just upload, enter an email, and share. It's that simple." },
  { title: 'OTP Secured', desc: 'Only the person with access to the email can download.' },
  { title: 'Fast & Efficient', desc: 'Files are sent and received in seconds, not minutes.' },
  { title: 'Temporary & Private', desc: 'Files auto-delete. We never store your data permanently.' },
]

export default function About() {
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
            <span className={styles.light}>File Sharing, </span>
            <span className={styles.bold}>Redefined.</span>
          </h1>
          <p className={styles.heroDesc}>
            Sharemate is built on a simple idea: sharing should be secure, fast, and effortless.
            No accounts, no barriers — just pure, simple sharing.
          </p>
        </section>

        {/* ── Simplicity in Four Steps (Glassmorphism Cards) ── */}
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Simplicity in Four Steps</h2>
          <div className={styles.stepsRow}>
            {STEPS.map(({ n, title, desc }) => (
              <div key={n} className={styles.stepCard}>
                <span className={styles.stepNum}>{n}</span>
                <b>{title}</b>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Powerful Features (Glassmorphism 2x2 Grid) ── */}
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Powerful Features, Zero Hassle</h2>
          <div className={styles.featuresGrid}>
            {FEATURES.map(({ title, desc }) => (
              <div key={title} className={styles.featureCard}>
                <h3>{title}</h3>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── CTA ── */}
        <section className={styles.ctaSection}>
          <h2 className={styles.ctaTitle}>Ready to Start Sharing?</h2>
          <p className={styles.ctaSub}>It takes less than a minute no account required.</p>
          <div className={styles.ctaBtns}>
            <button className={styles.ctaPrimary} onClick={() => navigate('/upload')}>
              Start Sharing Now
            </button>
            <button className={styles.ctaOutline} onClick={() => navigate('/service')}>
              Explore all features
            </button>
          </div>
        </section>

      </main>
      <Footer />
    </div>
  )
}
