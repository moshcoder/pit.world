// Small helpers for every page: copy a link, open the phone's share sheet, hide pictures a store will not serve.
function toast(text) {
  document.querySelector('.toast')?.remove()
  const t = Object.assign(document.createElement('p'), {className: 'toast', textContent: text})
  t.setAttribute('role', 'status'); document.body.append(t); setTimeout(() => t.remove(), 2600)
}
window.toast = toast
document.addEventListener('click', async e => {
  const copy = e.target.closest('[data-copy]'), share = e.target.closest('[data-share]')
  if (copy) {
    try { await navigator.clipboard.writeText(copy.dataset.copy); toast('Copied.') } catch { prompt('Copy this:', copy.dataset.copy) }
  } else if (share) {
    if (navigator.share) navigator.share({url: share.dataset.share, text: share.dataset.shareText}).catch(() => {})
    else { try { await navigator.clipboard.writeText(share.dataset.share); toast('Link copied. Paste it anywhere.') } catch { prompt('Copy this link:', share.dataset.share) } }
  }
})
// A picture that fails to load leaves a blank tile rather than a broken-image mark.
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && e.target.closest('.shot, .collage, .thumb')) e.target.style.visibility = 'hidden' }, true)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {})
