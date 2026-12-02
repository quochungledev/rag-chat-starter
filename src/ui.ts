export const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Grounded \u2014 support copilot over your knowledge base</title>
<style>
  :root{
    --bg:#060a12; --nav:#070c15; --panel:#0c121e; --panel2:#0f1725; --panel3:#121b2c;
    --line:#1a2334; --line2:#222e45; --text:#e8edf7; --muted:#8797b5; --muted2:#63718c;
    --brand:#7f9dff; --accent:#34e3c4; --warn:#ffc978; --danger:#ff8b8b;
  }
  *{box-sizing:border-box}
  html,body{height:100%}
  body{
    margin:0;background:var(--bg);color:var(--text);
    font-family:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial;
    font-size:13.5px;line-height:1.5;-webkit-font-smoothing:antialiased;
  }
  body::before{
    content:"";position:fixed;inset:0;pointer-events:none;
    background:radial-gradient(900px 420px at 78% -8%, rgba(90,120,255,.16), transparent 65%),
               radial-gradient(700px 380px at 22% 108%, rgba(52,227,196,.09), transparent 70%);
  }
  .app{position:relative;display:grid;grid-template-columns:236px minmax(0,1fr) 384px;height:100vh;overflow:hidden}

  .nav{background:var(--nav);border-right:1px solid var(--line);display:flex;flex-direction:column;padding:16px 14px;gap:16px}
  .brand{display:flex;align-items:center;gap:10px;padding:2px 4px}
  .mark{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#8aa6ff,#34e3c4);display:grid;place-items:center;color:#06101f;font-weight:800;font-size:15px;box-shadow:0 6px 18px rgba(90,130,255,.28)}
  .brand b{font-size:15px;letter-spacing:-.2px}
  .ver{margin-left:auto;font-size:10px;color:var(--muted);border:1px solid var(--line2);border-radius:999px;padding:1px 7px}
  .ws{display:flex;align-items:center;gap:10px;background:var(--panel);border:1px solid var(--line);border-radius:11px;padding:9px 10px}
  .ws .avatar{width:26px;height:26px;border-radius:7px;background:#16223a;display:grid;place-items:center;font-size:11px;font-weight:700;color:#b9c8ea}
  .ws .t1{font-size:12.5px;font-weight:600}
  .ws .t2{font-size:10.5px;color:var(--muted2)}
  .ws .chev{margin-left:auto;color:var(--muted2);font-size:10px}
  .group{display:flex;flex-direction:column;gap:2px}
  .group .lab{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted2);padding:0 8px 6px}
  .item{display:flex;align-items:center;gap:9px;padding:8px 9px;border-radius:9px;color:#b7c4de;cursor:pointer;border:1px solid transparent;font-size:12.5px;user-select:none}
  .item:hover{background:#0d1421;color:#dbe4f6}
  .item.on{background:linear-gradient(90deg,rgba(127,157,255,.14),rgba(127,157,255,.04));border-color:rgba(127,157,255,.28);color:#fff}
  .item svg{width:15px;height:15px;flex:none;opacity:.85}
  .item .kbd{margin-left:auto;font-size:10px;color:var(--muted2);border:1px solid var(--line2);border-radius:5px;padding:0 4px}
  .navfoot{margin-top:auto;display:flex;flex-direction:column;gap:10px}
  .mini{background:var(--panel);border:1px solid var(--line);border-radius:11px;padding:10px}
  .mini .h{display:flex;justify-content:space-between;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted2);margin-bottom:7px}
  .mini .big{font-size:18px;font-weight:700;letter-spacing:-.4px}
  .mini .sub{font-size:10.5px;color:var(--muted2);margin-top:2px}
  .mode{font-size:10.5px;color:#a9b8d6;line-height:1.45;margin-top:6px}
  .dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--accent);margin-right:5px;vertical-align:1px;box-shadow:0 0 8px rgba(52,227,196,.8)}

  .main{display:flex;flex-direction:column;min-width:0;overflow:hidden}
  .topbar{display:flex;align-items:center;gap:10px;padding:13px 26px;border-bottom:1px solid var(--line);background:rgba(7,11,19,.72)}
  .crumb{font-size:11.5px;color:var(--muted2)}
  .crumb b{color:#c6d2ea;font-weight:600}
  .topbar .right{margin-left:auto;display:flex;align-items:center;gap:9px}
  .pill{font-size:10.5px;color:#b9c7e4;border:1px solid var(--line2);background:#0b1220;border-radius:999px;padding:3px 9px;display:flex;align-items:center;gap:6px}
  .pill.on{color:#a6f0e0;border-color:rgba(52,227,196,.32);background:rgba(52,227,196,.07)}
  .me{width:26px;height:26px;border-radius:50%;background:#1b2740;border:1px solid var(--line2);display:grid;place-items:center;font-size:10.5px;font-weight:700;color:#c3d1ee}

  .scroll{overflow:auto;padding:22px 26px 28px}
  .head{display:flex;align-items:flex-end;gap:14px;margin-bottom:16px}
  h2{margin:0;font-size:20px;letter-spacing:-.4px;font-weight:700}
  .sub{color:var(--muted);font-size:12px;margin-top:3px}
  .head .spacer{flex:1}

  .card{background:linear-gradient(180deg,var(--panel),#0a1019);border:1px solid var(--line);border-radius:14px}
  .qcard{padding:10px 12px;display:flex;align-items:center;gap:10px;margin-bottom:12px}
  .qcard .who{width:24px;height:24px;border-radius:50%;background:#1b2740;display:grid;place-items:center;font-size:10px;font-weight:700;color:#c3d1ee;flex:none}
  .qcard input{flex:1;background:transparent;border:0;outline:none;color:var(--text);font:inherit;font-size:13px;min-width:0}
  .qcard input::placeholder{color:var(--muted2)}
  .btn{border:0;border-radius:9px;padding:7px 13px;font:inherit;font-size:12px;font-weight:600;color:#071018;background:linear-gradient(135deg,#8aa6ff,#34e3c4);cursor:pointer}
  .btn:disabled{opacity:.55;cursor:default}
  .chips{display:flex;gap:7px;flex-wrap:wrap;margin:-2px 0 14px}
  .chip{font-size:11px;color:#a9b8d6;border:1px solid var(--line2);background:#0b1220;border-radius:999px;padding:3px 9px;cursor:pointer}
  .chip:hover{border-color:#33456a;color:#d9e2f5}

  .answer{padding:15px 18px 13px;margin-bottom:14px}
  .alabel{display:flex;align-items:center;gap:8px;font-size:10px;letter-spacing:.13em;text-transform:uppercase;color:var(--muted2);margin-bottom:9px}
  .alabel .ameta{margin-left:auto;letter-spacing:0;text-transform:none;font-size:11px;color:var(--muted2)}
  .atext{font-size:14px;line-height:1.62;white-space:pre-wrap;color:#e9eefb;min-height:44px}
  .atext .caret{display:inline-block;width:6px;height:15px;background:var(--brand);vertical-align:-2px;animation:blink 1s steps(2) infinite}
  @keyframes blink{50%{opacity:0}}
  .cite-chip{display:inline-grid;place-items:center;min-width:16px;height:16px;padding:0 4px;margin:0 1px;border-radius:5px;background:rgba(52,227,196,.14);border:1px solid rgba(52,227,196,.35);color:#8ff0dd;font-size:10px;font-weight:700;vertical-align:1px}
  .cite-row{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px;padding-top:11px;border-top:1px dashed var(--line2)}
  .srchip{display:flex;align-items:center;gap:7px;font-size:11px;color:#b8c5e0;background:#0b1220;border:1px solid var(--line2);border-radius:8px;padding:4px 9px}
  .srchip i{font-style:normal;width:15px;height:15px;border-radius:4px;background:rgba(127,157,255,.18);border:1px solid rgba(127,157,255,.35);color:#b9c9ff;font-size:9.5px;font-weight:700;display:grid;place-items:center}
  .srchip span.s{color:var(--muted2)}
  .srchip,.cite-chip{cursor:pointer}

  .btn.ghost{background:#0b1220;border:1px solid var(--line2);color:#c6d2ea;box-shadow:none}
  .btn.ghost:hover{border-color:#3b4f7a;color:#e7eefc}
  .session{font-size:10.5px;color:var(--muted2);border:1px solid var(--line2);border-radius:999px;padding:3px 9px;font-variant-numeric:tabular-nums}
  .thread{display:flex;flex-direction:column;gap:16px;margin-bottom:14px}
  .welcome{border:1px dashed var(--line2);border-radius:14px;padding:20px 20px;background:linear-gradient(180deg,rgba(127,157,255,.05),transparent)}
  .welcome .wt{font-size:14px;font-weight:650;margin-bottom:4px}
  .welcome .ws{font-size:11.5px;color:var(--muted);max-width:620px;line-height:1.55}
  .turn .qline{display:flex;align-items:flex-start;gap:9px;margin-bottom:8px}
  .turn .who{width:24px;height:24px;border-radius:50%;background:#1b2740;display:grid;place-items:center;font-size:10px;font-weight:700;color:#c3d1ee;flex:none;margin-top:2px}
  .turn .qtext{display:inline-block;font-size:12.5px;font-weight:600;color:#e7eefc;background:#101a2c;border:1px solid var(--line2);border-radius:10px;padding:6px 10px}
  .rewrote{margin-top:5px;font-size:10.5px;color:var(--muted2);line-height:1.45}
  .rewrote b{color:#a9c6ff;font-weight:600}
  .rewrote .why{border:1px solid var(--line2);border-radius:999px;padding:0 6px;margin-left:6px;color:#8fa2c4}
  .turn .answer{margin-bottom:0}
  .usage{margin-top:6px;font-size:10px;color:var(--muted2);font-variant-numeric:tabular-nums}
  .ev.flash{animation:evflash 1.1s ease}
  @keyframes evflash{0%{box-shadow:0 0 0 2px rgba(52,227,196,.7);border-color:rgba(52,227,196,.8)}100%{box-shadow:none}}

  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .sec{padding:14px 16px}
  .sec h3{margin:0 0 2px;font-size:12.5px;font-weight:650;letter-spacing:-.1px}
  .sec .hint{font-size:11px;color:var(--muted2);margin-bottom:10px}
  .srcrow{display:flex;align-items:center;gap:9px;padding:5px 0;border-bottom:1px solid rgba(26,35,52,.6);font-size:11.5px}
  .srcrow:last-child{border-bottom:0}
  .srcrow .fn{color:#d3ddf0}
  .srcrow .n{margin-left:auto;color:var(--muted2);font-size:10.5px}
  .srcrow .bar{width:52px;height:4px;border-radius:3px;background:#162033;overflow:hidden}
  .srcrow .bar i{display:block;height:100%;background:linear-gradient(90deg,#5b7cff,#34e3c4)}
  table{width:100%;border-collapse:collapse;font-size:11.5px}
  th{text-align:left;color:var(--muted2);font-weight:500;font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;padding:0 0 6px}
  td{padding:6px 0;border-top:1px solid rgba(26,35,52,.6);color:#c9d4e8}
  td.ok{color:#8ff0dd}
  td.no{color:#ffb3b3}
  td.num{text-align:right;color:#a9b8d6;font-variant-numeric:tabular-nums}
  th.num{text-align:right}

  .empty{padding:24px 14px;text-align:center;color:var(--muted2);font-size:11.5px;line-height:1.5}
  .form{display:flex;flex-direction:column;gap:9px}
  .form label{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted2)}
  .form input[type=text],.form textarea{width:100%;background:#0b1220;border:1px solid var(--line2);border-radius:9px;color:var(--text);font:inherit;font-size:12px;padding:8px 10px;outline:none}
  .form textarea{min-height:132px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;line-height:1.5}
  .form input[type=text]:focus,.form textarea:focus{border-color:#3b4f7a}
  .form .actions{display:flex;align-items:center;gap:10px}
  .form .note{font-size:10.5px;color:var(--muted2);line-height:1.4}
  .drop{border:1px dashed var(--line2);border-radius:10px;padding:9px;text-align:center;font-size:11px;color:var(--muted2);cursor:pointer}
  .drop:hover{border-color:#3b4f7a;color:#c6d2ea}
  .del{background:transparent;border:1px solid var(--line2);color:#97a6c4;border-radius:6px;font-size:10px;padding:1px 6px;cursor:pointer;margin-left:8px}
  .del:hover{border-color:rgba(255,139,139,.45);color:#ffb3b3}
  .view{display:none}
  .view.on{display:block}

  .rail{border-left:1px solid var(--line);background:#080d16;display:flex;flex-direction:column;overflow:auto;padding:16px 16px 22px;gap:13px}
  .rhead{display:flex;align-items:center;gap:8px}
  .rhead b{font-size:12.5px}
  .rhead .c{margin-left:auto;font-size:10px;color:var(--muted2);border:1px solid var(--line2);border-radius:999px;padding:2px 7px}
  .ev{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px 11px}
  .ev .top{display:flex;align-items:center;gap:8px;margin-bottom:6px}
  .ev .rank{width:17px;height:17px;border-radius:5px;background:rgba(127,157,255,.16);border:1px solid rgba(127,157,255,.34);color:#b9c9ff;font-size:9.5px;font-weight:700;display:grid;place-items:center;flex:none}
  .ev .src{font-size:11.5px;font-weight:600;color:#dbe4f6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ev .score{margin-left:auto;font-size:10.5px;color:#8ff0dd;font-variant-numeric:tabular-nums}
  .ev p{margin:0 0 8px;font-size:10.5px;line-height:1.45;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .meters{display:flex;flex-direction:column;gap:3px}
  .meter{display:flex;align-items:center;gap:7px;font-size:9.5px;color:var(--muted2)}
  .meter .k{width:44px;letter-spacing:.04em}
  .meter .t{flex:1;height:3px;border-radius:2px;background:#162033;overflow:hidden}
  .meter .t i{display:block;height:100%;border-radius:2px}
  .meter .v{width:28px;text-align:right;font-variant-numeric:tabular-nums;color:#9fb0cd}

  .qcard2{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:11px 12px}
  .qcard2 .h{display:flex;align-items:center;margin-bottom:9px}
  .qcard2 .h b{font-size:12px}
  .qcard2 .h span{margin-left:auto;font-size:9.5px;color:var(--muted2)}
  .tiles{display:grid;grid-template-columns:1fr 1fr;gap:7px}
  .tile{background:#0b1220;border:1px solid var(--line2);border-radius:9px;padding:7px 9px}
  .tile .lab{font-size:9px;letter-spacing:.09em;text-transform:uppercase;color:var(--muted2)}
  .tile .val{font-size:17px;font-weight:700;letter-spacing:-.5px;margin-top:1px;font-variant-numeric:tabular-nums}
  .tile.good .val{color:#8ff0dd}
  .qfoot{display:flex;gap:12px;margin-top:8px;font-size:10px;color:var(--muted2)}
  .qfoot b{color:#a9b8d6;font-variant-numeric:tabular-nums}

  .fbrow{display:flex;align-items:center;gap:8px;margin-top:14px;font-size:12px;color:#63718c}
  .fbrow .fb{border:1px solid #1e2a3f;background:#0e1420;color:#a9b8d6;font:inherit;font-size:11px;
    padding:4px 10px;border-radius:7px;cursor:pointer}
  .fbrow .fb:hover{border-color:#3b4f7a;color:#e7eefc}
  .fbrow .fb.on{border-color:#2ee6c0;color:#2ee6c0;background:rgba(46,230,192,.08)}
  .fbrow .fbn{color:#2ee6c0;font-variant-numeric:tabular-nums}

  ::-webkit-scrollbar{width:9px;height:9px}
  ::-webkit-scrollbar-thumb{background:#1b2436;border-radius:9px;border:2px solid transparent;background-clip:content-box}
  ::-webkit-scrollbar-track{background:transparent}
</style>
</head>
<body>
<div class="app">

  <aside class="nav">
    <div class="brand"><div class="mark">G</div><b>Grounded</b><span class="ver">v0.3</span></div>

    <div class="ws">
      <div class="avatar">AC</div>
      <div><div class="t1">Acme Cloud</div><div class="t2">Support knowledge</div></div>
      <div class="chev">\u25be</div>
    </div>

    <div class="group">
      <div class="lab">Workspace</div>
      <div class="item on" data-view="playground">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 4h10v7H7l-4 3z"/></svg>
        Playground<span class="kbd">1</span>
      </div>
      <div class="item" data-view="evals">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 13V9M6 13V5M10 13V7M14 13V3"/></svg>
        Evaluations<span class="kbd">2</span>
      </div>
      <div class="item" data-view="sources">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 2 2 5l6 3 6-3-6-3zM2 9l6 3 6-3"/></svg>
        Sources<span class="kbd">3</span>
      </div>
      <div class="item" data-view="traces">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 8h2.5L6.5 3l3 10 1.5-5H14"/></svg>
        Traces<span class="kbd">4</span>
      </div>
    </div>

    <div class="group">
      <div class="lab">Ingest</div>
      <div class="item" id="openIngest">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 10V3M5 6l3-3 3 3M3 12v1h10v-1"/></svg>
        Add documents
      </div>
    </div>

    <div class="navfoot">
      <div class="mini">
        <div class="h"><span>Index</span><span><span class="dot"></span>live</span></div>
        <div class="big" id="statBig">\u2014</div>
        <div class="sub" id="statSub">loading\u2026</div>
        <div class="mode" id="statMode"></div>
      </div>
    </div>
  </aside>

  <main class="main">
    <div class="topbar">
      <div class="crumb"><b id="crumbB">Playground</b> / support copilot</div>
      <div class="right">
        <div class="pill on"><span class="dot"></span><span id="pillMode">hybrid retrieval</span></div>
        <div class="pill">eval <b id="pillEval">\u2014</b></div>
        <div class="me">HL</div>
      </div>
    </div>

    <div class="scroll">
      <section class="view on" id="view-playground">
        <div class="head">
          <div>
            <h2>Support copilot</h2>
            <div class="sub">Answers grounded in Acme Cloud docs \u2014 every claim carries a citation, every follow-up is rewritten and auditable.</div>
          </div>
          <div class="spacer"></div>
          <span class="session" id="sessionTag">new conversation</span>
          <button class="btn ghost" id="newChat" type="button">New chat</button>
        </div>

        <div class="thread" id="thread">
          <div class="welcome" id="welcome">
            <div class="wt">Ask a follow-up, not just a question.</div>
            <div class="ws">Try \u201cWhat uptime SLA does Enterprise include?\u201d then \u201cWhat about Team?\u201d \u2014 the second turn is fused into a standalone query you can inspect, and every citation is one click from its evidence.</div>
          </div>
        </div>

        <div class="chips" id="samples">
          <div class="chip">How long do annual subscribers have to request a refund?</div>
          <div class="chip">What uptime SLA does Enterprise include?</div>
          <div class="chip">Which support channel do Enterprise customers get?</div>
        </div>

        <div class="card qcard">
          <div class="who">HL</div>
          <input id="q" placeholder="Ask a question \u2014 or continue the thread with a follow-up\u2026" />
          <button class="btn" id="ask">Ask</button>
        </div>

        <div class="grid2">
          <div class="card sec">
            <h3>Coverage map</h3>
            <div class="hint">Chunks per source document in the index.</div>
            <div id="covList"></div>
          </div>
          <div class="card sec">
            <h3>Recent traces</h3>
            <div class="hint">Each query is logged with its top source and latency.</div>
            <table>
              <thead><tr><th>Query</th><th class="num">Top source</th><th class="num">ms</th></tr></thead>
              <tbody id="traceBody"><tr><td colspan="3" style="color:#63718c">No traces yet this session.</td></tr></tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="view" id="view-evals">
        <div class="head">
          <div>
            <h2>Evaluations</h2>
            <div class="sub">Retrieval benchmark over the seeded support corpus \u2014 rerun on every commit.</div>
          </div>
          <div class="spacer"></div>
          <button class="btn" id="rerun">Re-run benchmark</button>
        </div>
        <div class="card sec" style="margin-bottom:14px">
          <h3>Signal ablation</h3>
          <div class="hint" id="ablHint">One index, six ranking systems \u2014 verbatim questions vs customer-voice paraphrases.</div>
          <table>
            <thead><tr><th>Ranking system</th><th class="num">verbatim hit@5</th><th class="num">verbatim MRR</th><th class="num">verbatim cite@1</th><th class="num">paraphrase hit@5</th><th class="num">paraphrase MRR</th><th class="num">paraphrase cite@1</th></tr></thead>
            <tbody id="ablBody"></tbody>
          </table>
        </div>
        <div class="card sec" style="margin-bottom:14px">
          <h3>Chunking ablation</h3>
          <div class="hint" id="chunkHint">Same documents and weights \u2014 only the cut changes. Rerank off so the cut is the only variable.</div>
          <table>
            <thead><tr><th>Strategy</th><th class="num">chunks</th><th class="num">verbatim hit@5</th><th class="num">verbatim MRR</th><th class="num">paraphrase hit@5</th><th class="num">paraphrase MRR</th></tr></thead>
            <tbody id="chunkBody"></tbody>
          </table>
        </div>
        <div class="card sec" style="margin-bottom:14px">
          <h3>Input guardrails</h3>
          <div class="hint" id="guardHint">\u2014</div>
        </div>
        <div class="card sec" style="margin-bottom:14px">
          <h3>Multi-turn follow-ups</h3>
          <div class="hint" id="fuHint">A follow-up fragment (&ldquo;and monthly?&rdquo;) retrieved on its own vs fused with the previous question.</div>
          <table>
            <thead><tr><th>Case</th><th>Follow-up</th><th class="num">naive rank</th><th class="num">fused rank</th><th>rewrite</th></tr></thead>
            <tbody id="fuBody"></tbody>
          </table>
        </div>
        <div class="card sec" style="margin-bottom:14px">
          <h3>Benchmark results</h3>
          <div class="hint" id="evalHint">\u2014</div>
          <table>
            <thead><tr><th>Case</th><th>Question</th><th class="num">Rank</th><th class="num">Top score</th><th class="num">ms</th><th class="num">Pass</th></tr></thead>
            <tbody id="evalBody"></tbody>
          </table>
        </div>
      </section>

      <section class="view" id="view-sources">
        <div class="head">
          <div>
            <h2>Sources</h2>
            <div class="sub">Every answer is bounded by these documents. Add or remove them any time \u2014 the index rebuilds instantly.</div>
          </div>
        </div>
        <div class="grid2">
          <div class="card sec">
            <h3>Add a document</h3>
            <div class="hint">Markdown or plain text. Headings become the citation trail.</div>
            <form class="form" id="ingestForm">
              <label for="ingName">Source name</label>
              <input type="text" id="ingName" placeholder="support/returns.md" autocomplete="off" />
              <label for="ingText">Document text</label>
              <textarea id="ingText" placeholder="# Returns policy&#10;&#10;Annual subscribers can request a refund within 30 days."></textarea>
              <div class="actions">
                <button class="btn" type="submit" id="ingBtn">Add to index</button>
                <span class="note" id="ingNote">chunked + embedded locally \u2014 nothing leaves the box</span>
              </div>
              <div class="drop" id="ingDrop">or drop a .md / .txt file here</div>
              <input type="file" id="ingFile" accept=".md,.markdown,.txt" style="display:none" />
            </form>
          </div>
          <div class="card sec" id="sourcesCard">
            <h3>Indexed documents</h3>
            <div class="hint" id="srcHint">markdown \u00b7 chunked with overlap, each chunk embedded locally</div>
            <div id="srcList"></div>
          </div>
        </div>
      </section>

      <section class="view" id="view-traces">
        <div class="head">
          <div><h2>Traces</h2><div class="sub">Session-level retrieval log: question, chosen source, score, latency.</div></div>
        </div>
        <div class="card sec"><h3>Query history</h3><div class="hint" id="traceHint">Server-side ring buffer of the last 200 questions.</div><table><thead><tr><th>Question</th><th>Top source</th><th class="num">Score</th><th class="num">ms</th><th class="num">chars</th><th class="num">feedback</th></tr></thead><tbody id="traceBody2"></tbody></table></div>
      </section>
    </div>
  </main>

  <aside class="rail">
    <div class="rhead"><b>Evidence</b><span class="c" id="evCount">0 chunks</span></div>
    <div id="evList"><div class="empty">Retrieved chunks appear here with their vector, BM25 and coverage scores \u2014 the same numbers that decided the ranking.</div></div>

    <div class="qcard2">
      <div class="h"><b>Retrieval quality</b><span id="evalStamp">\u2014</span></div>
      <div class="tiles">
        <div class="tile good"><div class="lab">Hit@5</div><div class="val" id="mHit">\u2014</div></div>
        <div class="tile"><div class="lab">MRR</div><div class="val" id="mMrr">\u2014</div></div>
        <div class="tile"><div class="lab">Citation@1</div><div class="val" id="mCit">\u2014</div></div>
        <div class="tile"><div class="lab">Refusal</div><div class="val" id="mRef">\u2014</div></div>
      </div>
      <div class="qfoot"><span>p50 <b id="mP50">\u2014</b></span><span>p95 <b id="mP95">\u2014</b></span><span><b id="mCases">\u2014</b> cases</span></div>
    </div>
  </aside>

</div>

<script>
var $ = function(id){ return document.getElementById(id); };
var state = { traces: [], overview: null };

function esc(s){
  return String(s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;');
}
function pct(v){ return Math.round(v * 100) + '%'; }
function clamp01(v){ return Math.max(0, Math.min(1, v)); }

function setView(name){
  var views = ['playground','evals','sources','traces'];
  for (var i = 0; i < views.length; i++){
    $('view-' + views[i]).className = 'view' + (views[i] === name ? ' on' : '');
  }
  var items = document.querySelectorAll('.item[data-view]');
  for (var j = 0; j < items.length; j++){
    items[j].className = 'item' + (items[j].getAttribute('data-view') === name ? ' on' : '');
  }
  $('crumbB').textContent = name.charAt(0).toUpperCase() + name.slice(1);
}
var navItems = document.querySelectorAll('.item[data-view]');
for (var ni = 0; ni < navItems.length; ni++){
  navItems[ni].addEventListener('click', function(){ setView(this.getAttribute('data-view')); });
}

function meter(label, value, color){
  var w = Math.round(clamp01(value) * 100);
  return '<div class="meter"><span class="k">' + label + '</span><span class="t"><i style="width:' + w + '%;background:' + color + '"></i></span><span class="v">' + value.toFixed(2) + '</span></div>';
}

function renderEvidence(cites){
  $('evCount').textContent = cites.length + (cites.length === 1 ? ' chunk' : ' chunks');
  if (!cites.length){
    $('evList').innerHTML = '<div class="empty">No chunk cleared the relevance floor for this question \u2014 the copilot declines instead of guessing.</div>';
    return;
  }
  var html = '';
  for (var i = 0; i < cites.length; i++){
    var c = cites[i];
    html += '<div class="ev" data-ev="' + (i + 1) + '">' +
      '<div class="top"><span class="rank">' + (i + 1) + '</span><span class="src">' + esc(c.source) + '</span><span class="score">' + c.score.toFixed(3) + '</span></div>' +
      '<p>' + esc(c.snippet) + '</p>' +
      '<div class="meters">' +
        meter('vector', c.vectorScore || 0, 'linear-gradient(90deg,#5b7cff,#8aa6ff)') +
        meter('bm25', c.lexicalScore || 0, 'linear-gradient(90deg,#34e3c4,#7ef0dd)') +
        meter('evidence', c.evidence || 0, 'linear-gradient(90deg,#c9a2ff,#8aa6ff)') +
      '</div></div>';
  }
  $('evList').innerHTML = html;
}

function renderAnswerInto(el, text, streaming){
  var out = '';
  var i = 0;
  while (i < text.length){
    var ch = text.charAt(i);
    if (ch === '['){
      var j = i + 1, num = '';
      while (j < text.length && text.charAt(j) >= '0' && text.charAt(j) <= '9'){ num += text.charAt(j); j++; }
      if (num && text.charAt(j) === ']'){
        out += '<span class="cite-chip" data-ref="' + num + '">' + num + '</span>';
        i = j + 1;
        continue;
      }
    }
    out += esc(ch);
    i++;
  }
  if (streaming) out += '<span class="caret"></span>';
  el.innerHTML = out;
}

function renderCiteRowInto(el, cites){
  var html = '';
  for (var i = 0; i < cites.length; i++){
    html += '<div class="srchip" data-ref="' + cites[i].ref + '"><i>' + cites[i].ref + '</i>' + esc(cites[i].source) + '<span class="s">hybrid ' + cites[i].score.toFixed(2) + '</span></div>';
  }
  el.innerHTML = html;
}

function renderTraces(){
  var body = '';
  for (var i = 0; i < state.traces.length; i++){
    var t = state.traces[i];
    var signal = t.feedback === 'up' ? 'useful' : t.feedback === 'down' ? 'flagged' : (t.degraded ? 'fallback' : '\u2014');
    body += '<tr><td>' + esc(t.q.length > 46 ? t.q.slice(0, 45) + '\u2026' : t.q) + '</td><td>' + esc(t.src || '\u2014') + '</td><td class="num">' + t.score.toFixed(2) + '</td><td class="num">' + Math.round(t.ms) + '</td><td class="num">' + (t.chars || 0) + '</td><td class="num ' + (t.feedback === 'down' ? 'no' : '') + '">' + signal + '</td></tr>';
  }
  if (!body) body = '<tr><td colspan="6" style="color:#63718c">No traces yet this session.</td></tr>';
  $('traceBody2').innerHTML = body;
  var mini = '';
  for (var k = 0; k < Math.min(4, state.traces.length); k++){
    var m = state.traces[k];
    mini += '<tr><td>' + esc(m.q.length > 40 ? m.q.slice(0, 39) + '\u2026' : m.q) + '</td><td class="num">' + esc(m.src || '\u2014') + '</td><td class="num">' + Math.round(m.ms) + '</td></tr>';
  }
  if (!mini) mini = '<tr><td colspan="3" style="color:#63718c">No traces yet this session.</td></tr>';
  $('traceBody').innerHTML = mini;
}

function renderOverview(o){
  state.overview = o;
  $('statBig').textContent = o.docs + ' docs \u00b7 ' + o.chunks + ' chunks';
  $('statSub').textContent = 'embedder: ' + o.embedder;
  $('statMode').textContent = o.retrievalMode;
  $('pillEval').textContent = o.eval.cases + ' cases';

  $('mHit').innerHTML = pct(o.eval.hitAtK);
  $('mMrr').innerHTML = o.eval.mrr.toFixed(2);
  $('mCit').innerHTML = pct(o.eval.citationPrecision);
  $('mRef').innerHTML = pct(o.eval.refusalAccuracy);
  $('mP50').textContent = o.eval.p50Ms.toFixed(1) + ' ms';
  $('mP95').textContent = o.eval.p95Ms.toFixed(1) + ' ms';
  $('mCases').textContent = o.eval.cases;
  $('evalStamp').textContent = o.eval.answerable + ' answerable + ' + (o.eval.cases - o.eval.answerable) + ' negative';

  var maxChunks = 1;
  for (var s = 0; s < o.sources.length; s++) maxChunks = Math.max(maxChunks, o.sources[s].chunks);
  var cov = '';
  var src = '';
  for (var i = 0; i < o.sources.length; i++){
    var d = o.sources[i];
    cov += '<div class="srcrow"><span class="fn">' + esc(d.source) + '</span><span class="bar"><i style="width:' + Math.round(d.chunks / maxChunks * 100) + '%"></i></span><span class="n">' + d.chunks + '</span></div>';
    src += '<div class="srcrow"><span class="fn">' + esc(d.source) + '</span><span class="n">' + d.chunks + ' chunks</span><button class="del" data-source="' + esc(d.source) + '" title="Remove from index">remove</button></div>';
  }
  $('covList').innerHTML = cov;
  $('srcList').innerHTML = src;
  $('srcHint').textContent = o.docs + ' documents \u00b7 ' + o.chunks + ' chunks \u00b7 ' + o.embedder;
  $('evalHint').textContent = o.eval.cases + ' cases \u00b7 k=' + o.eval.k + ' \u00b7 hit@5 ' + pct(o.eval.hitAtK) + ' \u00b7 mrr ' + o.eval.mrr.toFixed(2) + ' \u00b7 coverage ' + pct(o.eval.answerCoverage) + ' \u00b7 refusal ' + pct(o.eval.refusalAccuracy);

  var rows = '';
  for (var r = 0; r < o.eval.results.length; r++){
    var c = o.eval.results[r];
    rows += '<tr><td>' + esc(c.id) + '</td><td>' + esc(c.question) + '</td><td class="num">' + (c.rank === null ? '\u2014' : c.rank) + '</td><td class="num">' + c.topScore.toFixed(2) + '</td><td class="num">' + Math.round(c.latencyMs) + '</td><td class="num ' + (c.passed ? 'ok' : 'no') + '">' + (c.passed ? 'pass' : 'fail') + '</td></tr>';
  }
  $('evalBody').innerHTML = rows;

  var abl = o.ablation || [];
  var ablRows = '';
  for (var a = 0; a < abl.length; a++){
    var row = abl[a];
    var shipped = row.id === 'hybrid-rerank';
    ablRows += '<tr' + (shipped ? ' style="background:rgba(46,230,192,.04)"' : '') + '><td><b>' + esc(row.label) + '</b><div style="color:#5b6a84;font-size:11px">' + esc(row.note) + '</div></td>' +
      '<td class="num">' + pct(row.verbatim.hitAtK) + '</td><td class="num">' + row.verbatim.mrr.toFixed(2) + '</td><td class="num">' + pct(row.verbatim.citationAt1) + '</td>' +
      '<td class="num">' + pct(row.paraphrase.hitAtK) + '</td><td class="num">' + row.paraphrase.mrr.toFixed(2) + '</td><td class="num">' + pct(row.paraphrase.citationAt1) + '</td></tr>';
  }
  $('ablBody').innerHTML = ablRows || '<tr><td colspan="7" style="color:#63718c">benchmark not loaded</td></tr>';

  var chunking = o.chunking || [];
  var chunkRows = '';
  for (var k = 0; k < chunking.length; k++){
    var ch = chunking[k];
    var best = ch.strategy === 'heading';
    chunkRows += '<tr' + (best ? ' style="background:rgba(46,230,192,.04)"' : '') + '><td><b>' + esc(ch.strategy) + '</b></td><td class="num">' + ch.chunks + '</td>' +
      '<td class="num">' + pct(ch.verbatim.hitAtK) + '</td><td class="num">' + ch.verbatim.mrr.toFixed(2) + '</td>' +
      '<td class="num">' + pct(ch.paraphrase.hitAtK) + '</td><td class="num">' + ch.paraphrase.mrr.toFixed(2) + '</td></tr>';
  }
  $('chunkBody').innerHTML = chunkRows || '<tr><td colspan="6" style="color:#63718c">benchmark not loaded</td></tr>';

  var fu = o.followUps || null;
  if (fu && fu.rows){
    var fuRows = '';
    for (var f = 0; f < fu.rows.length; f++){
      var q = fu.rows[f];
      var negCase = q.source === null;
      var nRank = q.naiveRank === null ? (negCase ? (q.naiveRefused ? 'refused' : 'wrong') : '\u2014') : q.naiveRank;
      var fRank = q.fusedRank === null ? (negCase ? (q.fusedRefused ? 'refused' : 'wrong') : '\u2014') : q.fusedRank;
      fuRows += '<tr><td>' + esc(q.id) + '</td><td>' + esc(q.followUp) + '</td>' +
        '<td class="num">' + nRank + '</td><td class="num">' + fRank + '</td>' +
        '<td>' + (q.rewritten ? '<span style="color:#2ee6c0;background:rgba(46,230,192,.08);padding:1px 7px;border-radius:6px;white-space:nowrap">' + esc(q.rewriteReason) + '</span>' : '<span style="color:#63718c">as-is</span>') + '</td></tr>';
    }
    $('fuBody').innerHTML = fuRows;
    $('fuHint').innerHTML = fu.positives + ' positive + ' + fu.negatives + ' negative follow-ups \u00b7 ' +
      '<b>hit@1 ' + pct(fu.naiveHitAt1) + ' \u2192 ' + pct(fu.fusedHitAt1) + '</b> \u00b7 ' +
      'hit@5 ' + pct(fu.naiveHitAtK) + ' \u2192 ' + pct(fu.fusedHitAtK) + ' \u00b7 ' +
      'negative refusals ' + fu.fusedNegativesRefused + '/' + fu.negatives + ' \u00b7 p50 ' + fu.p50Ms.toFixed(1) + ' ms';
  }

  var guard = o.guard || {};
  $('guardHint').textContent =
    (guard.poisonedChunks || 0) + ' chunk(s) quarantined at ingest \u00b7 ' + (guard.policy || '') + ' \u00b7 ' + (guard.pii || '');
}

async function loadOverview(){
  var res = await fetch('/api/overview');
  renderOverview(await res.json());
}

async function loadTraces(){
  try {
    var res = await fetch('/api/traces');
    var data = await res.json();
    state.traces = data.traces.map(function(t){ return { q: t.question, src: t.topSource, score: t.topScore, ms: t.totalMs, chars: t.tokens, feedback: t.feedback, degraded: t.degraded }; });
    renderTraces();
    $('traceHint').textContent = data.count + ' questions \u00b7 retrieval p50 ' + data.p50Ms.toFixed(1) + ' ms \u00b7 p95 ' + data.p95Ms.toFixed(1) + ' ms \u00b7 server-side ring buffer';
  } catch (err) {}
}

var WELCOME = '<div class="welcome" id="welcome"><div class="wt">Ask a follow-up, not just a question.</div>' +
  '<div class="ws">Try \u201cWhat uptime SLA does Enterprise include?\u201d then \u201cWhat about Team?\u201d \u2014 the second turn is fused into a standalone query you can inspect, and every citation is one click from its evidence.</div></div>';

function newChat(){
  state.sessionId = null;
  state.traceId = null;
  $('thread').innerHTML = WELCOME;
  $('sessionTag').textContent = 'new conversation';
  renderEvidence([]);
  $('q').value = '';
  $('q').focus();
}

function addTurn(question){
  var welcome = $('welcome');
  if (welcome) welcome.parentNode.removeChild(welcome);
  var turn = document.createElement('div');
  turn.className = 'turn';
  turn.innerHTML =
    '<div class="qline"><span class="who">HL</span><div><div class="qtext"></div><div class="rewrote" style="display:none"></div></div></div>' +
    '<div class="card answer">' +
      '<div class="alabel"><span>Grounded answer</span><span class="ameta">retrieving\u2026</span></div>' +
      '<div class="atext"><span style="color:#63718c">Searching the index\u2026</span></div>' +
      '<div class="usage"></div>' +
      '<div class="fbrow" style="display:none"><span>Was this answer right?</span>' +
        '<button class="fb" data-verdict="up" type="button">Yes</button>' +
        '<button class="fb" data-verdict="down" type="button">No</button>' +
        '<span class="fbn"></span></div>' +
      '<div class="cite-row"></div>' +
    '</div>';
  turn.querySelector('.qtext').textContent = question;
  $('thread').appendChild(turn);
  return turn;
}

function spotlight(ref){
  var card = document.querySelector('.ev[data-ev="' + ref + '"]');
  if (!card) return;
  card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  card.classList.remove('flash');
  void card.offsetWidth;
  card.classList.add('flash');
}

async function ask(message){
  if (!message) return;
  $('ask').disabled = true;
  var turn = addTurn(message);
  var answerEl = turn.querySelector('.atext');
  var metaEl = turn.querySelector('.ameta');
  var citeRow = turn.querySelector('.cite-row');
  var fbRow = turn.querySelector('.fbrow');
  var fbNote = turn.querySelector('.fbn');
  var usageEl = turn.querySelector('.usage');
  var rewroteEl = turn.querySelector('.rewrote');
  turn.scrollIntoView({ block: 'end' });
  var started = performance.now();
  var answer = '';
  var cites = null;
  var degraded = false;
  var traceId = null;
  try {
    var res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: message, sessionId: state.sessionId }) });
    var reader = res.body.getReader();
    var dec = new TextDecoder();
    var buf = '';
    for (;;){
      var step = await reader.read();
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      var idx = buf.indexOf('\\n\\n');
      while (idx >= 0){
        var frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        var lines = frame.split('\\n');
        for (var li = 0; li < lines.length; li++){
          var line = lines[li];
          if (line.indexOf('data:') !== 0) continue;
          var data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          var obj = null;
          try { obj = JSON.parse(data); } catch (err) { continue; }
          if (obj.type === 'context'){
            cites = obj.citations;
            traceId = obj.traceId || null;
            if (obj.sessionId) state.sessionId = obj.sessionId;
            if (obj.rewritten){
              rewroteEl.style.display = '';
              rewroteEl.innerHTML = 'interpreted as <b>' + esc(obj.standalone) + '</b><span class="why">' + esc(obj.reason) + '</span>' +
                (obj.suppressed ? '<span class="why">' + esc(obj.suppressed) + '</span>' : '');
            }
            renderEvidence(cites);
            renderCiteRowInto(citeRow, cites);
            metaEl.textContent = cites.length + ' sources \u00b7 retrieving';
          } else if (obj.type === 'token'){
            answer += obj.value;
            renderAnswerInto(answerEl, answer, true);
          } else if (obj.type === 'usage'){
            usageEl.textContent = 'retrieval ' + obj.retrievalMs + ' ms \u00b7 generation ' + obj.generationMs + ' ms \u00b7 ' +
              obj.estTokensIn + '/' + obj.estTokensOut + ' tok \u00b7 est. $' + obj.costUsd +
              (obj.metered ? '' : ' (offline, not billed)');
          } else if (obj.type === 'degraded'){
            degraded = true;
          }
        }
        idx = buf.indexOf('\\n\\n');
      }
    }
    renderAnswerInto(answerEl, answer || 'I could not find that in the indexed documents.', false);
    var ms = performance.now() - started;
    metaEl.textContent = (cites ? cites.length : 0) + ' sources \u00b7 ' + Math.round(ms) + ' ms \u00b7 ' + (degraded ? 'grounded \u00b7 extractive' : 'grounded');
    if (traceId){
      turn.dataset.trace = traceId;
      fbRow.style.display = 'flex';
      fbNote.textContent = 'logged to trace ' + traceId;
      state.traceId = traceId;
    }
    var sessionTurns = $('thread').querySelectorAll('.turn').length;
    $('sessionTag').textContent = (state.sessionId || 'session') + ' \u00b7 ' + sessionTurns + (sessionTurns === 1 ? ' turn' : ' turns');
    await loadTraces();
  } catch (err){
    answerEl.textContent = 'Request failed: ' + err.message;
  }
  $('ask').disabled = false;
  $('q').value = '';
  $('q').focus();
}

$('ask').addEventListener('click', function(){ ask($('q').value.trim()); });
$('newChat').addEventListener('click', function(){ newChat(); });

$('thread').addEventListener('click', async function(e){
  var target = e.target;
  var chip = target.closest ? target.closest('.cite-chip,.srchip') : null;
  if (chip){
    spotlight(chip.getAttribute('data-ref'));
    return;
  }
  var btn = target.closest ? target.closest('.fb') : null;
  if (!btn) return;
  var turn = btn.closest('.turn');
  var traceId = turn && turn.dataset.trace;
  if (!traceId) return;
  var verdict = btn.getAttribute('data-verdict');
  btn.className = 'fb on';
  try {
    await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: traceId, verdict: verdict }) });
    turn.querySelector('.fbn').textContent = verdict === 'up' ? 'thanks \u2014 marked useful' : 'thanks \u2014 flagged for review';
    await loadTraces();
  } catch (err) {
    turn.querySelector('.fbn').textContent = 'could not record feedback';
  }
});

$('q').addEventListener('keydown', function(e){ if (e.key === 'Enter'){ e.preventDefault(); ask($('q').value.trim()); } });

var samples = document.querySelectorAll('#samples .chip');
for (var si = 0; si < samples.length; si++){
  samples[si].addEventListener('click', function(){ $('q').value = this.textContent; ask(this.textContent); });
}

$('rerun').addEventListener('click', async function(){
  this.disabled = true;
  this.textContent = 'Running\u2026';
  await fetch('/api/eval', { method: 'POST' });
  await loadOverview();
  this.disabled = false;
  this.textContent = 'Re-run benchmark';
});

$('openIngest').addEventListener('click', function(){ setView('sources'); });

$('ingestForm').addEventListener('submit', async function(e){
  e.preventDefault();
  var source = $('ingName').value.trim() || 'document-' + Date.now() + '.md';
  var text = $('ingText').value;
  if (!text.trim()){
    $('ingNote').textContent = 'paste or drop some text first';
    return;
  }
  $('ingBtn').disabled = true;
  $('ingBtn').textContent = 'Indexing\u2026';
  try {
    var res = await fetch('/api/ingest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: source, text: text }) });
    var data = await res.json();
    if (data.error) throw new Error(data.error);
    $('ingNote').textContent = data.added + ' chunks indexed from ' + source;
    $('ingText').value = '';
    $('ingName').value = '';
    await loadOverview();
  } catch (err){
    $('ingNote').textContent = 'failed: ' + err.message;
  }
  $('ingBtn').disabled = false;
  $('ingBtn').textContent = 'Add to index';
});

$('ingDrop').addEventListener('click', function(){ $('ingFile').click(); });
$('ingDrop').addEventListener('dragover', function(e){ e.preventDefault(); this.style.borderColor = '#3b4f7a'; });
$('ingDrop').addEventListener('dragleave', function(){ this.style.borderColor = ''; });
$('ingDrop').addEventListener('drop', async function(e){
  e.preventDefault();
  this.style.borderColor = '';
  var f = e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files[0] : null;
  if (!f) return;
  $('ingName').value = f.name;
  $('ingText').value = await f.text();
});
$('ingFile').addEventListener('change', async function(){
  var f = this.files && this.files[0];
  if (!f) return;
  $('ingName').value = f.name;
  $('ingText').value = await f.text();
});

$('srcList').addEventListener('click', async function(e){
  var btn = e.target && e.target.closest ? e.target.closest('.del') : null;
  if (!btn) return;
  var source = btn.getAttribute('data-source');
  if (!window.confirm('Remove ' + source + ' from the index?')) return;
  btn.disabled = true;
  try {
    await fetch('/api/documents?source=' + encodeURIComponent(source), { method: 'DELETE' });
    await loadOverview();
  } catch (err){
    btn.disabled = false;
  }
});

loadOverview().then(function(){
  var demo = 'How long do annual subscribers have to request a refund?';
  $('q').value = demo;
  ask(demo);
});
loadTraces();

</script>
</body>
</html>`;
