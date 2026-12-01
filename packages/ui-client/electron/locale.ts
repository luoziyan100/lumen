/**
 * [INPUT]: the UI's language id from the set-locale IPC (sent once at startup and on every change)
 * [OUTPUT]: Locale, NativeText, parseLocale, setLocale, nativeText, nativeTextIn
 * [POS]: the shell's only language state, the Electron port of locale.rs. The UI catalogs own every other string;
 *        this table holds just what macOS draws natively (the skill pickers, the save dialog, and the message for an interface process that died twice in a row, main.ts). Unknown ids are English
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
export type Locale = 'en' | 'zh'
export type NativeText = 'pickSkillFolder' | 'pickSkillFile' | 'saveFile' | 'crashMessage' | 'crashDetail' | 'retry' | 'quit'

const TABLE: Record<NativeText, Record<Locale, string>> = {
  pickSkillFolder: { en: 'Choose a skill folder with SKILL.md', zh: '选择包含 SKILL.md 的技能文件夹' },
  pickSkillFile: { en: 'Choose a skill Markdown file', zh: '选择技能 Markdown' },
  saveFile: { en: 'Save a copy', zh: '保存到本机' },
  crashMessage: { en: 'Lumen’s interface process quit unexpectedly', zh: 'Lumen 的界面进程意外退出了' },
  crashDetail: { en: 'It was loaded again a moment ago and died again soon after (reason: {reason}, exit code {code}), so it was stopped. Retry, or quit and open Lumen again.', zh: '刚刚自动重载过一次，很快又退出了（原因：{reason}，退出码 {code}），所以先停下来。可以重试，或退出后重新打开 Lumen。' },
  retry: { en: 'Retry', zh: '重试' },
  quit: { en: 'Quit', zh: '退出' },
}

let current: Locale = 'en'

export function parseLocale(id: unknown): Locale { return id === 'zh' ? 'zh' : 'en' }
export function setLocale(id: unknown): void { current = parseLocale(id) }
export function nativeTextIn(locale: Locale, key: NativeText): string { return TABLE[key][locale] }
export function nativeText(key: NativeText): string { return nativeTextIn(current, key) }
