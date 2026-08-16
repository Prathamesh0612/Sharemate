import { useNavigate } from 'react-router-dom'
import styles from './Footer.module.css'

export default function Footer() {
  const navigate = useNavigate()
  return (
    <footer className={styles.footer}>
      <button
        onClick={() => navigate('/donate')}
        className={styles.support}
        style={{ background: 'none', border: 'none', padding: 0, font: 'inherit' }}
      >
        Support
      </button>
      <span className={styles.copy}>© 2026 ShareMate. All rights reserved.</span>
      <nav className={styles.links}>
        <button onClick={() => navigate('/privacy-policy')}>Privacy Policy</button>
        <button onClick={() => navigate('/about')}>About</button>
        <button onClick={() => navigate('/service')}>Services</button>
      </nav>
    </footer>
  )
}
