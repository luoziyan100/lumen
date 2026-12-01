/**
 * [INPUT]: React's useLayoutEffect and useState; Sprite's SpriteBox (the figure's viewport box that StudioApp keeps from onFigure, null when docked)
 * [OUTPUT]: spritePadding(view, figure), useSpriteRoom(element, figure) → { start, end } inline padding, SPRITE_AIR, MIN_ROOM
 * [POS]: the one rule that keeps a centre view's content out from under the floating sprite. Reading pads its scroller with it, the Visuals view its column, so
 *        both views give way the same: on the side of the view the figure's centre sits, as wide as the figure reaches in plus SPRITE_AIR, never leaving less than
 *        MIN_ROOM (360px) for the content; at that floor the figure may overlap. Re-measured when the figure moves and when the view resizes (panes, window);
 *        the padding is a style only, so nothing inside remounts
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { useLayoutEffect, useState } from 'react'
import type { SpriteBox } from './Sprite'

export const SPRITE_AIR = 12, MIN_ROOM = 360

export function spritePadding(view: DOMRect, figure: SpriteBox | null): { start: number; end: number } {
  if (!figure || figure.bottom <= view.top || figure.top >= view.bottom || figure.right <= view.left || figure.left >= view.right) return { start: 0, end: 0 }
  const room = Math.max(0, view.width - MIN_ROOM)
  return (figure.left + figure.right) / 2 >= (view.left + view.right) / 2
    ? { start: 0, end: Math.min(room, Math.ceil(view.right - figure.left + SPRITE_AIR)) }
    : { start: Math.min(room, Math.ceil(figure.right - view.left + SPRITE_AIR)), end: 0 }
}

export function useSpriteRoom(element: HTMLElement | null, figure: SpriteBox | null): { start: number; end: number } {
  const [pad, setPad] = useState({ start: 0, end: 0 })
  useLayoutEffect(() => {
    if (!element) return
    const measure = () => {
      const next = spritePadding(element.getBoundingClientRect(), figure)
      setPad(previous => previous.start === next.start && previous.end === next.end ? previous : next)
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(element)
    return () => resize.disconnect()
  }, [element, figure?.left, figure?.top, figure?.right, figure?.bottom])
  return pad
}
