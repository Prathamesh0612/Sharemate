import { useNavigate } from 'react-router-dom'
import Header from '../components/Header'
import Footer from '../components/Footer'
import styles from './Home.module.css'

export default function Home() {
  const navigate = useNavigate()

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>

        {/* ── Hero Section ── */}
        <section className={styles.hero}>
          <div className={styles.heroContent}>
            <div className={styles.logoBox}>
              <img
                src="/sharemate-logo.png"
                alt="Sharemate"
                className={styles.logoImg}
              />
            </div>
            <p className={styles.tagline}>
              Transfer files to anyone, anywhere. Secured with OTP, protected by
              encryption. no accounts, no friction, just sharing.
            </p>
            <div className={styles.heroBtns}>
              <button className={styles.btnSend} onClick={() => navigate('/upload')}>
                <svg className={styles.btnIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
                  <path d="M12 13V8m0 0-3 3m3-3 3 3" />
                </svg>
                <span>Send Files</span>
              </button>
              <button className={styles.btnReceive} onClick={() => navigate('/receive')}>
                <svg className={styles.btnIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 4v11m0 0-3.5-3.5M12 15l3.5-3.5" />
                  <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                </svg>
                <span>Receive Files</span>
              </button>
            </div>
          </div>
        </section>

        {/* ── Stats Bar ── */}
        <section className={styles.statsBar}>
          <div className={styles.statItem}>
            <strong>2GB</strong>
            <span>max file size</span>
          </div>
          <div className={styles.statDivider} />
          <div className={styles.statItem}>
            <strong>99.9%</strong>
            <span>uptime</span>
          </div>
          <div className={styles.statDivider} />
          <div className={styles.statItem}>
            <strong>&lt;1s</strong>
            <span>transfer start</span>
          </div>
          <div className={styles.statDivider} />
          <div className={styles.statItem}>
            <strong>0</strong>
            <span>accounts needed</span>
          </div>
        </section>

        {/* ── Lower Container with Decorative Ball Background ── */}
        <div className={styles.lowerContainer}>
          <div className={styles.bgIllustrationWrap}>
            <img
              src="/sharemate-balls.png"
              alt=""
              className={styles.bgIllustration}
            />
          </div>

          <div className={styles.lowerContent}>
            {/* ── How It Works Title ── */}
            <h2 className={styles.sectionTitle}>How it works</h2>

            {/* ── 4 Step Cards ── */}
            <div className={styles.stepsRow}>
              {[
                { n: '1', title: 'Select File', desc: 'Pick any file up to 2GB from your device.' },
                { n: '2', title: 'Enter Email', desc: "Add recipient's email no account needed." },
                { n: '3', title: 'Upload & Send', desc: 'We send a secure OTP to the recipient.' },
                { n: '4', Download: true, title: 'Download', desc: 'They verify with OTP and download instantly.' },
              ].map(({ n, title, desc }) => (
                <div key={n} className={styles.stepCard}>
                  <span className={styles.stepNum}>{n}</span>
                  <h3 className={styles.stepTitle}>{title}</h3>
                  <p className={styles.stepDesc}>{desc}</p>
                </div>
              ))}
            </div>

            {/* ── CTA Buttons ── */}
            <div className={styles.ctaRow}>
              <button className={styles.ctaOutline} onClick={() => navigate('/about')}>
                Learn more about sharemate
              </button>
              <button className={styles.ctaOutline} onClick={() => navigate('/service')}>
                Explore all features
              </button>
            </div>

            {/* ── Benefits / Features ── */}
            <section className={styles.benefits}>
              <div className={styles.benefitCard}>
                <h2>OTP Security</h2>
                <p>Every transfer generates a one-time passcode. Only the intended recipient can access your file.</p>
              </div>
              <div className={styles.benefitCard}>
                <h2>Lightning Fast</h2>
                <p>Files are transferred instantly using our optimized pipeline — no waiting, no queuing.</p>
              </div>
              <div className={styles.benefitCard}>
                <h2>Privacy First</h2>
                <p>Files are stored temporarily and deleted after download. We never keep your data permanently.</p>
              </div>
            </section>

            {/* ── FAQ ── */}
            <section className={styles.faq}>
              <div className={styles.faqItem}>
                <h2>Is Sharemate free to use?</h2>
                <p>
                  Yes, ShareMate is completely free. No subscription, no hidden fees. Just upload and share.
                  But if you can please help us through support button so we can make more free services
                </p>
              </div>
              <div className={styles.faqItem}>
                <h2>Do i need to create an account?</h2>
                <p>
                  No. ShareMate requires zero sign-up. Simply upload your file, enter the recipient's email, and share.
                </p>
              </div>
            </section>
          </div>
        </div>

      </main>
      <Footer />
    </div>
  )
}
