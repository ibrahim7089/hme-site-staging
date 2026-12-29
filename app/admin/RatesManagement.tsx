'use client'

import { useCallback, useEffect, useMemo, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Check, Download, Grid2X2, History, Plus, RefreshCw, Save, Upload, X } from 'lucide-react'
import styles from './admin.module.css'

type RateItem = {
  id: string
  tierLabel: string
  denominations: string
  displayOrder: number
  active: boolean
  baseBuy: string
  baseSell: string
  buy: string
  sell: string
  enabled: boolean
  isOverride: boolean
  previousBuy: string
  previousSell: string
}
type Currency = {
  code: string
  name: string
  countryCode: string
  quoteUnit: number
  decimals: number
  displayOrder: number
  active: boolean
  items: RateItem[]
}
type Branch = { id: string; name: string; state: string; kind: string }
type Settings = Record<string, string>
type ItemInfo = { item_id: string; has_history: number }
type HistoryRow = Record<string, unknown> & {
  id: number
  batch_id: string
  branch_id: string
  rate_item_id: string
  old_buy: string | null
  old_sell: string | null
  new_buy: string | null
  new_sell: string | null
  changed_at: string
  changed_by_name: string
  source: string
  file_name: string
  currency_code: string
  tier_label: string
}
type Draft = { buy: string; sell: string; enabled: boolean }
type CsvPreviewRow = {
  row: number
  branchId: string
  branchName: string
  currency: string
  tierLabel: string
  itemId: string
  oldBuy: string
  oldSell: string
  oldEnabled: boolean | null
  newBuy: string
  newSell: string
  newEnabled: boolean | null
  percentChange: number | null
  warning: boolean
  status: 'Changed' | 'Unchanged' | 'Error'
  message: string
}
type CsvPreview = {
  rows: CsvPreviewRow[]
  summary: { changed: number; unchanged: number; errors: number }
  errors: Array<{ row: number; message: string }>
  canApply: boolean
  fileName: string
}
type MainData = {
  branches: Branch[]
  currencies: Currency[]
  settings: Settings
  currencyItems: ItemInfo[]
  adjustment: { buyOffset: string; sellOffset: string }
  selectedBranchId: string
  canManage: boolean
}
type Tab = 'editor' | 'import' | 'setup' | 'history'

const tabLabels: Array<{ id: Tab; title: string }> = [
  { id: 'editor', title: 'Rates editor' },
  { id: 'import', title: 'Import / Export' },
  { id: 'setup', title: 'Currency setup' },
  { id: 'history', title: 'History' },
]

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (response.status === 401) {
    window.location.assign('/admin/login')
    throw new Error('Your session expired. Sign in again.')
  }
  if (!response.ok) {
    const errors = Array.isArray(body.errors)
      ? body.errors.map((entry: { row?: number; message?: string }) => `Row ${entry.row ?? ''}: ${entry.message || 'Invalid'}`).join('\n')
      : ''
    throw new Error(errors || body.error || 'Request failed')
  }
  return body as T
}

function rateLabel(currency: Currency, item: RateItem) {
  return `${currency.quoteUnit} ${currency.code}${item.tierLabel ? ` ${item.tierLabel}` : ''}${item.denominations ? ` (${item.denominations})` : ''}`
}

function percentChange(oldValue: string, newValue: string) {
  const oldNumber = Number(oldValue)
  const newNumber = Number(newValue)
  if (!oldNumber || !newNumber) return 0
  return Math.abs((newNumber - oldNumber) / oldNumber) * 100
}

