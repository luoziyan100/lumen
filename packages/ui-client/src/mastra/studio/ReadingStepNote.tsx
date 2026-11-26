/**
 * [INPUT]: the reading's ReadingStep, components/icons' CloseIcon, i18n `studio.reading.step` (aria-labels only), Reading.tsx's open/dismiss callbacks
 * [OUTPUT]: StepNote: the half-step's slip — the unknown's words as one button that opens the AskWindow under its block, and a × that dismisses it; PinnedBlock: the wrapper that holds a block and its slip
 * [POS]: H5's slip beside the pinned block. It carries no label, icon caption or hint (doc/ui-design.md §2): the words are the AI's half-step, the × is the person's. reading.css puts it in the margin
 *        outside the 700px measure when the scroller is wide enough and under the block otherwise; the slip belongs to the material, not to the sprite
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import type { ReactNode } from 'react'
import { CloseIcon, ICON_SM } from '../../components/icons'
import { useT } from '../../i18n/index.ts'
import type { ReadingStep } from '../data/client.ts'

export function StepNote({ step, onOpen, onDismiss }: { step: ReadingStep; onOpen: (block: HTMLElement) => void; onDismiss: () => void }) {
  const S = useT().studio.reading.step
  return <aside className="reading-step" data-step-block={step.blockId}>
    <button type="button" className="reading-step-open" aria-label={S.open} onClick={event => onOpen(event.currentTarget.closest('.reading-pinned') as HTMLElement)}>{step.unknown}</button>
    <button type="button" className="icon-btn reading-step-dismiss" aria-label={S.dismiss} onClick={onDismiss}><CloseIcon size={ICON_SM} /></button>
  </aside>
}

export function PinnedBlock({ children, note }: { children: ReactNode; note: ReactNode }) {
  return <div className="reading-pinned">{children}{note}</div>
}
