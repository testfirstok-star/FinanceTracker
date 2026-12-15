import { useState } from 'react'
import { clearRecoveredRaw, getRecoveredRaw } from '../storage/db'
import { todayStr } from '../lib/format'
import { downloadText } from '../lib/download'

/**
 * Shown only if the saved data couldn't be read on start-up. That data was parked untouched
 * instead of being overwritten, so it can still be saved off the phone and recovered.
 */
export default function RecoveryBanner() {
  const [raw, setRaw] = useState(() => getRecoveredRaw())
  if (!raw) return null

  function handleDownload() {
    downloadText(raw!, `finance-tracker-damaged-data-${todayStr()}.json`)
  }

  function handleDismiss() {
    if (!confirm('Only dismiss this once you have downloaded the damaged data or restored a backup. Dismiss?')) return
    clearRecoveredRaw()
    setRaw(null)
  }

  return (
    <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm">
      <p className="font-semibold text-red-300">Your saved data couldn't be read</p>
      <p className="mt-1 text-muted">
        Nothing was deleted — it's been kept safe on this phone. Download it and send it to Claude to recover it, or tap
        Restore to load your latest backup.
      </p>
      <div className="mt-3 flex gap-2">
        <button onClick={handleDownload} className="rounded-full border border-red-400/50 px-3 py-1.5 font-medium text-red-200">
          Download damaged data
        </button>
        <button onClick={handleDismiss} className="rounded-full border border-line px-3 py-1.5 font-medium text-muted">
          Dismiss
        </button>
      </div>
    </div>
  )
}