export default function RatesManagement({ canManage }: { canManage: boolean }) {
  const [tab, setTab] = useState<Tab>('editor')
  const [data, setData] = useState<MainData | null>(null)
  const [branchId, setBranchId] = useState('')
  const [branchQuery, setBranchQuery] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [original, setOriginal] = useState<Record<string, Draft>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmLargeChange, setConfirmLargeChange] = useState(false)
  const [baseMode, setBaseMode] = useState(false)
  const [adjustment, setAdjustment] = useState({ buyOffset: '0', sellOffset: '0' })
  const [copySource, setCopySource] = useState('')
  const [targetBranches, setTargetBranches] = useState<string[]>([])
  const [showGrid, setShowGrid] = useState(false)
  const [gridRows, setGridRows] = useState<Array<{ id: string; name: string; state: string; rates: Array<{ code: string; tierLabel: string; buy: string; sell: string; enabled: boolean }> }>>([])
  const [csv, setCsv] = useState('')
  const [csvFileName, setCsvFileName] = useState('pasted-data.csv')
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null)
  const [csvResult, setCsvResult] = useState<{ updated: number; branchCount: number; batchId: string; fileName: string } | null>(null)
  const [history, setHistory] = useState<HistoryRow[]>([])
  const [historyBranch, setHistoryBranch] = useState('')
  const [historyCurrency, setHistoryCurrency] = useState('')
  const [confirmRollbackChange, setConfirmRollbackChange] = useState(false)
  const [currencyForm, setCurrencyForm] = useState({ code: '', name: '', countryCode: '', quoteUnit: '1', decimals: '4', displayOrder: '0', active: true })
  const [editingCurrency, setEditingCurrency] = useState('')
  const [itemForms, setItemForms] = useState<Record<string, { tierLabel: string; denominations: string; displayOrder: string; active: boolean }>>({})
  const [newItems, setNewItems] = useState<Record<string, { tierLabel: string; denominations: string }>>({})
  const [settings, setSettings] = useState<Settings>({})
  const [importWarningConfirmed, setImportWarningConfirmed] = useState(false)

  const applyData = useCallback((result: MainData, selectedBranchId: string) => {
    setError('')
    setData(result)
    if (!selectedBranchId && result.branches.length > 0) setBranchId(result.branches[0].id)
    if (selectedBranchId) {
      const current: Record<string, Draft> = {}
      for (const currency of result.currencies) {
        for (const item of currency.items) {
          current[item.id] = {
            buy: baseMode ? item.baseBuy : item.buy,
            sell: baseMode ? item.baseSell : item.sell,
            enabled: item.enabled,
          }
        }
      }
      setOriginal(current)
      setDrafts(current)
      setAdjustment(result.adjustment)
    }
    setSettings(result.settings)
    setItemForms(Object.fromEntries(result.currencies.flatMap((currency) => currency.items.map((item) => [item.id, {
      tierLabel: item.tierLabel,
      denominations: item.denominations,
      displayOrder: String(item.displayOrder),
      active: item.active,
    }]))))
    setCurrencyForm((current) => ({ ...current, active: true }))
  }, [baseMode])

  const loadData = useCallback(async (selectedBranchId: string) => {
    const result = await request<MainData>(`/api/admin/rates${selectedBranchId ? `?branch_id=${encodeURIComponent(selectedBranchId)}` : ''}`)
    applyData(result, selectedBranchId)
  }, [applyData])

  useEffect(() => {
    let active = true
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : ''
    request<MainData>(`/api/admin/rates${query}`)
      .then((result) => { if (active) applyData(result, branchId) })
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : 'Unable to load rate data') })
    return () => { active = false }
  }, [applyData, branchId])

  useEffect(() => {
    if (tab !== 'history') return
    const query = new URLSearchParams({ history: '1' })
    if (historyBranch) query.set('branch_id', historyBranch)
    if (historyCurrency) query.set('currency', historyCurrency)
    request<HistoryRow[]>(`/api/admin/rates?${query}`)
      .then(setHistory)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Unable to load rate history'))
  }, [historyBranch, historyCurrency, tab])

  const allItems = useMemo(() => data?.currencies.flatMap((currency) =>
    currency.items.filter((item) => item.active).map((item) => ({ currency, item })),
  ) || [], [data])
  const largeChanges = useMemo(() => allItems.filter(({ item }) => {
    const draft = drafts[item.id]
    const baseline = original[item.id]
    const threshold = Number(settings.big_change_warning_percent || 3)
    return draft && baseline && Math.max(percentChange(baseline.buy, draft.buy), percentChange(baseline.sell, draft.sell)) > threshold
  }), [allItems, drafts, original, settings.big_change_warning_percent])
  const filteredBranches = data?.branches.filter((branch) =>
    `${branch.name} ${branch.state}`.toLowerCase().includes(branchQuery.trim().toLowerCase()),
  ) || []

  function updateDraft(itemId: string, key: keyof Draft, value: string | boolean) {
    setDrafts((current) => ({ ...current, [itemId]: { ...current[itemId], [key]: value } }))
  }

  function changeRateMode(nextBaseMode: boolean) {
    setBaseMode(nextBaseMode)
    if (!data) return
    const next: Record<string, Draft> = {}
    for (const currency of data.currencies) {
      for (const item of currency.items) {
        next[item.id] = {
          buy: nextBaseMode ? item.baseBuy : item.buy,
          sell: nextBaseMode ? item.baseSell : item.sell,
          enabled: item.enabled,
        }
      }
    }
    setOriginal(next)
    setDrafts(next)
  }

  function nextCell(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' && event.key !== 'Tab') return
    const inputs = Array.from(event.currentTarget.closest('tbody')?.querySelectorAll<HTMLInputElement>('input[data-rate-cell="true"]') || [])
    const currentIndex = inputs.indexOf(event.currentTarget)
    const backwards = event.key === 'Enter' && event.shiftKey || event.key === 'Tab' && event.shiftKey
    const next = inputs[currentIndex + (backwards ? -1 : 1)]
    if (!next) return
    event.preventDefault()
    next.focus()
    next.select()
  }

  function pasteGrid(event: ClipboardEvent<HTMLTableSectionElement>) {
    const text = event.clipboardData.getData('text/plain')
    if (!/[\t\n]/.test(text)) return
    const target = event.target
    if (!(target instanceof HTMLInputElement)) return
    const rowIndex = Number(target.dataset.rowIndex)
    const columnIndex = Number(target.dataset.columnIndex)
    if (!Number.isInteger(rowIndex) || !Number.isInteger(columnIndex)) return
    event.preventDefault()
    const visibleItems = allItems.filter(({ currency, item }) => itemForms[item.id]?.active && currency.active)
    const rows = text.trimEnd().split(/\r?\n/).map((line) => line.split('\t'))
    setDrafts((current) => {
      const next = { ...current }
      rows.forEach((values, offset) => {
        const selected = visibleItems[rowIndex + offset]
        if (!selected) return
        const existing = next[selected.item.id] || { buy: '', sell: '', enabled: false }
        const buy = columnIndex === 0 ? values[0] ?? existing.buy : existing.buy
        const sell = columnIndex === 0 ? values[1] ?? existing.sell : values[0] ?? existing.sell
        next[selected.item.id] = { ...existing, buy, sell }
      })
      return next
    })
  }

  async function saveRates(useBaseRates = baseMode) {
    if (!data || !branchId) return
    let invalidLabel = ''
    const entries = allItems.flatMap(({ currency, item }) => {
      const draft = drafts[item.id]
      if (!draft || !currency.active) return []
      const baseline = original[item.id]
      const changed = !baseline || draft.buy !== baseline.buy || draft.sell !== baseline.sell || draft.enabled !== baseline.enabled
      if (!changed) return []
      if (!/^\d+(?:\.\d{1,6})?$/.test(draft.buy) || !/^\d+(?:\.\d{1,6})?$/.test(draft.sell) ||
        Number(draft.buy) <= 0 || Number(draft.sell) <= 0 || Number(draft.buy) > Number(draft.sell)) {
        invalidLabel = rateLabel(currency, item)
        return []
      }
      return [{ itemId: item.id, buy: draft.buy, sell: draft.sell, enabled: draft.enabled }]
    })
    if (invalidLabel) {
      setError(`Enter valid positive rates for ${invalidLabel}. Buy cannot be higher than sell.`)
      return
    }
    if (!entries.length) {
      setNotice('There are no rate changes to publish.')
      return
    }
    const summary = entries.map((entry) => {
      const item = allItems.find(({ item: candidate }) => candidate.id === entry.itemId)
      const old = original[entry.itemId]
      return `${item ? rateLabel(item.currency, item.item) : entry.itemId}: ${old?.buy || '—'} / ${old?.sell || '—'} → ${entry.buy} / ${entry.sell}`
    }).join('\n')
    if (!window.confirm(`Publish these rates now for ${targetBranches.length > 0 && !useBaseRates ? targetBranches.length : 1} branch(es)?\n\n${summary}`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await request('/api/admin/rates', {
        method: 'POST',
        body: JSON.stringify({
          action: useBaseRates ? 'save-base-rates' : 'save-branch-rates',
          branchId,
          branchIds: !useBaseRates && targetBranches.length ? targetBranches : undefined,
          entries: entries.map(({ itemId, buy, sell, enabled }) => ({ itemId, buy, sell, enabled: useBaseRates ? true : enabled })),
          confirmedBigChange: confirmLargeChange,
        }),
      })
      setNotice('Rates published immediately. The change is recorded in history.')
      setConfirmLargeChange(false)
      setTargetBranches([])
      await loadData(branchId)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to publish rates')
    } finally { setBusy(false) }
  }

  async function postAction(action: string, body: Record<string, unknown>, success: string): Promise<boolean> {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await request('/api/admin/rates', { method: 'POST', body: JSON.stringify({ action, ...body }) })
      setNotice(success)
      if (branchId) await loadData(branchId)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save rate configuration')
      return false
    } finally { setBusy(false) }
  }

  async function previewCsv() {
    setBusy(true)
    setError('')
    setNotice('')
    setCsvResult(null)
    setCsvPreview(null)
    try {
      setCsvPreview(await request<CsvPreview>('/api/admin/rates', { method: 'POST', body: JSON.stringify({ action: 'import-preview', csv, fileName: csvFileName }) }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to preview CSV')
    } finally { setBusy(false) }
  }

  function exportCsv(format: 'current' | 'all' | 'template') {
    if (format === 'current' && !branchId) return
    const query = new URLSearchParams({ format })
    if (format === 'current' || format === 'template') query.set('branch_id', branchId)
    window.location.assign(`/api/admin/rates?${query}`)
  }

  async function importFile(file: File | undefined) {
    if (!file) return
    setCsvPreview(null)
    setCsvResult(null)
    setImportWarningConfirmed(false)
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a .csv file.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('CSV file exceeds the 2 MB limit.')
      return
    }
    try {
      setCsv(await file.text())
      setCsvFileName(file.name)
      setCsvPreview(null)
      setCsvResult(null)
      setImportWarningConfirmed(false)
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to read CSV file')
    }
  }

  function downloadErrorReport() {
    if (!csvPreview?.errors.length) return
    const escape = (value: string) => {
      const safe = /^[=+\-@]/.test(value) ? `'${value}` : value
      return /[",\r\n;]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
    }
    const content = [
      'row,message',
      ...csvPreview.errors.map((entry) => `${entry.row},${escape(entry.message)}`),
    ].join('\r\n')
    const objectUrl = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = 'rates-import-errors.csv'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }

  async function applyCsv() {
    if (!csvPreview?.canApply) return
    const changed = csvPreview.rows.filter((row) => row.status === 'Changed')
    if (changed.some((row) => row.warning) && !importWarningConfirmed) return
    const branchCount = new Set(changed.map((row) => row.branchId)).size
    if (!window.confirm(`Apply ${changed.length} rate changes at ${branchCount} branches from ${csvPreview.fileName}?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await request<{ updated: number; branchCount: number; batchId: string; fileName: string }>(
        '/api/admin/rates',
        { method: 'POST', body: JSON.stringify({ action: 'save-import', csv, fileName: csvFileName, confirmedBigChange: importWarningConfirmed }) },
      )
      setCsvResult(result)
      setNotice(`${result.updated} rates updated at ${result.branchCount} branches.`)
      setCsvPreview(null)
      setImportWarningConfirmed(false)
      setTargetBranches([])
      try {
        await loadData(branchId)
      } catch (caught) {
        setError(`CSV rates were applied, but the selected branch could not be refreshed: ${caught instanceof Error ? caught.message : 'refresh failed'}`)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to apply CSV rates')
    } finally { setBusy(false) }
  }

  async function loadGrid() {
    setBusy(true)
    setError('')
    try {
      const result = await request<{ branches: typeof gridRows }>('/api/admin/rates?grid=1')
      setGridRows(result.branches)
      setShowGrid((current) => !current)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load branch grid')
    } finally { setBusy(false) }
  }

  async function loadHistory() {
    const query = new URLSearchParams({ history: '1' })
    if (historyBranch) query.set('branch_id', historyBranch)
    if (historyCurrency) query.set('currency', historyCurrency)
    try {
      setHistory(await request<HistoryRow[]>(`/api/admin/rates?${query}`))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to refresh history')
    }
  }

  async function saveCurrency(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const saved = await postAction('save-currency', {
      ...currencyForm,
      quoteUnit: Number(currencyForm.quoteUnit),
      decimals: Number(currencyForm.decimals),
      displayOrder: Number(currencyForm.displayOrder),
    }, 'Currency settings saved.')
    if (saved) setEditingCurrency('')
  }

  async function saveItem(currencyCode: string, itemId: string | undefined, values: { tierLabel: string; denominations: string; displayOrder: string; active: boolean }) {
    await postAction('save-item', {
      id: itemId,
      currencyCode,
      ...values,
      displayOrder: Number(values.displayOrder),
    }, 'Note size saved. It is off at every branch until enabled.')
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await postAction('save-settings', { settings }, 'Rate settings saved.')
  }

  async function rollback(batchId: string) {
    if (!window.confirm('Roll back this batch? A new history batch will be written; existing history is retained.')) return
    await postAction('rollback-batch', { batchId, confirmedBigChange: confirmRollbackChange }, 'Rollback applied as a new history batch.')
    await loadHistory()
  }

  return <section className={styles.panel}>
    <div className={styles.panelHead}>
      <p className={styles.kicker}>Branch rates</p>
      <h2>Manage published exchange rates</h2>
      <p>Changes publish immediately and are recorded in rate history.</p>
    </div>
    {notice && <div className={styles.success}><Check size={17} /> {notice}</div>}
    {csvResult && <div className="mb-4 text-sm"><button type="button" className="underline" onClick={() => setTab('history')}>View batch in History</button><span className="ml-2 text-slate2">{csvResult.fileName} · {csvResult.batchId}</span></div>}
    {error && <div className={styles.error} role="alert"><X size={17} /><span>{error}</span></div>}

    {data && !canManage && data.branches.length === 0
      ? <p className="my-5 rounded-lg bg-cloud p-4 text-sm text-slate2">No branch rate access is assigned to this account.</p>
      : <div className={styles.contentTabs} role="tablist" aria-label="Rate management">
        {tabLabels.map((entry) => <button key={entry.id} role="tab" aria-selected={tab === entry.id} className={tab === entry.id ? styles.tabActive : ''} onClick={() => setTab(entry.id)}>{entry.title}</button>)}
      </div>}

    {tab === 'editor' && data && (canManage || data.branches.length > 0) && <>
      <div className={styles.pagePicker}>
        <div><p className={styles.kicker}>Select location</p><h2>Choose branch or agent</h2><span>Rates are saved directly for this location.</span></div>
        <label>Search locations<input value={branchQuery} onChange={(event) => setBranchQuery(event.target.value)} placeholder="Search name or state" /></label>
        <label>Branch<select value={branchId} onChange={(event) => setBranchId(event.target.value)}>{filteredBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.state}</option>)}</select></label>
        {canManage && <button type="button" onClick={() => void loadGrid()} disabled={busy}><Grid2X2 size={16} /> {showGrid ? 'Hide grid' : 'Grid view'}</button>}
      </div>

      {showGrid && <div className="my-5 overflow-x-auto rounded-lg border border-line">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-cloud"><tr><th className="p-3">Branch</th><th className="p-3">State</th><th className="p-3">Rates by currency and note size</th></tr></thead>
          <tbody>{gridRows.map((branch) => <tr key={branch.id} className="border-t border-line"><td className="p-3 font-semibold">{branch.name}</td><td className="p-3">{branch.state}</td><td className="p-3">{branch.rates.map((rate, index) => <span key={`${rate.code}:${rate.tierLabel}:${index}`} className="mr-3 inline-block">{rate.code}{rate.tierLabel ? ` ${rate.tierLabel}` : ''}: {rate.enabled ? 'On' : 'Off'} · {rate.buy || '—'} / {rate.sell || '—'}</span>)}</td></tr>)}</tbody>
        </table>
      </div>}

      <div className="my-5 flex flex-wrap items-end gap-3">
        {canManage && <label className="flex items-center gap-2"><input type="checkbox" checked={baseMode} onChange={(event) => changeRateMode(event.target.checked)} /> Edit base rates for branches without overrides</label>}
        {canManage && <label>{settings.buy_label} adjustment<input className="ml-2 w-28 rounded border px-2 py-1" value={adjustment.buyOffset} onChange={(event) => setAdjustment((current) => ({ ...current, buyOffset: event.target.value }))} /></label>}
        {canManage && <label>{settings.sell_label} adjustment<input className="ml-2 w-28 rounded border px-2 py-1" value={adjustment.sellOffset} onChange={(event) => setAdjustment((current) => ({ ...current, sellOffset: event.target.value }))} /></label>}
        {canManage && <button type="button" onClick={() => void postAction('set-branch-adjustment', { branchId, ...adjustment, confirmedBigChange: confirmLargeChange }, 'Branch adjustment saved.')} disabled={!branchId || busy}>Save adjustment</button>}
      </div>

      {canManage && data.branches.length > 1 && <div className="mb-5 grid gap-3 rounded-lg bg-cloud p-4 md:grid-cols-3">
        <label>Copy rates from<select className="mt-1 w-full" value={copySource} onChange={(event) => setCopySource(event.target.value)}><option value="">Select source branch</option>{data.branches.filter((branch) => branch.id !== branchId).map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.state}</option>)}</select></label>
        <label>Apply current rates to selected branches<select className="mt-1 min-h-24 w-full" multiple value={targetBranches} onChange={(event) => setTargetBranches(Array.from(event.currentTarget.selectedOptions, (option) => option.value))}>{data.branches.filter((branch) => branch.id !== branchId).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <div className="flex flex-col justify-end gap-2"><button type="button" onClick={() => void postAction('copy-branch-rates', { sourceBranchId: copySource, targetBranchIds: targetBranches, confirmedBigChange: confirmLargeChange }, 'Rates copied to selected branches.')} disabled={!copySource || !targetBranches.length || busy}>Copy source rates</button></div>
      </div>}

      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-navy text-white"><tr><th className="p-3">Currency</th><th className="p-3">Note size</th><th className="p-3">{settings.buy_label}</th><th className="p-3">{settings.sell_label}</th><th className="p-3">Previous</th><th className="p-3">Change</th><th className="p-3">On at this branch</th></tr></thead>
          <tbody onPaste={pasteGrid}>
            {allItems.filter(({ currency, item }) => currency.active && item.active).map(({ currency, item }, rowIndex) => {
              const draft = drafts[item.id] || { buy: '', sell: '', enabled: false }
              const threshold = Number(settings.big_change_warning_percent || 3)
              const baseline = original[item.id]
              const change = Math.max(percentChange(baseline?.buy || item.buy, draft.buy), percentChange(baseline?.sell || item.sell, draft.sell))
              return <tr key={item.id} className="border-t border-line">
                <td className="p-3 font-semibold">{currency.code} · {currency.name}</td>
                <td className="p-3">{item.tierLabel || '—'}{item.denominations ? ` · ${item.denominations}` : ''}</td>
                <td className="p-2"><input data-rate-cell="true" data-row-index={rowIndex} data-column-index={0} aria-label={`${currency.code} ${item.tierLabel} ${settings.buy_label}`} className="w-28 rounded border px-2 py-1.5" inputMode="decimal" value={draft.buy} onChange={(event) => updateDraft(item.id, 'buy', event.target.value)} onKeyDown={nextCell} /></td>
                <td className="p-2"><input data-rate-cell="true" data-row-index={rowIndex} data-column-index={1} aria-label={`${currency.code} ${item.tierLabel} ${settings.sell_label}`} className="w-28 rounded border px-2 py-1.5" inputMode="decimal" value={draft.sell} onChange={(event) => updateDraft(item.id, 'sell', event.target.value)} onKeyDown={nextCell} /></td>
                <td className="p-3 text-xs text-slate2">{item.previousBuy || '—'} / {item.previousSell || '—'}</td>
                <td className="p-3"><span className={`rounded px-2 py-1 text-xs font-semibold ${change > threshold ? 'bg-red-100 text-red-700' : change > 0 ? 'bg-green-100 text-green-700' : 'bg-cloud text-slate2'}`}>{change ? `${change.toFixed(2)}%` : '—'}</span></td>
                <td className="p-3"><input type="checkbox" aria-label={`Enable ${currency.code} ${item.tierLabel} at this branch`} checked={draft.enabled} disabled={baseMode || !draft.buy || !draft.sell} onChange={(event) => updateDraft(item.id, 'enabled', event.target.checked)} /></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      {(largeChanges.length > 0 || canManage) && <label className="mt-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" checked={confirmLargeChange} onChange={(event) => setConfirmLargeChange(event.target.checked)} /><span>Confirm changes above {settings.big_change_warning_percent}%{largeChanges.length > 0 ? ` for ${largeChanges.map(({ currency, item }) => rateLabel(currency, item)).join(', ')}` : ' for any rate operation in this section'}.</span></label>}
      {canManage && <div className="mt-4 flex justify-end"><button type="button" className={styles.approveButton} onClick={() => void saveRates()} disabled={busy || !branchId}><Save size={16} /> Publish now</button></div>}
      {!canManage && <div className="mt-4 flex justify-end"><button type="button" className={styles.approveButton} onClick={() => void saveRates(false)} disabled={busy || !branchId}><Save size={16} /> Publish now</button></div>}
      {canManage && baseMode && <div className="mt-3 flex justify-end"><button type="button" className={styles.approveButton} onClick={() => void saveRates(true)} disabled={busy || !branchId}>Save base rates across branches</button></div>}
    </>}

    {tab === 'import' && data && (canManage || data.branches.length > 0) && <div className="grid gap-6 py-5 lg:grid-cols-2">
      <section>
        <h3 className="mb-2 text-lg font-bold">Import / export rates</h3>
        <p className="mb-3 text-sm text-slate2">Download current rates, change only the buy and sell columns, save as CSV UTF-8, and upload it.</p>
        <label className="mb-3 block text-sm font-semibold">Upload CSV file<input className="mt-1 block w-full rounded border border-line p-2" type="file" accept=".csv,text/csv" onChange={(event) => void importFile(event.currentTarget.files?.[0])} /></label>
        <label className="mb-2 block text-sm font-semibold" htmlFor="rates-csv-data">Or paste copied spreadsheet cells (including tab-separated cells)</label>
        <textarea id="rates-csv-data" className="min-h-64 w-full rounded-lg border border-line p-3 font-mono text-xs" value={csv} onChange={(event) => { setCsv(event.target.value); setCsvPreview(null); setCsvResult(null); setImportWarningConfirmed(false) }} aria-label="CSV or pasted spreadsheet data" />
        <p className="mt-1 text-xs text-slate2">File: {csvFileName}. Maximum 2 MB and 5,000 data rows. UTF-8 with or without BOM; comma, semicolon, or pasted tabs are supported.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void previewCsv()} disabled={busy}><Upload size={16} /> Preview changes</button>
          <button type="button" onClick={() => exportCsv('current')} disabled={!branchId || busy}><Download size={16} /> Download current rates</button>
          {canManage && <button type="button" onClick={() => exportCsv('all')} disabled={busy}><Download size={16} /> Download all branches</button>}
          <button type="button" onClick={() => exportCsv('template')} disabled={busy}><Download size={16} /> Download blank template</button>
        </div>
        {csvPreview && <>
          <p className="mt-4 rounded-lg bg-cloud p-3 text-sm font-semibold" role="status">{csvPreview.summary.changed} changed, {csvPreview.summary.unchanged} unchanged, {csvPreview.summary.errors} errors.</p>
          {csvPreview.errors.length > 0 && <button type="button" className="mt-2" onClick={downloadErrorReport}><Download size={16} /> Download error report</button>}
          {csvPreview.rows.length > 0 && <div className="mt-3 max-h-[34rem] overflow-auto rounded-lg border border-line">
            <table className="min-w-full text-left text-xs">
              <thead className="sticky top-0 bg-navy text-white"><tr><th className="p-2">Row</th><th className="p-2">Location</th><th className="p-2">Currency / note size</th><th className="p-2">Status</th><th className="p-2">Old buy / sell</th><th className="p-2">New buy / sell</th><th className="p-2">Change</th><th className="p-2">Message</th></tr></thead>
              <tbody>{csvPreview.rows.map((row) => <tr key={row.row} className="border-t border-line align-top">
                <td className="p-2">{row.row}</td>
                <td className="p-2">{row.branchName || row.branchId || '—'}</td>
                <td className="p-2">{row.currency}{row.tierLabel ? ` · ${row.tierLabel}` : ''}</td>
                <td className={`p-2 font-semibold ${row.status === 'Error' ? 'text-red-700' : row.status === 'Changed' ? 'text-amber-700' : 'text-green-700'}`}>{row.status}</td>
                <td className="p-2">{row.oldBuy || '—'} / {row.oldSell || '—'}</td>
                <td className="p-2">{row.newBuy || '—'} / {row.newSell || '—'}{row.newEnabled !== null ? ` · ${row.newEnabled ? 'On' : 'Off'}` : ''}</td>
                <td className="p-2">{row.percentChange === null
                  ? '—'
                  : <span className={`inline-flex rounded-full px-2 py-1 font-semibold ${row.warning ? 'bg-red-100 text-red-700' : row.percentChange > 0 ? 'bg-green-100 text-green-700' : 'bg-cloud text-slate2'}`}>
                    {row.percentChange.toFixed(2)}%
                  </span>}
                  {row.warning && <span className="mt-1 block text-red-700">Above {settings.big_change_warning_percent}%</span>}
                </td>
                <td className="p-2 text-red-700">{row.message}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          {csvPreview.rows.some((row) => row.warning) && <label className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" checked={importWarningConfirmed} onChange={(event) => setImportWarningConfirmed(event.target.checked)} /> Confirm rate changes above {settings.big_change_warning_percent}%.</label>}
          <button type="button" className={`${styles.approveButton} mt-3`} onClick={() => void applyCsv()} disabled={busy || !csvPreview.canApply || (csvPreview.rows.some((row) => row.warning) && !importWarningConfirmed)}><Save size={16} /> Apply {csvPreview.summary.changed} changes</button>
        </>}
        <details className="mt-5 rounded-lg border border-line p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Manual import checks</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate2">
            <li>Wrong columns and an empty file show errors and cannot be applied.</li>
            <li>A semicolon-separated CSV previews successfully.</li>
            <li>An unknown currency and duplicate branch/currency/note-size rows are errors.</li>
            <li>A Website Editor assigned Branch A cannot preview or apply Branch B rows.</li>
            <li>Apply a CSV batch, open History, then roll back that batch.</li>
          </ul>
        </details>
      </section>
      <section>
        <h3 className="mb-2 text-lg font-bold">Spreadsheet columns</h3>
        <p className="mb-3 text-sm text-slate2">Keep these columns in the CSV: branch_id, branch_name, currency, tier_label, buy, sell, enabled. The branch ID takes precedence; when it is empty, the branch name must match exactly (case-insensitive).</p>
        <p className="text-sm text-slate2">The preview checks all rows before saving. If any row has an error, no changes can be applied.</p>
      </section>
    </div>}

    {tab === 'setup' && data && (canManage || data.branches.length > 0) && <>
      {!canManage ? <p className="py-5 text-sm text-slate2">Currency and rate settings are available to Administrators.</p> : <>
        <form className="my-5 grid gap-3 rounded-lg bg-cloud p-4 md:grid-cols-4" onSubmit={(event) => void saveCurrency(event)}>
          <label>Code<input value={currencyForm.code} readOnly={Boolean(editingCurrency)} onChange={(event) => setCurrencyForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))} required maxLength={3} /></label>
          <label>Name<input value={currencyForm.name} onChange={(event) => setCurrencyForm((current) => ({ ...current, name: event.target.value }))} required /></label>
          <label>Flag country code<input value={currencyForm.countryCode} onChange={(event) => setCurrencyForm((current) => ({ ...current, countryCode: event.target.value.toUpperCase() }))} required maxLength={2} /></label>
          <label>Quote unit<select value={currencyForm.quoteUnit} onChange={(event) => setCurrencyForm((current) => ({ ...current, quoteUnit: event.target.value }))}>{[1, 100, 1000, 1000000].map((unit) => <option key={unit}>{unit}</option>)}</select></label>
          <label>Display decimals<input type="number" value={currencyForm.decimals} onChange={(event) => setCurrencyForm((current) => ({ ...current, decimals: event.target.value }))} /></label>
          <label>Order<input type="number" value={currencyForm.displayOrder} onChange={(event) => setCurrencyForm((current) => ({ ...current, displayOrder: event.target.value }))} /></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={currencyForm.active} onChange={(event) => setCurrencyForm((current) => ({ ...current, active: event.target.checked }))} /> Active</label>
          <div className="flex gap-2"><button type="submit" className={styles.primaryButton} disabled={busy}><Plus size={16} /> {editingCurrency ? 'Save currency' : 'Add currency'}</button>{editingCurrency && <button type="button" onClick={() => { setEditingCurrency(''); setCurrencyForm({ code: '', name: '', countryCode: '', quoteUnit: '1', decimals: '4', displayOrder: '0', active: true }) }}>Cancel</button>}</div>
        </form>

        <div className="space-y-4">
          {data.currencies.map((currency) => <section key={currency.code} className="rounded-lg border border-line p-4">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-bold">{currency.code} · {currency.name}</h3><p className="text-xs text-slate2">Live row preview: {currency.quoteUnit} {currency.code}</p></div>
              <div className="flex gap-2">
                <button type="button" onClick={() => {
                  setCurrencyForm({ code: currency.code, name: currency.name, countryCode: currency.countryCode, quoteUnit: String(currency.quoteUnit), decimals: String(currency.decimals), displayOrder: String(currency.displayOrder), active: currency.active })
                  setEditingCurrency(currency.code)
                }}>Edit currency</button>
              </div>
            </header>
            <div className="space-y-3">
              {currency.items.map((item) => {
                const form = itemForms[item.id] || { tierLabel: item.tierLabel, denominations: item.denominations, displayOrder: String(item.displayOrder), active: item.active }
                const hasHistory = data.currencyItems.some((entry) => entry.item_id === item.id && Number(entry.has_history) === 1)
                return <div key={item.id} className="grid gap-2 rounded bg-cloud p-3 md:grid-cols-[1fr_1.5fr_100px_100px_auto]">
                  <label>Note size label<input value={form.tierLabel} disabled={hasHistory} onChange={(event) => setItemForms((current) => ({ ...current, [item.id]: { ...form, tierLabel: event.target.value } }))} /></label>
                  <label>Denominations<input value={form.denominations} disabled={hasHistory} onChange={(event) => setItemForms((current) => ({ ...current, [item.id]: { ...form, denominations: event.target.value } }))} /></label>
                  <label>Order<input type="number" value={form.displayOrder} disabled={hasHistory} onChange={(event) => setItemForms((current) => ({ ...current, [item.id]: { ...form, displayOrder: event.target.value } }))} /></label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={form.active} disabled={hasHistory && !form.active} onChange={(event) => setItemForms((current) => ({ ...current, [item.id]: { ...form, active: event.target.checked } }))} /> Active</label>
                  <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void saveItem(currency.code, item.id, form)} disabled={busy || (hasHistory && form.active)}>Save</button><button type="button" onClick={() => void postAction('enable-item-all-branches', { itemId: item.id }, `${rateLabel(currency, item)} switched on for all branches.`)} disabled={busy || !form.active}>Switch on everywhere</button></div>
                  <p className="md:col-span-5 text-xs text-slate2">Public row preview: {currency.quoteUnit} {currency.code}{form.tierLabel ? ` ${form.tierLabel}` : ''}{form.denominations ? ` / ${currency.name} (${form.denominations})` : ` / ${currency.name}`}{hasHistory ? ' · Historical item: only switch-off is allowed.' : ''}</p>
                </div>
              })}
              <div className="grid gap-2 rounded border border-dashed p-3 md:grid-cols-[1fr_1.5fr_auto_auto]">
                <label>New note size label<input value={newItems[currency.code]?.tierLabel || ''} onChange={(event) => setNewItems((current) => ({ ...current, [currency.code]: { ...current[currency.code], tierLabel: event.target.value, denominations: current[currency.code]?.denominations || '' } }))} /></label>
                <label>Denominations<input value={newItems[currency.code]?.denominations || ''} onChange={(event) => setNewItems((current) => ({ ...current, [currency.code]: { ...current[currency.code], tierLabel: current[currency.code]?.tierLabel || '', denominations: event.target.value } }))} /></label>
                <p className="self-end text-xs text-slate2">New items start off at all branches.</p>
                <button type="button" onClick={() => {
                  const form = newItems[currency.code] || { tierLabel: '', denominations: '' }
                  void saveItem(currency.code, undefined, { ...form, displayOrder: String(currency.items.length * 10), active: true })
                }} disabled={busy}><Plus size={15} /> Add note size</button>
              </div>
            </div>
          </section>)}
        </div>

        <form className="mt-6 grid gap-3 rounded-lg border border-line p-4 md:grid-cols-2" onSubmit={(event) => void saveSettings(event)}>
          <h3 className="md:col-span-2 text-lg font-bold">Rate display and validation settings</h3>
          {[
            ['big_change_warning_percent', 'Big change warning (%)'],
            ['stale_after_hours', 'Stale after (hours)'],
            ['default_branch_id', 'Default branch ID'],
            ['buy_label', 'Buy column label'],
            ['sell_label', 'Sell column label'],
            ['helper_text', 'Buy/sell helper text'],
            ['branch_helper_text', 'Branch helper text'],
            ['disclaimer_text', 'Disclaimer text'],
          ].map(([key, label]) => <label key={key}>{label}<input value={settings[key] || ''} onChange={(event) => setSettings((current) => ({ ...current, [key]: event.target.value }))} /></label>)}
          <button type="submit" className={styles.primaryButton} disabled={busy}><Save size={16} /> Save rate settings</button>
        </form>
      </>}
    </>}

    {tab === 'history' && data && (canManage || data.branches.length > 0) && <>
      <div className="my-5 flex flex-wrap items-end gap-3">
        <label>Branch filter<select value={historyBranch} onChange={(event) => setHistoryBranch(event.target.value)}><option value="">All available branches</option>{data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <label>Currency filter<select value={historyCurrency} onChange={(event) => setHistoryCurrency(event.target.value)}><option value="">All currencies</option>{data.currencies.map((currency) => <option key={currency.code}>{currency.code}</option>)}</select></label>
        <button type="button" onClick={() => void loadHistory()}><RefreshCw size={15} /> Refresh history</button>
      </div>
      {canManage && <label className="mb-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" checked={confirmRollbackChange} onChange={(event) => setConfirmRollbackChange(event.target.checked)} /> Confirm if rolling back this batch changes a rate by more than {settings.big_change_warning_percent}%.</label>}
      <div className="space-y-2">
        {history.map((entry) => <article key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm">
          <div>
            <strong>{data.branches.find((branch) => branch.id === entry.branch_id)?.name || entry.branch_id} · {entry.currency_code}{entry.tier_label ? ` ${entry.tier_label}` : ''}</strong>
            <p className="text-slate2">{entry.old_buy || '—'} / {entry.old_sell || '—'} → {entry.new_buy || '—'} / {entry.new_sell || '—'}</p>
            <small className="text-slate2">{entry.changed_by_name} · {entry.changed_at} · {entry.source}{entry.file_name ? ` · ${entry.file_name}` : ''} · batch {entry.batch_id}</small>
          </div>
          {canManage && <button type="button" onClick={() => void rollback(entry.batch_id)}><History size={15} /> Rollback this batch</button>}
        </article>)}
        {history.length === 0 && <p className="rounded-lg bg-cloud p-4 text-sm text-slate2">No rate changes match these filters.</p>}
      </div>
    </>}
    {!data && <p className="py-6 text-sm text-slate2">Loading rate management…</p>}
    {busy && <p className="sr-only" role="status">Saving rates…</p>}
  </section>
}
