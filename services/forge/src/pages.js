// HTML for git.<name> and db.<name>. No script on any page; every action is a form.
import { LICENSES } from './licenses.js';
import { esc } from './util.js';

const CSS = `:root{color-scheme:dark;--bg:#0d1117;--fg:#e6edf3;--dim:#9198a1;--line:#30363d;--link:#58a6ff;--chip:#161b22;--ok:#3fb950;--warn:#d29922}
*{box-sizing:border-box}body{margin:0 auto;max-width:980px;padding:16px;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}h1{font-size:1.6em;margin:.3em 0}h2{font-size:1.2em;margin:1.4em 0 .4em}
.dim{color:var(--dim)}.card{border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:12px 0;background:var(--chip)}
code,pre{font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}pre{white-space:pre-wrap;word-break:break-all;margin:.4em 0;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--bg)}
.badge{display:inline-block;padding:0 8px;border:1px solid var(--line);border-radius:12px;font-size:13px}.ok{color:var(--ok);border-color:var(--ok)}.warn{color:var(--warn);border-color:var(--warn)}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-top:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
form.inline{display:inline}input,select,textarea{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:6px 8px}
button,.button{font:inherit;cursor:pointer;color:var(--fg);background:#238636;border:1px solid #2ea043;border-radius:6px;padding:6px 12px;display:inline-block}
button.quiet{background:transparent;border-color:var(--line)}.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
label{display:block;margin:.4em 0}header nav{display:flex;gap:12px;flex-wrap:wrap}footer{margin-top:2.5em;color:var(--dim);font-size:13px}
.flash{border-color:var(--warn)}.err{border-color:#f85149;color:#ffa198}`;

export function layout({ title, name, service, viewer, body, flash = '', error = '' }) {
  const other = service === 'git' ? 'db' : 'git';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(service === 'git' ? `Free open-source git hosting for ${name}, on c0mpute.` : `The open database of ${name}, on c0mpute.`)}">
<style>${CSS}</style></head><body>
<header class="row"><nav><a href="/"><b>${esc(service)}.${esc(name)}</b></a><a href="https://${esc(name)}.pit.world/">${esc(name)}</a><a href="https://${esc(other)}.${esc(name)}.pit.world/">${esc(other)}</a><a href="https://${esc(name)}.pit.world/builder/">builder</a></nav>
<span style="margin-left:auto">${who(viewer)}</span></header>
${flash ? `<div class="card flash" role="status">${esc(flash)}</div>` : ''}${error ? `<div class="card err" role="alert">${esc(error)}</div>` : ''}
${body}
<footer>Free for open source and the public domain. Repos and databases live on the <a href="https://c0mpute.com">c0mpute</a> network; sign-in is CoinPay (through <a href="https://pit.world/account">pit.world</a>) or c0mpute. Source: <a href="https://github.com/moshcoder/pit.world/tree/main/services/forge">pit-forge</a>.</footer>
</body></html>`;
}

function who(v) {
  if (!v?.signedIn)
    return `<a class="button" href="/auth/coinpay">Sign in with CoinPay</a> <a class="button" href="/auth/c0mpute">Sign in with c0mpute</a>`;
  return `<span class="dim">${esc(v.display || v.identity)}</span> ${v.admin ? '<span class="badge ok">admin</span>' : '<span class="badge">read-only</span>'}
<form class="inline" method="post" action="/auth/signout"><input type="hidden" name="csrf" value="${esc(v.csrf)}"><button class="quiet">Sign out</button></form>`;
}

/** What a signed-in person who is not (yet) an admin sees. */
export function claimHelp(v, name) {
  if (!v?.signedIn) return `<p class="dim">Everyone can read. The holder of the Moshpit name <code>${esc(name)}</code> signs in to manage it.</p>`;
  if (v.admin) return '';
  return `<div class="card"><h2>Read-only</h2><p>You are signed in as <code>${esc(v.identity)}</code>, which is not the holder of <code>${esc(name)}</code>, so this page is read-only for you.</p>
