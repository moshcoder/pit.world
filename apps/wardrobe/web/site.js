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

// Votes and comments on wardrobe pages. Both need a closet (its key lives in this browser).
const closetKey = () => { try { return localStorage.getItem('wardrobe.key') || '' } catch { return '' } }
async function act(name, args) {
  const r = await fetch('/api/v1/tools/' + name, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + closetKey()}, body: JSON.stringify(args)})
  const out = await r.json().catch(() => ({}))
  if (!r.ok) throw Error(out.error || 'That did not work. Try again in a moment.')
  return out.result
}
const voteButton = document.querySelector('[data-vote]')
function showVote(v) {
  voteButton.setAttribute('aria-pressed', String(v.voted)); voteButton.querySelector('[data-votes]').textContent = v.votes
  voteButton.querySelector('[data-vote-label]').textContent = v.yours ? 'votes' : v.voted ? 'Voted' : 'Vote'; voteButton.disabled = Boolean(v.yours)
}
if (voteButton) {
  if (closetKey()) act('my_vote', {wardrobe: voteButton.dataset.vote}).then(showVote).catch(() => {})
  voteButton.addEventListener('click', async () => {
    if (!closetKey()) { location.href = '/closet'; return }
    try { const v = await act('vote', {wardrobe: voteButton.dataset.vote}); showVote(v); toast(v.voted ? (v.earned ? `Voted. +${v.earned} point` : 'Voted.') : 'Vote taken back.') } catch (e) { toast(e.message) }
  })
}
const commentForm = document.querySelector('[data-comment]')
if (commentForm && closetKey()) {
  commentForm.hidden = false; document.querySelector('[data-guest]')?.remove()
  commentForm.addEventListener('submit', async e => {
    e.preventDefault()
    const box = commentForm.querySelector('textarea'), btn = commentForm.querySelector('button')
    btn.disabled = true
    try {
      const m = await act('comment', {wardrobe: commentForm.dataset.comment, text: box.value})
      const li = document.createElement('li'); li.className = 'comment'
      const head = document.createElement('p'); head.className = 'small'; const who = document.createElement('strong'); who.textContent = '@' + m.handle; head.append(who, ' just now')
      const body = document.createElement('p'); body.textContent = m.text
      li.append(head, body); document.querySelector('[data-comments]').prepend(li); document.querySelector('[data-empty]')?.remove(); box.value = ''
      toast(m.earned ? `Posted. +${m.earned} points` : 'Posted.')
    } catch (err) { toast(err.message) } finally { btn.disabled = false }
  })
}
