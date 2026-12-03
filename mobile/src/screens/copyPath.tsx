import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useOverlay } from '../app/browserHistory'
import { Toast, useToast } from './Toast'

/** The phone's clipboard. No clipboard at all (an old browser) throws here, and that is a "no" as well. */
const clipboard = (text: string) => navigator.clipboard.writeText(text)

export type CopyKind = 'path' | 'link'

/**
 * "Copy path" / "Copy link", the ONE way for every place that copies (the ID chip, the explore sheet's ⋯, the page's ⋯,
 * the folder's hold menu). The clipboard takes it: the app's one toast (`Toast`) says "Copied: <path>" for paths or
 * "Copied link" for links. The clipboard says no: the value shows selected in a small dialog, to copy by hand.
 * `copyPath` / `copyLink` say whether the clipboard took it. `layer` is the toast and the dialog: draw it once, where the caller is.
 */
export function useCopyPath(copy: (text: string) => Promise<void> = clipboard): {
  copyPath(path: string, kind?: CopyKind): Promise<boolean>
  copyLink(link: string): Promise<boolean>
  layer: ReactNode
} {
  const [said, say] = useToast()
  const [byHand, setByHand] = useState<{ text: string; kind: CopyKind } | null>(null)
  const field = useRef<HTMLInputElement>(null)
  // The by-hand dialog is an overlay of the app's one stack: a Back closes it, and the screen stays.
  useOverlay(byHand !== null, () => setByHand(null))
  useEffect(() => {
    if (byHand !== null) field.current?.select()
  }, [byHand])
  const copyPath = useCallback(
    async (text: string, kind: CopyKind = 'path') => {
      try {
        await copy(text)
        setByHand(null)
        say(kind === 'link' ? 'Copied link' : `Copied: ${text}`)
        return true
      } catch {
        // Sweep3 N-3: one message at a time: the dialog takes the place of an earlier copy's toast.
        say(null)
        setByHand({ text, kind })
        return false
      }
    },
    [copy, say],
  )
  const copyLink = useCallback((link: string) => copyPath(link, 'link'), [copyPath])
  const layer = (
    <>
      {said !== null && <Toast text={said} />}
      {byHand !== null && (
        <div className="copy-by-hand" role="dialog" aria-label={byHand.kind === 'link' ? 'Copy the link' : 'Copy the path'}>
          <label>
            {byHand.kind === 'link' ? 'The phone could not copy. Copy the link by hand:' : 'The phone could not copy. Copy the path by hand:'}
            <input ref={field} className="copy-by-hand__path" readOnly value={byHand.text} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <button type="button" className="btn" onClick={() => setByHand(null)}>
            Close
          </button>
        </div>
      )}
    </>
  )
  return { copyPath, copyLink, layer }
}
