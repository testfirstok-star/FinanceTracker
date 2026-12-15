import { useRef, useState, type ChangeEvent } from 'react'
import { useData } from '../hooks/DataContext'
import { todayStr } from '../lib/format'
import { DownloadIcon, UploadIcon } from './icons'
import type { AppData } from '../types'
import { PRE_RESTORE_KEY } from '../storage/db'
import { downloadText } from '../lib/download'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000


function isAppDataShape(value: unknown): value is Partial<AppData> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export default function BackupRestoreControls() {
  const { data, replaceData, updateSettings } = useData()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [canUndo, setCanUndo] = useState(() => !!localStorage.getItem(PRE_RESTORE_KEY))

  const hasEntries = data.transactions.length > 0
  const last = data.settings.lastBackupAt
  const backupDue = hasEntries && (!last || Date.now() - last > WEEK_MS)

  function handleBackup() {
    downloadText(JSON.stringify(data, null, 2), `finance-tracker-backup-${todayStr()}.json`)
    updateSettings({ lastBackupAt: Date.now() })
  }

  function handleUndoRestore() {
    const raw = localStorage.getItem(PRE_RESTORE_KEY)
    if (!raw) return
    if (!confirm('Undo the last restore and go back to the data you had before it?')) return
    try {
      replaceData(JSON.parse(raw) as AppData)
      localStorage.removeItem(PRE_RESTORE_KEY)
      setCanUndo(false)
    } catch {
      alert("Couldn't undo — the saved copy is unreadable.")
    }
  }

  function handleRestoreClick() {
    fileInputRef.current?.click()
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      let parsed: unknown
      try {
        parsed = JSON.parse(String(reader.result))
      } catch {
        alert("Could not read that file — make sure it's a valid backup .json file.")
        return
      }
      if (!isAppDataShape(parsed) || !Array.isArray(parsed.categories) || !Array.isArray(parsed.transactions)) {
        alert("That file doesn't look like a valid Finance Tracker backup.")
        return
      }
      if (!confirm('This will replace all current data with the backup file. You can undo this afterwards. Continue?')) return
      try {
        localStorage.setItem(PRE_RESTORE_KEY, JSON.stringify(data))
        setCanUndo(true)
      } catch {
        if (!confirm("Couldn't keep an undo copy (storage is full). Restore anyway?")) return
      }
      replaceData(parsed as AppData)
    }
    reader.readAsText(file)
  }

  return (
    <div className="flex items-center gap-2">
      {canUndo && (
        <button
          onClick={handleUndoRestore}
          title="Go back to the data you had before the last restore"
          className="whitespace-nowrap rounded-full border border-line px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:border-gold/40 hover:text-text"
        >
          Undo
        </button>
      )}
      <button
        onClick={handleRestoreClick}
        title="Restore data from a backup file"
        className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:border-gold/40 hover:text-text"
      >
        <UploadIcon className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Restore</span>
      </button>
      <button
        onClick={handleBackup}
        title={backupDue ? 'Backup due — last one was over a week ago' : 'Download a backup of all your data'}
        className={`relative flex items-center whitespace-nowrap gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors hover:text-text ${
          backupDue ? 'border-gold/60 text-gold' : 'border-line text-muted hover:border-gold/40'
        }`}
      >
        <DownloadIcon className="h-3.5 w-3.5" />
        <span className={backupDue ? 'inline' : 'hidden sm:inline'}>{backupDue ? 'Backup due' : 'Backup'}</span>
      </button>
      <input ref={fileInputRef} type="file" accept="application/json,.json" className="hidden" onChange={handleFileChange} />
    </div>
  )
}