<p>Do you hold <code>${esc(name)}</code>? Prove it from your Moshpit account by publishing this TXT record on the name (app.moshcode.sh → Pit → Records, or the registry API), then press Claim:</p>
<pre>pit-admin=${esc(v.identity)}</pre>
<pre>curl -X POST https://pit.moshcode.sh/api/moshpit/tlds/${esc(name.slice(name.indexOf('.') + 1))}/records \\
  -H "Authorization: Bearer $MOSHCODE_TOKEN" -H 'content-type: application/json' \\
  -d '{"label":"${esc(name.slice(0, name.indexOf('.')))}","type":"TXT","value":"pit-admin=${esc(v.identity)}"}'</pre>
<form method="post" action="/admin/claim"><input type="hidden" name="csrf" value="${esc(v.csrf)}"><button>Claim ${esc(name)}</button></form></div>`;
}

const licenseOptions = () =>
  Object.entries(LICENSES).map(([k, l]) => `<option value="${esc(k)}">${esc(k)} (${esc(l.kind)})</option>`).join('');

export function gitHome({ name, viewer, repos, gateway, features, claim }) {
  const list = repos.length
    ? `<table><tr><th>Repo</th><th>License</th><th>Clone</th>${viewer.admin ? '<th></th>' : ''}</tr>${repos
        .map(
          (r) => `<tr><td><a href="/${esc(r.repo)}"><b>${esc(r.repo)}</b></a><br><span class="dim">${esc(r.description || '')}</span></td>
<td><span class="badge ok" title="${esc(LICENSES[r.license]?.name || r.license)}">${esc(r.license)}</span></td>
<td><pre>git clone https://git.${esc(name)}.pit.world/${esc(r.repo)}.git</pre><span class="dim">or <code>git clone ${esc(gateway.cloneUrl(r.owner_key, r.repo))}</code></span></td>
${viewer.admin ? `<td><form method="post" action="/admin/repos/${esc(r.repo)}/delete"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><button class="quiet">Remove</button></form></td>` : ''}</tr>`,
        )
        .join('')}</table>`
    : `<p class="dim">No repos yet.${viewer.admin ? ' Add the first one below.' : ''}</p>`;

  const admin = viewer.admin
    ? `<div class="card"><h2>Add a repo</h2>
<p>Repos are <a href="https://github.com/profullstack/c0mpute/blob/master/docs/git-hosting.md">c0mpute git</a> repos you own: signed by your key, kept in three copies by the network, free. This host lists the public ones under an open-source or public-domain license, and checks the LICENSE file says so.</p>
<pre>c0mpute git install
cd my-project &amp;&amp; c0mpute git init my-project --public
git push origin main
c0mpute git key     # the 64-hex owner key below</pre>
<form method="post" action="/admin/repos"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}">
<label>Owner key <input name="owner" required pattern="[0-9a-f]{64}" size="66" placeholder="64 hex, from c0mpute git key"></label>
<label>Repo <input name="repo" required pattern="[a-z0-9-]{1,59}" placeholder="my-project"></label>
<label>License <select name="license" required>${licenseOptions()}</select></label>
<label>Description <input name="description" maxlength="200" size="60"></label>
<button>Add repo</button></form></div>
<div class="card"><h2>Builder features</h2><p>Features built for <a href="https://${esc(name)}.pit.world/builder/">${esc(name)}/builder</a> with <a href="https://feature.agent.pit.world">feature.agent</a>. Share one there, then publish its link here so visitors can try it.</p>
${features.length ? `<ul>${features.map((f) => `<li><a href="https://feature.agent.pit.world/f/${esc(f.slug)}">${esc(f.title || f.slug)}</a> <form class="inline" method="post" action="/admin/features/${esc(f.slug)}/delete"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><button class="quiet">Unpublish</button></form></li>`).join('')}</ul>` : '<p class="dim">None published yet.</p>'}
<form method="post" action="/admin/features" class="row"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><input name="slug" required placeholder="https://feature.agent.pit.world/f/..." size="50"><button>Publish feature</button></form></div>`
    : '';

  return `<h1>git.${esc(name)}</h1><p>Free git hosting for <b>${esc(name)}</b>'s open-source and public-domain projects, on the c0mpute network. Read and clone with no account.</p>
