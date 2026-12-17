import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useNavigate } from 'react-router-dom'
import { useProfile } from '../lib/store'
import { useSyncState } from '../lib/sync'
import { Avatar, UserSwitcher, userLabel } from './Users'
import { IconBack, IconClose, IconDumbbell, IconHome, IconList, IconScale, IconSettings } from './Icons'

export function TopBar({ title, back, actions }: { title: string; back?: boolean | string; actions?: ReactNode }) {
  const nav = useNavigate()
  return (
    <header className="topbar">
      {back && (
        <button
          className="icon-btn"
          aria-label="Indietro"
          onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}
        >
          <IconBack />
        </button>
      )}
      <h1>{title}</h1>
      {actions}
      <SyncIndicator />
      <UserButton />
    </header>
  )
}

function UserButton() {
  const profile = useProfile()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="icon-btn" aria-label={`Utente: ${userLabel(profile)}. Cambia utente`} title="Cambia utente" onClick={() => setOpen(true)}>
        <Avatar user={profile} size={30} />
      </button>
      {open && <UserSwitcher onClose={() => setOpen(false)} />}
    </>
  )
}

function SyncIndicator() {
  const s = useSyncState()
  const nav = useNavigate()
  if (!s.configured) return null
  const label =
    s.status === 'syncing'
      ? 'Sincronizzazione…'
      : s.status === 'error'
        ? `Errore di sincronizzazione: ${s.error}`
        : s.status === 'offline'
          ? 'Offline: sincronizzerò appena torni online'
          : 'Sincronizzato'
  return (
    <button className="icon-btn" title={label} aria-label={label} onClick={() => nav('/impostazioni')}>
      <span className={`sync-dot ${s.status}`} />
    </button>
  )
}

export function TabBar() {
  const tabs = [
    { to: '/', label: 'Dashboard', icon: <IconHome />, end: true },
    { to: '/allenamenti', label: 'Allenamenti', icon: <IconDumbbell /> },
    { to: '/esercizi', label: 'Esercizi', icon: <IconList /> },
    { to: '/peso', label: 'Peso', icon: <IconScale /> },
    { to: '/impostazioni', label: 'Impostazioni', icon: <IconSettings /> },
  ]
  return (
    <div className="tabbar">
      <nav>
        {/*
          replace: switching tab doesn't add a step to the history. Besides matching how apps
          behave (back from a tab leaves instead of replaying every tab visited), it avoids
          Chrome for Android capturing a screenshot of the page for the back-gesture animation
          on every switch, which in the installed app froze the screen for seconds on rapid taps.
        */}
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} replace>
            {t.icon}
            {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])
  // Portal: a modal opened from the sticky top bar must not be trapped in its stacking context.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Chiudi" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub != null && <div className="sub">{sub}</div>}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

const shownCounts = new Map<string, number>()

/**
 * Long lists render in chunks (rendering hundreds of rows at once made the page feel stuck):
 * the first `step` items, then more on request. The count is remembered while the app is open.
 */
export function useChunked<T>(key: string, items: T[], step = 40) {
  const [n, setN] = useState(() => shownCounts.get(key) ?? step)
  const more = () => {
    const v = n + step * 2
    shownCounts.set(key, v)
    setN(v)
  }
  const shown = useMemo(() => (items.length > n ? items.slice(0, n) : items), [items, n])
  return { shown, rest: Math.max(0, items.length - n), more }
}

export function MoreButton({ rest, onClick }: { rest: number; onClick: () => void }) {
  if (rest <= 0) return null
  return (
    <button className="btn block" onClick={onClick} style={{ marginTop: 12 }}>
      Mostra altri ({rest})
    </button>
  )
}
