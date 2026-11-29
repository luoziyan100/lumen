/**
 * [INPUT]: the host's single lumen-visual:page message (a complete document whose head the host already built)
 * [OUTPUT]: replaces this receiver document with the page; tells the host it is ready with lumen-visual:receiver
 * [POS]: the first script of visual-receiver.html. The receiver's CSP stays with the document after document.open, so the page runs under it; the page never gets a second chance to be written
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
(function () {
  function take(event) {
    if (event.source !== window.parent || !event.data || event.data.type !== 'lumen-visual:page' || typeof event.data.html !== 'string') return
    window.removeEventListener('message', take)
    document.open()
    document.write(event.data.html)
    document.close()
  }
  window.addEventListener('message', take)
  window.parent.postMessage({ type: 'lumen-visual:receiver' }, '*')
})()
