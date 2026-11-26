/**
 * [INPUT]: localStorage, the reading list's ReadingSummary (with stepAt), a loaded Reading
 * [OUTPUT]: ReadingPlace, placeKey / loadPlace / savePlace (the last place per topic), landing (where opening the app or a topic puts the person, or null), landingBlock (the block to scroll to once that reading loaded, null for its top)
 * [POS]: H6's rules behind the Reading view, pure so each rule has a unit test. A place is the block at the top of the viewport, written once the scroll has rested a second;
 *        it lives on this device under the topic, in widget-params' try/catch style: storage that is full or blocked loses only the landing. Landing happens once per app open or topic switch,
 *        and never while the run's auto-focus (latestReadingWrite) is following a write: following wins
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import type { Reading, ReadingSummary } from '../data/client.ts'

export interface ReadingPlace { itemId: string; blockId: string; at: string }

const STORE = 'lumen:readingPlace.v1'

export const placeKey = (topicId: string) => `${STORE}:${topicId}`

export function loadPlace(topicId: string): ReadingPlace | null {
  let stored: unknown = null
  try { stored = JSON.parse(localStorage.getItem(placeKey(topicId)) ?? 'null') } catch { return null }
  if (!stored || typeof stored !== 'object') return null
  const { itemId, blockId, at } = stored as Record<string, unknown>
  return typeof itemId === 'string' && typeof blockId === 'string' && typeof at === 'string' ? { itemId, blockId, at } : null
}

export function savePlace(topicId: string, place: ReadingPlace) {
  try { localStorage.setItem(placeKey(topicId), JSON.stringify(place)) } catch { return }
}

export type Landing = { itemId: string; to: 'step' } | { itemId: string; to: 'block'; blockId: string }

export function landing(place: ReadingPlace | null, readings: readonly ReadingSummary[], following: boolean): Landing | null {
  if (following) return null
  const step = readings.filter(item => item.stepAt !== null).sort((a, b) => b.stepAt!.localeCompare(a.stepAt!))[0]
  if (step && (!place || step.stepAt! > place.at)) return { itemId: step.itemId, to: 'step' }
  if (place && readings.some(item => item.itemId === place.itemId)) return { itemId: place.itemId, to: 'block', blockId: place.blockId }
  return null
}

export function landingBlock(target: Landing, reading: Reading): string | null {
  const blockId = target.to === 'step' ? reading.step?.blockId : target.blockId
  return blockId && reading.sections.some(section => section.paragraphs.some(paragraph => paragraph.id === blockId)) ? blockId : null
}
