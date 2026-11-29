/**
 * [INPUT]: none
 * [OUTPUT]: VISUAL_MODEL_TEXT: the fixed text the visual view puts into messages to the model — the Materials row's request (make) and the 「请 AI 修正」 request after a runtime error (fix)
 * [POS]: the visual's part of MODEL_TEXT (i18n/locales/model.ts), kept beside the view so the visual work adds files instead of editing the shared one. Not switched by language (i18n I8).
 *        The service's studio/reading-question.ts keeps a copy of both forms to tell the person's words from the program's; ui-client/tests/visual.test.ts feeds these strings to it
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
export const VISUAL_MODEL_TEXT = {
  make: (title: string, itemId: string) => `请为《${title}》做一件可视化。（材料 id：${itemId}）`,
  fix: (title: string, version: number, error: string, itemId: string) =>
    `可视化页面运行出错：《${title}》第 ${version} 版\n\n${error.trim().slice(0, 800)}\n\n请先用 visual_look({ itemId: "${itemId}" }) 看自检报告，只改出错的部分，再用 visual_write 写一版。`,
}
