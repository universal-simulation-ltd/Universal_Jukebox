// The whole screen while the stored library is still being read at launch
// (`lib/boot.ts`): a turning record on the page's ground colour, no words to
// read. It only shows when the read is slow — a cold start of a phone app with
// a big library — where the welcome screen used to flash instead.

import LoadingRecord from './LoadingRecord'
import { useT } from '../i18n'

export default function BootRecord() {
  const t = useT()
  return (
    <div role="status" aria-label={t('common.loading')} className="fixed inset-0 flex items-center justify-center">
      {/* The disc is near-black: a faint edge so it still reads as a record on the dark ground. */}
      <LoadingRecord className="h-16 w-16 rounded-full ring-1 ring-white/15" />
    </div>
  )
}
