import { useNavigate, useLocation } from 'react-router-dom'
import styles from './Header.module.css'

const NAV_ITEMS = [
  { label: 'Send',     path: '/send' },
  { label: 'Receive',  path: '/receive' },
  { label: 'Connect',  path: '/connect' },
  { label: 'Services', path: '/service' },
  { label: 'About',    path: '/about' },
]

export default function Header() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (
    <header className={styles.header}>
      <h3 className={styles.brand} onClick={() => navigate('/home')}>
        Sharemate
      </h3>
      <nav className={styles.nav}>
        {NAV_ITEMS.map(({ label, path }) => {
          const isActive = pathname === path || (path === '/connect' && pathname.startsWith('/connect'))
          return (
            <button
              key={label}
              className={`${styles.navBtn} ${isActive ? styles.active : ''}`}
              onClick={() => navigate(path)}
            >
              {label}
            </button>
          )
        })}
        <button
          className={`${styles.navBtn} ${styles.support} ${pathname === '/donate' ? styles.active : ''}`}
          onClick={() => navigate('/donate')}
        >
          Support
        </button>
      </nav>
      <button
        className={styles.getStarted}
        onClick={() => navigate('/send')}
      >
        Get Started
      </button>
    </header>
  )
}
