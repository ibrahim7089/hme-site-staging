'use client'

import { useEffect, useState } from 'react'
import { Check, Save } from 'lucide-react'
import styles from './admin.module.css'

type User = { id: number; name: string; email: string }
type Branch = { id: string; name: string; state: string }

export default function RateBranchAccess() {
  const [users, setUsers] = useState<User[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [selected, setSelected] = useState<Record<number, string[]>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<number | null>(null)

  useEffect(() => {
    fetch('/api/admin/rates/access')
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error || 'Unable to load branch access')
        const loadedUsers = body.users as User[]
        setUsers(loadedUsers)
        setBranches(body.branches)
        const access = body.access as Array<{ userId: number; branchId: string }>
        setSelected(Object.fromEntries(loadedUsers.map((user) => [
          user.id,
          access.filter((entry) => entry.userId === user.id).map((entry) => entry.branchId),
        ])))
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Unable to load branch access'))
  }, [])

  async function save(userId: number) {
    setBusy(userId)
    setError('')
    setMessage('')
    try {
      const response = await fetch('/api/admin/rates/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, branchIds: selected[userId] || [] }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Unable to save branch access')
      setMessage(`Rate access saved for ${users.find((user) => user.id === userId)?.name || 'user'}.`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save branch access')
    } finally {
      setBusy(null)
    }
  }

  return <section className={styles.panel} style={{ marginTop: 20 }}>
    <div className={styles.panelHead}>
      <p className={styles.kicker}>Rates access</p>
      <h2>Assign branches to Website Editors</h2>
      <p>Editors can update rates only for selected branches. An empty selection gives no rate-editing access.</p>
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {message && <p className={styles.success}><Check size={16} /> {message}</p>}
    {users.map((user) => <div key={user.id} className={styles.formGrid} style={{ alignItems: 'end', borderTop: '1px solid #e5eaf1', paddingTop: 16, marginTop: 16 }}>
      <div><strong>{user.name}</strong><small style={{ display: 'block' }}>{user.email}</small></div>
      <label className={styles.spanTwo}>Branches they may edit
        <select multiple value={selected[user.id] || []} onChange={(event) => {
          const branchIds = Array.from(event.currentTarget.selectedOptions, (option) => option.value)
          setSelected((current) => ({ ...current, [user.id]: branchIds }))
        }} style={{ minHeight: 140 }}>
          {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.state}</option>)}
        </select>
      </label>
      <button type="button" className={styles.primaryButton} onClick={() => void save(user.id)} disabled={busy !== null}>
        <Save size={16} /> {busy === user.id ? 'Saving…' : 'Save access'}
      </button>
    </div>)}
    {users.length === 0 && !error && <p>No Website Editors are available.</p>}
  </section>
}
