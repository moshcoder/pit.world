// pit.world/games/submit: "Fill in from the page" without a page load. The form works without this
// script too (the button posts intent=prefill and the server fills the form in).
const form = document.querySelector('[data-game-submit]')
if (form) {
  const button = form.querySelector('[data-prefill]')
  const status = form.querySelector('[data-prefill-status]')
  const field = (name) => form.elements.namedItem(name)
  const say = (text) => { if (status) status.textContent = text }
  let busy = false

  async function prefill(event) {
    event?.preventDefault()
    if (busy) return
    const url = field('url').value.trim()
    if (!url) { say('Paste the address where the game plays first.'); field('url').focus(); return }
    busy = true
    button.disabled = true
    const label = button.textContent
    button.textContent = 'Reading the page…'
    say('Reading the page and asking c0mpute AI. This takes a few seconds.')
    try {
      const res = await fetch(`/api/games/prefill?url=${encodeURIComponent(url)}`, { headers: { accept: 'application/json' } })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { say(data.error || 'We could not read that page. Type the details in.'); return }
      field('url').value = data.url || url
      // Only fill what the submitter has not typed themselves.
      for (const name of ['name', 'about']) if (data[name] && !field(name).value.trim()) field(name).value = data[name]
      if (data.kind && !field('kind').value) field('kind').value = data.kind
      say(data.via === 'ai' ? 'Filled in from the page with AI. Check it over, then add your email.' : 'Filled in from the page. Check it over, then add your email.')
      field(field('name').value ? 'email' : 'name').focus()
    } catch {
      say('We could not read that page. Type the details in.')
    } finally {
      busy = false
      button.disabled = false
      button.textContent = label
    }
  }

  button?.addEventListener('click', prefill)
  // Pasting an address into an empty form fills it in straight away.
  field('url')?.addEventListener('paste', () => setTimeout(() => { if (!field('name').value.trim()) prefill() }, 0))
}
