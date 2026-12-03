import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Profile } from '../lib/db'
import { createUser, deleteUser, setActiveUser, useActiveUser, useUsers } from '../lib/store'
import { IconPlus, IconTrash } from './Icons'
import { Modal } from './ui'

export function userLabel(u: Pick<Profile, 'name'>, i?: number): string {
  return u.name.trim() || (i != null ? `Utente ${i + 1}` : 'Senza nome')
}

export function Avatar({ user, size = 32 }: { user: Pick<Profile, 'name' | 'color'>; size?: number }) {
  const initial = user.name.trim().charAt(0).toUpperCase() || '?'
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.45, background: `var(--avatar-${user.color ?? 0})` }} aria-hidden="true">
      {initial}
    </span>
  )
}

/** Switch to another user, or create one. Navigates home, since the current page belongs to the previous user. */
export function useSwitchUser() {
  const nav = useNavigate()
  return (id: string) => {
    setActiveUser(id)
    nav('/')
  }
}

function NewUserForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [name, setName] = useState('')
  return (
    <form
      className="row"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!name.trim()) return
        onCreated(await createUser(name.trim()))
        setName('')
      }}
    >
      <input className="input" placeholder="Nome del nuovo utente" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn primary" type="submit" disabled={!name.trim()}>
        <IconPlus /> Aggiungi
      </button>
    </form>
  )
}

export function UserSwitcher({ onClose }: { onClose: () => void }) {
  const users = useUsers() ?? []
  const active = useActiveUser()
  const switchTo = useSwitchUser()
  return (
    <Modal title="Chi si allena?" onClose={onClose}>
      <div className="stack">
        <div className="list">
          {users.map((u, i) => (
            <button
              key={u.id}
              className="list-item"
              onClick={() => {
                switchTo(u.id)
                onClose()
              }}
            >
              <Avatar user={u} />
              <div className="grow list-title">{userLabel(u, i)}</div>
              {u.id === active && <span className="chip">attivo</span>}
            </button>
          ))}
        </div>
        <NewUserForm
          onCreated={(id) => {
            switchTo(id)
            onClose()
          }}
        />
      </div>
    </Modal>
  )
}

export function UsersSection() {
  const users = useUsers() ?? []
  const active = useActiveUser()
  const switchTo = useSwitchUser()
  return (
    <section className="card stack">
      <h2>Utenti</h2>
      <div className="small muted">Ogni utente ha i propri esercizi, allenamenti, schede, peso e statistiche. L'utente attivo si cambia anche dall'avatar in alto.</div>
      <div className="list">
        {users.map((u, i) => (
          <div key={u.id} className="list-item" style={{ cursor: 'default' }}>
            <Avatar user={u} />
            <div className="grow list-title">{userLabel(u, i)}</div>
            {u.id === active ? (
              <span className="chip">attivo</span>
            ) : (
              <button className="btn sm" onClick={() => switchTo(u.id)}>
                Attiva
              </button>
            )}
            <button
              className="icon-btn"
              aria-label={`Elimina ${userLabel(u, i)}`}
              style={{ color: 'var(--danger)' }}
              disabled={users.length < 2}
              title={users.length < 2 ? "Deve restare almeno un utente" : undefined}
              onClick={async () => {
                if (!confirm(`Eliminare l'utente "${userLabel(u, i)}" e TUTTI i suoi dati (anche dagli altri dispositivi sincronizzati)?`)) return
                if (u.id === active) setActiveUser(users.find((x) => x.id !== u.id)!.id)
                await deleteUser(u.id)
              }}
            >
              <IconTrash />
            </button>
          </div>
        ))}
      </div>
      <NewUserForm onCreated={() => {}} />
    </section>
  )
}
