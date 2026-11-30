/**
 * [INPUT]: the UI's language id from the set-locale IPC (sent once at startup and on every change)
 * [OUTPUT]: Locale, NativeText, parseLocale, setLocale, nativeText, nativeTextIn
 * [POS]: the shell's only language state, the Electron port of locale.rs. The UI catalogs own every other string;
 *        this table holds just what macOS draws natively (the skill pickers and the save dialog). Unknown ids are English
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
export type Locale = 'en' | 'zh'
export type NativeText = 'pickSkillFolder' | 'pickSkillFile' | 'saveFile'

const TABLE: Record<NativeText, Record<Locale, string>> = {
  pickSkillFolder: { en: 'Choose a skill folder with SKILL.md', zh: '选择包含 SKILL.md 的技能文件夹' },
  pickSkillFile: { en: 'Choose a skill Markdown file', zh: '选择技能 Markdown' },
  saveFile: { en: 'Save a copy', zh: '保存到本机' },
}

let current: Locale = 'en'

export function parseLocale(id: unknown): Locale { return id === 'zh' ? 'zh' : 'en' }
export function setLocale(id: unknown): void { current = parseLocale(id) }
export function nativeTextIn(locale: Locale, key: NativeText): string { return TABLE[key][locale] }
export function nativeText(key: NativeText): string { return nativeTextIn(current, key) }
