// The project sets pop out of the pile and fill the screen; the billboards come down off their rigs
// and fill it too. Each one is a page that scrolls. Escape (or the off switch) sends it back.
(() => {
  const D = window.PAGES, $ = (s, r = document) => r.querySelector(s);
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ORDER = Object.keys(D.projects), BOARDS = Object.keys(D.experience);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  /* ---------- flying a box from one quad to another ---------- */
  function quadMatrix(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
    return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
  }
  const rectQuad = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  // the four corners of a (possibly rotated) element on screen
  function elQuad(el) {
    const r = el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const m = new DOMMatrix(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform);
    const a = Math.atan2(m.b, m.a), c = Math.cos(a), s = Math.sin(a), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  }
  function fly(el, w, h, q0, q1, ms) {
    return new Promise((done) => {
      if (RM) { el.style.transform = quadMatrix(w, h, q1); done(); return; }
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms), e = ease(t);
        el.style.transform = quadMatrix(w, h, q0.map((p, i) => [lerp(p[0], q1[i][0], e), lerp(p[1], q1[i][1], e)]));
        if (t < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, RM ? 0 : ms));

  /* ---------- shared bits ---------- */
  const links = (ls, cls) => ls.map(([t, u], i) => `<a class="${cls}${i === 0 ? ' is-main' : ''}" href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}<span aria-hidden="true"> ↗</span></a>`).join('');
  const ticker = (items) => { const run = items.map((s) => `<span>${esc(s)}</span>`).join('<i aria-hidden="true">✶</i>'); return `<div class="tick" aria-hidden="true"><div class="tick-run">${run}<i>✶</i>${run}<i>✶</i></div></div>`; };
  const flow = (items, cls) => `<ol class="${cls}">${items.map((s) => `<li><span>${esc(s)}</span></li>`).join('')}</ol>`;
  function chart(c) {
    if (c.type === 'flow') return flow(c.flow, 'cs-flow');
    const rows = c.bars.map(([l, v]) => {
      const pct = Math.min(100, Math.abs(v) / c.max * 100), val = c.unit === '£' ? '£' + v.toLocaleString('en-GB') : v + (c.unit || '');
      if (c.type === 'diverge') return `<li class="${v < 0 ? 'neg' : 'pos'}"><span class="cb-l">${esc(l)}</span><span class="cb-track"><span class="cb-bar" style="--p:${pct / 2}%"></span></span><span class="cb-v">${v > 0 ? '+' : ''}${v.toFixed(2)}</span></li>`;
      return `<li><span class="cb-l">${esc(l)}</span><span class="cb-track"><span class="cb-bar" style="--p:${pct}%"></span></span><span class="cb-v">${esc(val)}</span></li>`;
    }).join('');
    return `<ul class="cs-bars ${c.type}">${rows}</ul>${c.type === 'diverge' ? '<p class="cb-axis"><span>pulls population down</span><span>pushes it up</span></p>' : ''}`;
  }
  // numbers count up the first time they come into view
  function counters(root, scroller) {
    const els = root.querySelectorAll('[data-count]');
    const io = new IntersectionObserver((es) => es.forEach((en) => {
      if (!en.isIntersecting) return; io.unobserve(en.target);
      const el = en.target, txt = el.dataset.count, m = txt.match(/^([^\d]*)([\d,]*\.?\d+)(.*)$/);
      if (!m || RM) return;
      const [, pre, num, post] = m, dec = (num.split('.')[1] || '').length, target = parseFloat(num.replace(/,/g, '')), comma = num.includes(',');
      const t0 = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - t0) / 1100), v = target * (1 - Math.pow(1 - t, 3));
        let s = v.toFixed(dec); if (comma) s = Number(s).toLocaleString('en-GB', { minimumFractionDigits: dec, maximumFractionDigits: dec });
        el.textContent = pre + s + post; if (t < 1) requestAnimationFrame(tick); else el.textContent = txt;
      };
      requestAnimationFrame(tick);
    }), { root: scroller, threshold: 0.4 });
    els.forEach((el) => io.observe(el));
  }
  // parts of each section rise in as they enter
  function reveal(root, scroller) {
    const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { root: scroller, threshold: 0.12 });
    root.querySelectorAll('.rv').forEach((el, i) => { el.style.setProperty('--d', (i % 4) * 70 + 'ms'); io.observe(el); });
  }

  /* ---------- the project set ---------- */
  const caseEl = document.createElement('div');
  caseEl.className = 'case'; caseEl.hidden = true;
  caseEl.setAttribute('role', 'dialog'); caseEl.setAttribute('aria-modal', 'true'); caseEl.setAttribute('aria-labelledby', 'cs-title');
  caseEl.innerHTML = `
    <div class="case-tv">
      <div class="case-glass">
        <div class="case-scroll" tabindex="-1"><div class="case-body"></div></div>
        <div class="case-tube" aria-hidden="true"></div>
        <div class="case-line" aria-hidden="true"></div>
      </div>
      <div class="case-panel">
        <p class="case-ch" aria-hidden="true">CH <b>01</b></p>
        <div class="case-knobs" aria-hidden="true"><i></i><i></i></div>
        <div class="case-grille" aria-hidden="true"></div>
        <button class="case-off" type="button"><span class="case-off-k" aria-hidden="true"></span><span>Back</span><kbd>Esc</kbd></button>
      </div>
    </div>`;
  document.body.appendChild(caseEl);
  const tvBox = $('.case-tv', caseEl), scroller = $('.case-scroll', caseEl), body = $('.case-body', caseEl);
  let curTv = null, curId = null, busy = false;

  function renderProject(id) {
    const p = D.projects[id], i = ORDER.indexOf(id), nx = ORDER[(i + 1) % ORDER.length];
    $('.case-ch b', caseEl).textContent = p.ch;
    body.innerHTML = `
      <header class="cs-hero">
        <div class="cs-hero-l">
          <p class="cs-kind rv"><canvas class="cs-icon" aria-hidden="true"></canvas><span>Channel ${p.ch} · ${esc(p.kind)}</span></p>
          <h2 class="cs-title rv" id="cs-title">${esc(p.name)}</h2>
          <p class="cs-lede rv">${esc(p.lede)}</p>
          <div class="cs-links rv">${links(p.links, 'cs-btn')}</div>
        </div>
        <aside class="cs-signal rv" aria-label="Headline result">
          <strong data-count="${esc(p.signal[0])}">${esc(p.signal[0])}</strong><span>${esc(p.signal[1])}</span>
        </aside>
        <dl class="cs-meta rv">
          <div><dt>Year</dt><dd>${esc(p.year)}</dd></div><div><dt>My role</dt><dd>${esc(p.role)}</dd></div>
          <div><dt>Status</dt><dd>${esc(p.status)}</dd></div><div><dt>Built with</dt><dd>${esc(p.stack.slice(0, 4).join(', '))}</dd></div>
        </dl>
      </header>
      ${ticker(p.stack)}
      <section class="cs-sec cs-q">
        <h3 class="rv">The question</h3>
        <p class="cs-big rv">${esc(p.question)}</p>
        <p class="cs-text rv">${esc(p.context)}</p>
      </section>
      <section class="cs-sec cs-nums">
        <h3 class="rv">By the numbers</h3>
        <ul>${p.numbers.map(([n, l]) => `<li class="rv"><strong data-count="${esc(n)}">${esc(n)}</strong><span>${esc(l)}</span></li>`).join('')}</ul>
      </section>
      <section class="cs-sec cs-build">
        <h3 class="rv">How I built it</h3>
        <ol class="cs-steps">${p.steps.map(([t, d, tag]) => `<li class="rv"><h4>${esc(t)}</h4><p>${esc(d)}</p><p class="cs-tag">${esc(tag)}</p></li>`).join('')}</ol>
      </section>
      <section class="cs-sec cs-chart">
        <h3 class="rv">${esc(p.chart.title)}</h3>
        <p class="cs-text rv">${esc(p.chart.note)}</p>
        <div class="rv">${chart(p.chart)}</div>
      </section>
      <section class="cs-sec cs-two">
        <div><h3 class="rv">What's inside</h3><ul class="cs-list">${p.features.map((f) => `<li class="rv">${esc(f)}</li>`).join('')}</ul></div>
        <div><h3 class="rv">What I'd do next</h3><ul class="cs-list">${p.next.map((f) => `<li class="rv">${esc(f)}</li>`).join('')}</ul></div>
      </section>
      <footer class="cs-end">
        <p class="cs-end-h rv">${esc(p.name)}, end of transmission.</p>
        <div class="cs-links rv">${links(p.links, 'cs-btn')}</div>
        <div class="cs-nav rv">
          <button type="button" class="cs-next" data-go="${nx}"><span>Next channel</span><b>${esc(D.projects[nx].name)} ▸</b></button>
          <button type="button" class="cs-back">Back to the sewer <kbd>Esc</kbd></button>
        </div>
      </footer>`;
    // the set's own pixel picture, big
    const src = $(`.tv[data-project="${id}"] canvas[data-art]`), ic = $('.cs-icon', body);
    if (src) { ic.width = src.width; ic.height = src.height; ic.getContext('2d').drawImage(src, 0, 0); }
    $('.cs-next', body).addEventListener('click', () => switchChannel(nx));
    $('.cs-back', body).addEventListener('click', closeProject);
    scroller.scrollTop = 0;
    reveal(body, scroller); counters(body, scroller);
  }

  function frameRect() {
    const m = innerWidth < 760 ? 0 : Math.round(Math.min(innerWidth, innerHeight) * 0.025);
    return [m, m, innerWidth - m * 2, innerHeight - m * 2];
  }
  async function openProject(id, tv) {
    if (busy || !caseEl.hidden) return;
    busy = true; curTv = tv; curId = id; release();
    renderProject(id);
    const [x, y, w, h] = frameRect();
    Object.assign(tvBox.style, { width: w + 'px', height: h + 'px' });
    const q0 = elQuad(tv), q1 = rectQuad(x, y, w, h);
    tvBox.style.transform = quadMatrix(w, h, q0);
    caseEl.hidden = false; caseEl.classList.add('flying'); document.body.classList.add('paged');
    tv.style.visibility = 'hidden';
    await fly(tvBox, w, h, q0, q1, 720);
    caseEl.classList.remove('flying'); caseEl.classList.add('on');
    await wait(420);
    scroller.focus({ preventScroll: true });
    busy = false;
  }
  async function closeProject() {
    if (busy || caseEl.hidden) return;
    busy = true;
    caseEl.classList.remove('on'); caseEl.classList.add('off');
    await wait(340);
    caseEl.classList.add('flying');
    const [x, y, w, h] = frameRect(), q1 = rectQuad(x, y, w, h);
    const back = curTv && curTv.offsetParent ? elQuad(curTv) : null;
    if (back) await fly(tvBox, w, h, q1, back, 600);
    caseEl.hidden = true; caseEl.classList.remove('flying', 'off'); document.body.classList.remove('paged');
    if (curTv) { curTv.style.visibility = ''; curTv.focus({ preventScroll: true }); }
    busy = false;
  }
  // changing channel: static, then the next project, without leaving the screen
  async function switchChannel(id) {
    if (busy) return;
    busy = true;
    caseEl.classList.add('static');
    await wait(260);
    if (curTv) curTv.style.visibility = '';
    curTv = $(`.tv[data-project="${id}"]`); curId = id;
    if (curTv) curTv.style.visibility = 'hidden';
    renderProject(id);
    await wait(200);
    caseEl.classList.remove('static');
    busy = false;
  }
  $('.case-off', caseEl).addEventListener('click', closeProject);
  for (const tv of document.querySelectorAll('.tv[data-project]')) {
    tv.setAttribute('aria-label', `${tv.querySelector('.tv-name').textContent}: open the project`);
    tv.setAttribute('aria-haspopup', 'dialog');
    tv.addEventListener('click', () => openProject(tv.dataset.project, tv));
  }

  /* ---------- the billboard ---------- */
  const bill = document.createElement('div');
  bill.className = 'bill'; bill.hidden = true;
  bill.setAttribute('role', 'dialog'); bill.setAttribute('aria-modal', 'true'); bill.setAttribute('aria-labelledby', 'bl-title');
  bill.innerHTML = `
    <div class="bill-face"><canvas class="bill-snap" aria-hidden="true"></canvas><div class="bill-leds" aria-hidden="true"></div></div>
    <div class="bill-scroll" tabindex="-1"><div class="bill-body"></div></div>
    <button class="bill-off" type="button">Back to the street <kbd>Esc</kbd></button>`;
  document.body.appendChild(bill);
  const face = $('.bill-face', bill), snap = $('.bill-snap', bill), bScroll = $('.bill-scroll', bill), bBody = $('.bill-body', bill);
  let curBoard = null;

  function renderBoard(id) {
    const x = D.experience[id], i = BOARDS.indexOf(id), nx = BOARDS[(i + 1) % BOARDS.length];
    bill.dataset.co = id;
    bBody.innerHTML = `
      <header class="bl-hero">
        <figure class="bl-board rv" aria-hidden="true">
          <div class="bl-lamps"><i></i><i></i><i></i><i></i></div>
          <div class="bl-sign"><p class="bl-sign-name">${esc(x.sign[0])}</p><p class="bl-sign-tag">${esc(x.sign[1])}</p></div>
        </figure>
        <div class="bl-id">
          <p class="bl-kind rv">${esc(x.kind)} · ${esc(x.where)}</p>
          <h2 class="bl-title rv" id="bl-title">${esc(x.role)}</h2>
          <p class="bl-lede rv">${esc(x.lede)}</p>
          <div class="bl-links rv">${links(x.links, 'bl-btn')}</div>
        </div>
      </header>
      ${ticker(x.tools.concat([x.name]))}
      <section class="bl-sec bl-about">
        <h3 class="rv">The company</h3>
        <p class="bl-big rv">${esc(x.about)}</p>
        <ul class="bl-stats">${x.stats.map(([n, l]) => `<li class="rv"><strong data-count="${esc(n)}">${esc(n)}</strong><span>${esc(l)}</span></li>`).join('')}</ul>
        <p class="bl-note rv">${esc(x.statsNote)}</p>
        <ul class="bl-badges">${x.badges.map((b) => `<li class="rv">${esc(b)}</li>`).join('')}</ul>
      </section>
      <section class="bl-sec bl-work">
        <h3 class="rv">My work</h3>
        <ul class="bl-list">${x.work.map((w) => `<li class="rv">${esc(w)}</li>`).join('')}</ul>
      </section>
      <section class="bl-sec bl-flowsec">
        <h3 class="rv">${esc(x.flowTitle)}</h3>
        <div class="rv">${flow(x.flow, 'bl-flow')}</div>
      </section>
      <section class="bl-sec bl-how">
        <h3 class="rv">How I made it</h3>
        <ol class="bl-steps">${x.process.map(([t, d]) => `<li class="rv"><h4>${esc(t)}</h4><p>${esc(d)}</p></li>`).join('')}</ol>
      </section>
      <section class="bl-sec bl-tools">
        <h3 class="rv">Tools</h3>
        <ul class="bl-badges">${x.tools.map((b) => `<li class="rv">${esc(b)}</li>`).join('')}</ul>
      </section>
      <footer class="bl-end">
        <p class="bl-end-h rv">${esc(x.name)}</p>
        <div class="bl-links rv">${links(x.links, 'bl-btn')}</div>
        <div class="bl-nav rv">
          <button type="button" class="bl-next"><span>Next billboard</span><b>${esc(D.experience[nx].name)} ▸</b></button>
          <button type="button" class="bl-back">Back to the street <kbd>Esc</kbd></button>
        </div>
      </footer>`;
        $('.bl-next', bBody).addEventListener('click', () => switchBoard(nx));
    $('.bl-back', bBody).addEventListener('click', closeBoard);
    bScroll.scrollTop = 0;
    reveal(bBody, bScroll); counters(bBody, bScroll);
  }
  function boardQuad(el) {
    const q = JSON.parse(el.dataset.q || 'null'), st = el.offsetParent?.getBoundingClientRect();
    if (!q || !st) return elQuad(el);
    return q.map(([x, y]) => [x + st.left, y + st.top]);
  }
  async function openBoard(id, el) {
    if (busy || !bill.hidden) return;
    busy = true; curBoard = el; release();
    renderBoard(id);
    const src = $('.bb-px', el);
    if (src && src.width) { snap.width = src.width; snap.height = src.height; snap.getContext('2d').drawImage(src, 0, 0); }
    const w = innerWidth, h = innerHeight, q0 = boardQuad(el), q1 = rectQuad(0, 0, w, h);
    Object.assign(face.style, { width: w + 'px', height: h + 'px', transform: quadMatrix(w, h, q0) });
    bill.hidden = false; bill.classList.add('flying'); document.body.classList.add('paged');
    el.style.visibility = 'hidden';
    await fly(face, w, h, q0, q1, 760);
    bill.classList.remove('flying'); bill.classList.add('on');
    await wait(500);
    bScroll.focus({ preventScroll: true });
    busy = false;
  }
  async function closeBoard() {
    if (busy || bill.hidden) return;
    busy = true;
    bill.classList.remove('on'); bill.classList.add('flying');
    await wait(380);
    const w = innerWidth, h = innerHeight;
    if (curBoard && curBoard.dataset.q) await fly(face, w, h, rectQuad(0, 0, w, h), boardQuad(curBoard), 620);
    bill.hidden = true; bill.classList.remove('flying'); document.body.classList.remove('paged');
    if (curBoard) { curBoard.style.visibility = ''; curBoard.focus({ preventScroll: true }); }
    busy = false;
  }
  async function switchBoard(id) {
    if (busy) return;
    busy = true;
    bill.classList.add('static');
    await wait(260);
    if (curBoard) curBoard.style.visibility = '';
    curBoard = $(`#bb-${id}`);
    if (curBoard) {
      curBoard.style.visibility = 'hidden';
      const src = $('.bb-px', curBoard); if (src && src.width) { snap.width = src.width; snap.height = src.height; snap.getContext('2d').drawImage(src, 0, 0); }
    }
    renderBoard(id);
    await wait(200);
    bill.classList.remove('static');
    busy = false;
  }
  $('.bill-off', bill).addEventListener('click', closeBoard);
  for (const id of BOARDS) {
    const el = $(`#bb-${id}`); if (!el) continue;
    el.setAttribute('aria-haspopup', 'dialog');
    el.addEventListener('click', (e) => { e.preventDefault(); openBoard(id, el); });
  }

  /* ---------- while a page is open the game does not hear the keys ---------- */
  function release() { for (const code of ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'ShiftLeft', 'ShiftRight']) dispatchEvent(new KeyboardEvent('keyup', { code })); }
  addEventListener('keydown', (e) => {
    const open = !caseEl.hidden ? 'case' : !bill.hidden ? 'bill' : null;
    if (!open) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); (open === 'case' ? closeProject : closeBoard)(); }
    // keep Tab inside the open page
    if (e.key === 'Tab') {
      const root = open === 'case' ? caseEl : bill, f = [...root.querySelectorAll('a[href], button')].filter((n) => n.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  }, true);
})();
