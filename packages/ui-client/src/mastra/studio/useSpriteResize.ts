/**
 * [INPUT]: Sprite 的 Shape 与写回函数、浮窗当前框与长出来的角（useSpriteMove 的 frame）、对话窗的 ref、视口宽高、sprite-place 的 dockRange / resizeWindow
 * [OUTPUT]: useSpriteResize：dockHandlers（停靠列左边分隔条：拖动、双击回布局默认、←/→ 每次 16px，←变宽）与 dockNow（aria 用的当前宽）；
 *           edgeHandlers(edge)（浮窗远边 x / y / 角 xy：拖动、双击回 420×560、方向键 16px）
 * [POS]: Sprite 的改大小层，与 useSpriteMove 并列（那边管位置与开合，这边只管宽高）。拖动中只写 DOM：停靠写 main 上的 --sprite-dock-w 并给 main 加 is-resizing（关掉列过渡、禁选字），
 *        浮窗直接写 left/top/width/height；松手才写 Shape 与 localStorage，所以拖动不触发 React 重渲染。停靠的范围在按下时量两列实际宽度（dockRange），
 *        显示时 studio.css 的 clamp 再夹一层，视口变窄不改存的值
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { DEFAULT_SHAPE, RESIZE_STEP, dockRange, resizeWindow, type Anchor, type Edge, type Rect, type Shape } from './sprite-place'

interface DockDrag { px: number; start: number; last: number; moved: boolean; min: number; max: number; host: HTMLElement }
interface EdgeDrag { edge: Edge; px: number; py: number; last: Rect }

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))

export function useSpriteResize(shape: Shape, commit: (patch: Partial<Shape>) => void, frame: Rect & { corner: { h: Anchor['h']; v: Anchor['v'] } }, winRef: RefObject<HTMLElement | null>, vw: number, vh: number) {
  const latest = useRef({ frame, vw, vh })
  latest.current = { frame, vw, vh }

  function measure() {
    const win = winRef.current, host = win?.parentElement, center = host?.querySelector<HTMLElement>('.studio-center')
    if (!win || !host || !center) return null
    const dock = win.getBoundingClientRect().width
    return { host, dock, ...dockRange(dock, center.getBoundingClientRect().width) }
  }
  const dockDrag = useRef<DockDrag | null>(null)
  function endDock() {
    const drag = dockDrag.current
    dockDrag.current = null
    if (!drag) return
    drag.host.classList.remove('is-resizing')
    if (drag.moved) commit({ dockW: drag.last })
  }
  const dockHandlers = {
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      if (event.button !== 0) return
      const box = measure()
      if (!box) return
      dockDrag.current = { px: event.clientX, start: Math.round(box.dock), last: Math.round(box.dock), moved: false, min: box.min, max: box.max, host: box.host }
      box.host.classList.add('is-resizing')
      event.currentTarget.setPointerCapture?.(event.pointerId)
      event.preventDefault()
    },
    onPointerMove(event: ReactPointerEvent<HTMLElement>) {
      const drag = dockDrag.current
      if (!drag) return
      drag.moved = true
      drag.last = Math.round(clamp(drag.start + drag.px - event.clientX, drag.min, drag.max))
      drag.host.style.setProperty('--sprite-dock-w', `${drag.last}px`)
    },
    onPointerUp: endDock,
    onPointerCancel: endDock,
    onDoubleClick() { commit({ dockW: null }) },
    onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
      const step = event.key === 'ArrowLeft' ? RESIZE_STEP : event.key === 'ArrowRight' ? -RESIZE_STEP : 0
      const box = step ? measure() : null
      if (!box) return
      event.preventDefault()
      commit({ dockW: Math.round(clamp(box.dock + step, box.min, box.max)) })
    },
  }
  const dockNow = shape.dockW ?? (vw <= 1100 ? 340 : 380)

  const edgeDrag = useRef<EdgeDrag | null>(null)
  function place(rect: Rect) {
    const win = winRef.current
    if (!win) return
    win.style.left = `${rect.x}px`; win.style.top = `${rect.y}px`; win.style.width = `${rect.w}px`; win.style.height = `${rect.h}px`
  }
  function endEdge() {
    const drag = edgeDrag.current
    edgeDrag.current = null
    const { frame } = latest.current
    if (drag && (drag.last.w !== frame.w || drag.last.h !== frame.h)) commit({ w: drag.last.w, h: drag.last.h })
  }
  const edgeHandlers = (edge: Edge) => ({
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      if (event.button !== 0) return
      edgeDrag.current = { edge, px: event.clientX, py: event.clientY, last: latest.current.frame }
      event.currentTarget.setPointerCapture?.(event.pointerId)
      event.preventDefault()
      event.stopPropagation()
    },
    onPointerMove(event: ReactPointerEvent<HTMLElement>) {
      const drag = edgeDrag.current
      if (!drag) return
      const { frame, vw, vh } = latest.current
      drag.last = resizeWindow(frame, frame.corner, drag.edge, event.clientX - drag.px, event.clientY - drag.py, vw, vh)
      place(drag.last)
    },
    onPointerUp: endEdge,
    onPointerCancel: endEdge,
    onDoubleClick() { commit({ w: DEFAULT_SHAPE.w, h: DEFAULT_SHAPE.h }) },
    onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
      const dx = edge === 'x' ? (event.key === 'ArrowRight' ? RESIZE_STEP : event.key === 'ArrowLeft' ? -RESIZE_STEP : 0) : 0
      const dy = edge === 'y' ? (event.key === 'ArrowDown' ? RESIZE_STEP : event.key === 'ArrowUp' ? -RESIZE_STEP : 0) : 0
      if (!dx && !dy) return
      event.preventDefault()
      const { frame, vw, vh } = latest.current, next = resizeWindow(frame, frame.corner, edge, dx, dy, vw, vh)
      commit({ w: next.w, h: next.h })
    },
  })

  return { dockHandlers, dockNow, edgeHandlers }
}
