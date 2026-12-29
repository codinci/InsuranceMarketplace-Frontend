/** The strip above the app in the demo. It keeps visitors away from forms that ask for real details, and from real files. */
const note = document.getElementById('demo-note')
const lose = document.getElementById('demo-lose')
const say = (text) => (note.textContent = text)

/** Steps that ask for personal details or are not part of the tour: where to stay instead, and why. */
const PERSONAL = 'It asks for personal details, so the demo leaves it out.'
const LEFT_OUT = [
  [/^#\/plans\/(?!compare)([^/]+)\/quote/, (id) => `#/plans/${id}`, `Getting a quote: ${PERSONAL}`],
  [/^#\/quotes/, () => '#/plans', `Getting a quote: ${PERSONAL}`],
  [/^#\/account\/edit/, () => '#/account', `Insurance profile: ${PERSONAL}`],
  [/^#\/claims\/new/, () => '#/claims', `New claim: ${PERSONAL}`],
  [/^#\/policies\/([^/]+)\/claim/, (id) => `#/policies/${id}`, `New claim: ${PERSONAL}`],
  [/^#\/policies\/([^/]+)\/cancel/, (id) => `#/policies/${id}`, 'Cancelling a policy is not part of the demo.'],
]
function leftOut(hash) {
  for (const [pattern, stay, why] of LEFT_OUT) {
    const match = pattern.exec(hash)
    if (match) return { stay: stay(match[1]), why }
  }
}

/** Why the visitor was sent to the page they are on now. */
let sent
function update() {
  const { hash } = location
  const out = leftOut(hash)
  if (out) {
    sent = out
    return location.replace(out.stay)
  }
  if (sent?.stay !== hash) sent = undefined
  lose.hidden = !/^#\/policies\/[^/]+\/pay/.test(hash)
  if (/^(Sign in|Create account|Reset password) /.test(document.title)) {
    say('Do not enter real details. Choose a role in the guide. New accounts and password reset are off here.')
  } else say(sent?.why ?? '')
}
addEventListener('hashchange', update)
// Signing in and out changes the title and not the address.
let title = document.title
new MutationObserver(() => {
  if (title !== document.title) update()
  title = document.title
}).observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true })
update()

addEventListener(
  'click',
  (event) => {
    const target = event.target instanceof Element ? event.target : undefined
    const input = target?.closest('input[type="file"]')
    if (input) {
      event.preventDefault()
      if (!input.disabled) void putSample(input)
      return
    }
    const out = leftOut(target?.closest('a')?.getAttribute('href') ?? '')
    if (!out) return
    event.preventDefault()
    event.stopPropagation()
    say(out.why)
    note.scrollIntoView({ block: 'nearest' })
  },
  true,
)

/** Fills the app's own file field with the demo's document, so the upload works and no real file is ever chosen. */
async function putSample(input) {
  const answer = await fetch('/demo/sample.pdf')
  const files = new DataTransfer()
  files.items.add(new File([await answer.blob()], 'sample-receipt.pdf', { type: 'application/pdf' }))
  input.files = files.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  say('The demo chose a made-up receipt. It does not take files from your computer.')
}
for (const type of ['dragover', 'drop']) {
  addEventListener(type, (event) => event.dataTransfer?.types.includes('Files') && event.preventDefault(), true)
}

lose.addEventListener('click', async () => {
  const { ok } = await fetch('/demo/lose', { method: 'POST' })
  say(ok ? 'The answer to the next payment will be lost on its way back. Now pay.' : 'Open the guide and start again.')
})
