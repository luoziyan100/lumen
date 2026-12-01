/**
 * [INPUT]: the times (Date.now()) at which the window's main renderer died, in order
 * [OUTPUT]: CRASH_COOLDOWN_MS, crashAction(crashes) — 'reload' when this death is the first one in a while, 'ask' when another came within the cooldown
 * [POS]: the shell's answer to its own page dying (main.ts). Subframes (widgets, visuals) die alone; the main renderer's death leaves a blank window, so the page is loaded again once,
 *        and a death that follows soon is put to the person: a crash loop would otherwise spin silently and hide its cause. Pure, so tests reach it in plain Node
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
export const CRASH_COOLDOWN_MS = 10_000

export function crashAction(crashes: readonly number[]): 'reload' | 'ask' {
  const last = crashes.at(-1), before = crashes.at(-2)
  return last !== undefined && before !== undefined && last - before < CRASH_COOLDOWN_MS ? 'ask' : 'reload'
}
