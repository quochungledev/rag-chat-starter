export const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>RAG Chat Starter</title>
<style>
  :root { --bg:#0b1020; --panel:#121a2e; --panel2:#0f1626; --line:#243155; --text:#e8edf7; --muted:#93a1c4; --brand:#6d8bff; --brand2:#38e0c8; }
  *{box-sizing:border-box}
  body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial;background:radial-gradient(1200px 600px at 80% -10%,#1a2450 0,transparent 60%),var(--bg);color:var(--text);min-height:100vh}
  header{display:flex;align-items:center;gap:12px;padding:18px 24px;border-bottom:1px solid var(--line)}
  .logo{width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,var(--brand),var(--brand2));display:grid;place-items:center;font-weight:800;color:#0b1020}
  h1{font-size:17px;margin:0;font-weight:700;letter-spacing:.2px}
  .tag{font-size:12px;color:var(--muted);border:1px solid var(--line);padding:3px 8px;border-radius:999px}
  main{display:grid;grid-template-columns:340px 1fr;gap:18px;padding:18px 24px;max-width:1200px;margin:0 auto}
  .card{background:linear-gradient(180deg,var(--panel),var(--panel2));border:1px solid var(--line);border-radius:16px}
  .col{display:flex;flex-direction:column;gap:14px;min-height:0}
  .pad{padding:16px}
  label{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
  input,textarea{width:100%;background:#0a1020;border:1px solid var(--line);color:var(--text);border-radius:10px;padding:10px 12px;font:inherit;outline:none}
  input:focus,textarea:focus{border-color:var(--brand)}
  textarea{min-height:120px;resize:vertical}
  button{cursor:pointer;border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:600;color:#0b1020;background:linear-gradient(135deg,var(--brand),var(--brand2))}
  button.ghost{background:transparent;border:1px solid var(--line);color:var(--text)}
  .row{display:flex;gap:8px;flex-wrap:wrap}
  #stats{font-size:12px;color:var(--muted);line-height:1.6}
  #log{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:12px;min-height:420px;max-height:64vh}
  .msg{max-width:86%;padding:12px 14px;border-radius:14px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word}
  .user{align-self:flex-end;background:#1c2b55;border:1px solid #2b3f77}
  .bot{align-self:flex-start;background:#0d1526;border:1px solid var(--line)}
  .bot .cite{margin-top:8px;font-size:12px;color:var(--muted)}
  .cite b{color:var(--brand2)}
  .composer{display:flex;gap:8px;padding:14px;border-top:1px solid var(--line)}
  .composer input{flex:1}
  .sources{font-size:12px;color:var(--muted);display:flex;flex-direction:column;gap:6px;max-height:160px;overflow:auto}
  .badge{display:inline-block;background:#182448;border:1px solid var(--line);border-radius:999px;padding:2px 8px;margin:0 6px 6px 0}
</style>
</head>
<body>
<header>
  <div class="logo">R</div>
  <h1>RAG Chat Starter</h1>
  <span class="tag">retrieval-augmented generation</span>
</header>
<main>
  <section class="col">
    <div class="card pad">
      <label for="src">Source name</label>
      <input id="src" placeholder="pricing.md" value="notes.txt" />
      <div style="height:10px"></div>
      <label for="doc">Document text</label>
      <textarea id="doc" placeholder="Paste documents, notes, or policies here..."></textarea>
      <div style="height:10px"></div>
      <div class="row">
        <button id="ingest">Ingest</button>
        <button id="reset" class="ghost">Reset</button>
      </div>
    </div>
    <div class="card pad">
      <label>Index</label>
      <div id="stats">loading...</div>
      <div style="height:10px"></div>
      <div id="sources" class="sources"></div>
    </div>
  </section>
  <section class="card col" style="overflow:hidden">
    <div id="log">
      <div class="msg bot">Hi! Ingest some documents on the left, then ask a question. Answers are grounded in your documents and cite their sources.</div>
    </div>
    <div class="composer">
      <input id="q" placeholder="Ask something about your documents..." />
      <button id="ask">Ask</button>
    </div>
  </section>
</main>
<script>
const log = document.getElementById('log');
const q = document.getElementById('q');
const ask = document.getElementById('ask');
const ingest = document.getElementById('ingest');
const reset = document.getElementById('reset');
const statsEl = document.getElementById('stats');
const sourcesEl = document.getElementById('sources');

function addClass(el, cls){ el.className = el.className + ' ' + cls; }

function bubble(text, kind){
  const d = document.createElement('div');
  d.className = 'msg ' + kind;
  d.textContent = text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}

async function refresh(){
  const r = await fetch('/api/health');
  const j = await r.json();
  statsEl.textContent = j.docs + ' docs \u00b7 ' + j.chunks + ' chunks \u00b7 embedder: ' + j.embedder;
  const s = await fetch('/api/sources');
  const list = await s.json();
  sourcesEl.textContent = '';
  if(list.length === 0){ sourcesEl.textContent = 'No documents indexed yet.'; }
  for(const item of list){
    const b = document.createElement('span');
    b.className = 'badge';
    b.textContent = item.source + ' (' + item.chunks + ')';
    sourcesEl.appendChild(b);
  }
}

ingest.addEventListener('click', async () => {
  const source = document.getElementById('src').value.trim() || 'untitled';
  const text = document.getElementById('doc').value;
  if(!text.trim()) return;
  ingest.disabled = true; ingest.textContent = 'Ingesting...';
  try {
    const r = await fetch('/api/ingest', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ source, text }) });
    const j = await r.json();
    bubble('Indexed ' + j.added + ' chunks from ' + source + '.', 'bot');
    document.getElementById('doc').value = '';
    await refresh();
  } catch(e){ bubble('Ingest failed: ' + e.message, 'bot'); }
  ingest.disabled = false; ingest.textContent = 'Ingest';
});

reset.addEventListener('click', async () => {
  await fetch('/api/reset', { method:'POST' });
  log.textContent = '';
  bubble('Index cleared.', 'bot');
  await refresh();
});

async function send(){
  const message = q.value.trim();
  if(!message) return;
  q.value = '';
  bubble(message, 'user');
  const bot = bubble('', 'bot');
  ask.disabled = true;
  try {
    const res = await fetch('/api/chat', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ message }) });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let answer = '';
    let cites = null;
    for(;;){
      const r = await reader.read();
      if(r.done) break;
      buf += dec.decode(r.value, { stream:true });
      let i = buf.indexOf('\\n\\n');
      while(i >= 0){
        const frame = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for(const line of frame.split('\\n')){
          if(line.indexOf('data:') !== 0) continue;
          const data = line.slice(5).trim();
          if(data === '[DONE]') continue;
          try {
            const obj = JSON.parse(data);
            if(obj.type === 'context') cites = obj.citations;
            else if(obj.type === 'token'){ answer += obj.value; bot.textContent = answer; log.scrollTop = log.scrollHeight; }
          } catch(e){}
        }
        i = buf.indexOf('\\n\\n');
      }
    }
    if(cites && cites.length){
      const c = document.createElement('div');
      c.className = 'cite';
      c.textContent = '';
      const head = document.createElement('div');
      head.textContent = 'Sources';
      c.appendChild(head);
      for(const item of cites){
        const line = document.createElement('div');
        const b = document.createElement('b');
        b.textContent = '[' + item.ref + '] ';
        line.appendChild(b);
        line.appendChild(document.createTextNode(item.source + ' \u00b7 score ' + item.score));
        c.appendChild(line);
      }
      bot.appendChild(c);
      log.scrollTop = log.scrollHeight;
    }
  } catch(e){
    bot.textContent = 'Error: ' + e.message;
  }
  ask.disabled = false;
}

ask.addEventListener('click', send);
q.addEventListener('keydown', (e) => { if(e.key === 'Enter'){ e.preventDefault(); send(); } });
refresh();
</script>
</body>
</html>`;