${claim ? `<p class="dim">Admin: the holder of ${esc(name)} (claimed ${esc(new Date(claim.claimed_at).toISOString().slice(0, 10))}).</p>` : ''}
<h2>Repos</h2>${list}${admin}${claimHelp(viewer, name)}`;
}

export function dbHome({ name, viewer, db, views, tables, mine, dbmlUrl }) {
  const status = db
    ? `<p>Database <code>${esc(db.db_name)}</code>: Postgres 17 with pgvector and PostGIS, on c0mpute. Status <span class="badge ${db.status === 'running' ? 'ok' : 'warn'}">${esc(db.status || 'unknown')}</span></p>`
    : `<p class="dim">No database yet.${viewer.admin ? ' Set one up below.' : ''}</p>`;
  const open = views.length
    ? views
        .map((v) => {
          const t = tables.get(v.view);
          return `<div class="card"><h2>${esc(v.title || v.view)}</h2><p class="dim"><code>${esc(v.view)}</code> · <a href="/views/${esc(v.view)}.json">JSON</a> · <a href="/views/${esc(v.view)}.csv">CSV</a></p>${
            t?.error ? `<p class="err">${esc(t.error)}</p>` : t ? rowsTable(t) : ''
          }${viewer.admin ? `<form method="post" action="/admin/views/${esc(v.view)}/delete"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><button class="quiet">Unpublish</button></form>` : ''}</div>`;
        })
        .join('')
    : `<p class="dim">Nothing published yet.</p>`;

  let admin = '';
  if (viewer.admin) {
    if (!viewer.c0)
      admin = `<div class="card"><h2>Set up the database</h2><p>Databases run on your c0mpute account (free tier: up to 3). Connect it:</p><p><a class="button" href="/auth/c0mpute">Sign in with c0mpute</a></p></div>`;
    else
      admin = `<div class="card"><h2>Database</h2>
${mine?.error ? `<p class="err">${esc(mine.error)}</p>` : ''}
${mine?.list?.length ? `<p>Your c0mpute databases:</p><ul>${mine.list.map((d) => `<li><code>${esc(d.name)}</code> <span class="badge">${esc(d.status || d.health || '')}</span> <form class="inline" method="post" action="/admin/db/use"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><input type="hidden" name="db" value="${esc(d.name)}"><button class="quiet">Use for ${esc(name)}</button></form></li>`).join('')}</ul>` : ''}
<form method="post" action="/admin/db/create" class="row"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><input name="db" required pattern="[a-z0-9-]{1,40}" value="${esc(dbSlug(name))}"><button>Create database</button></form>
<p>Design the schema, migrate and run SQL in <a href="${esc(dbmlUrl)}">dbml.db</a> (Sign in with c0mpute, same account).</p></div>
<div class="card"><h2>Publish open data</h2><p>Make a view (or table) readable by everyone here, through the database's read-only role.</p>
<form method="post" action="/admin/views" class="row"><input type="hidden" name="csrf" value="${esc(viewer.csrf)}"><input name="view" required pattern="[a-z_][a-z0-9_.]{0,126}" placeholder="public.my_view"><input name="title" placeholder="Title" maxlength="120"><button>Publish</button></form></div>`;
  }
  return `<h1>db.${esc(name)}</h1><p>The open database of <b>${esc(name)}</b>: what its admin publishes, readable by anyone as a table, JSON or CSV.</p>
${status}<h2>Open data</h2>${open}${admin}${claimHelp(viewer, name)}`;
}

export const dbSlug = (name) => `site-${name.replace(/[^a-z0-9]+/g, '-')}`.slice(0, 40).replace(/-+$/, '');

function rowsTable(t) {
  const rows = t.rows ?? [];
  if (!rows.length) return '<p class="dim">No rows.</p>';
  const cols = Object.keys(rows[0]);
  const cell = (v) => esc(v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 400);
  return `<div style="overflow-x:auto"><table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows
    .slice(0, 50)
    .map((r) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join('')}</tr>`)
    .join('')}</table></div>${rows.length > 50 || t.truncated ? '<p class="dim">First rows only; the JSON has up to 200.</p>' : ''}`;
}

export const notFound = (what) => `<h1>Not found</h1><p>${esc(what)}</p><p><a href="/">Back</a></p>`;
