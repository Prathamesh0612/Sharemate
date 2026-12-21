import { useRef, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import styles from './Header.module.css'

const NAV_ITEMS = [
  { label: 'Send',     path: '/upload' },
  { label: 'Receive',  path: '/receive' },
  { label: 'Connect',  path: '/connect' },
  { label: 'Services', path: '/service' },
  { label: 'About',    path: '/about' },
]

export default function Header() {
  const [open, setOpen] = useState(false)
  const toggle = useRef(null)
  const navigate = useNavigate()
  const { pathname } = useLocation()

  function goTo(path) {
    setOpen(false)
    navigate(path)
  }

  return (
    <header
      className={styles.header}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          setOpen(false)
          toggle.current.focus()
        }
      }}
    >
      <button className={styles.brand} onClick={() => goTo('/home')}>
        Sharemate
      </button>
      <button
        ref={toggle}
        className={styles.toggle}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls="main-navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <nav id="main-navigation" className={styles.nav} data-open={open}>
        {NAV_ITEMS.map(({ label, path }) => {
          const isActive = pathname === path ||
            (path === '/upload' && pathname === '/send') ||
            (path === '/service' && pathname === '/services') ||
            (path === '/connect' && pathname.startsWith('/connect'))
          return (
            <button
              key={label}
              className={`${styles.navBtn} ${isActive ? styles.active : ''}`}
              onClick={() => goTo(path)}
            >
              {label}
            </button>
          )
        })}
        <button
          className={`${styles.navBtn} ${styles.support} ${pathname === '/donate' ? styles.active : ''}`}
          onClick={() => goTo('/donate')}
        >
          Support
        </button>
      </nav>
      <button
        className={styles.getStarted}
        onClick={() => goTo('/upload')}
      >
        Get Started
      </button>
    </header>
  )
}
