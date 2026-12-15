/* DOM/CSS 与 Canvas 2D 的中文文字基准
   指标：初始渲染、逐字更新、长文滚动、堆内存、绘制表面、输入法事件、可访问文本。 */
(function () {
  const DATA = window.PROTO_DATA || { longText: '' };
  const params = new URLSearchParams(location.search);
  const $ = (id) => document.getElementById(id);
  const FONT = '"Flipside Text SC", "Source Han Serif SC", "Noto Serif SC", "Songti SC", serif';
  const SIZE = 20;
  const LH = 32.4;
  const TARGET_CHARS = 6000;
  const FULL_CHARS = 20000;
  const baseText = String(DATA.longText || '报到那天下了雨。宿舍在六楼，没有电梯。').repeat(60);
  const longText = baseText.slice(0, FULL_CHARS);
  const typeText = baseText.slice(0, TARGET_CHARS);

  function esc(v) {
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function median(arr) {
    const a = arr.slice().sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)] || 0;
  }

  function p95(arr) {
    const a = arr.slice().sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(a.length * 0.95))] || 0;
  }

  function round(n) {
    return Math.round(n * 100) / 100;
  }

  function nextFrame() {
    return new Promise((r) => requestAnimationFrame(() => r()));
  }

  async function idle() {
    await nextFrame();
    await nextFrame();
  }

  function heapMB() {
    return performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null;
  }

  function gc() {
    if (typeof window.gc === 'function') {
      window.gc();
      return true;
    }
    return false;
  }

  async function measureFrames(fn, frames) {
    const work = [];
    const intervals = [];
    let last = 0;
    let i = 0;
    await new Promise((resolve) => {
      const step = (ts) => {
        if (last) intervals.push(ts - last);
        last = ts;
        const t0 = performance.now();
        fn(i);
        work.push(performance.now() - t0);
        i += 1;
        if (i < frames) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    return {
      workAvg: round(work.reduce((a, b) => a + b, 0) / work.length),
      workP95: round(p95(work)),
      workMax: round(Math.max.apply(null, work)),
      frameAvg: round(intervals.reduce((a, b) => a + b, 0) / intervals.length),
      frameP95: round(p95(intervals)),
      dropped: intervals.filter((dt) => dt > 20).length,
      frames: intervals.length
    };
  }

  /* ================= DOM ================= */

  const host = $('dom-host');

  function domRender(text) {
    const parts = [];
    const step = 500;
    for (let i = 0; i < text.length; i += step) parts.push(text.slice(i, i + step));
    host.innerHTML = parts.map((p) => '<p>' + esc(p) + '</p>').join('');
    host.scrollTop = 0;
    host.getBoundingClientRect();
    void host.scrollHeight;
  }

  async function runDom() {
    $('status').textContent = '运行 DOM 基准…';
    await idle();
    gc();
    const before = heapMB();

    const initial = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = performance.now();
      domRender(longText);
      const t1 = performance.now();
      initial.push(t1 - t0);
      await idle();
    }
    const nodes = host.querySelectorAll('*').length;
    const after = heapMB();

    // 逐字更新：更新一个文本节点，并强制一次布局
    host.innerHTML = '<p id="tw"></p>';
    const tw = $('tw');
    const type = await measureFrames((i) => {
      const n = Math.floor(((i + 1) / 180) * typeText.length);
      tw.textContent = typeText.slice(0, n);
      void host.scrollHeight;
    }, 180);

    // 长文滚动
    domRender(longText);
    const scroll = await measureFrames(() => {
      host.scrollTop += 6;
      void host.scrollTop;
    }, 180);

    host.scrollTop = 0;
    const mem = after != null && before != null ? after - before : null;
    return {
      initialMs: round(median(initial)),
      typewriter: type,
      scroll,
      memoryMB: mem == null ? null : round(mem),
      nodes,
      surfaceMB: null
    };
  }

  /* ================= Canvas ================= */

  const canvas = $('bench-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  let cw = 0;
  let ch = 0;
  let dpr = 1;

  function setupCanvas() {
    dpr = Math.max(1, window.devicePixelRatio || 1);
    cw = canvas.clientWidth;
    ch = canvas.clientHeight;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '400 ' + SIZE + 'px ' + FONT;
    ctx.textBaseline = 'top';
  }

  function wrapCanvas(text, maxWidth) {
    ctx.font = '400 ' + SIZE + 'px ' + FONT;
    const lines = [];
    const starts = [];
    let line = '';
    let width = 0;
    let start = 0;
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i += 1) {
      const c = chars[i];
      const cw2 = ctx.measureText(c).width;
      if (width + cw2 > maxWidth && line) {
        lines.push(line);
        starts.push(start);
        line = c;
        width = cw2;
        start = i;
      } else {
        line += c;
        width += cw2;
      }
    }
    if (line) {
      lines.push(line);
      starts.push(start);
    }
    return { lines, starts };
  }

  function drawCanvasLayout(layout, scrollY, revealChars) {
    ctx.fillStyle = '#090c09';
    ctx.fillRect(0, 0, cw, ch);
    ctx.font = '400 ' + SIZE + 'px ' + FONT;
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(243,236,218,0.92)';
    const pad = 14;
    const start = Math.max(0, Math.floor((scrollY - pad) / LH));
    const end = Math.min(layout.lines.length, start + Math.ceil(ch / LH) + 2);
    for (let i = start; i < end; i += 1) {
      const y = pad + i * LH - scrollY;
      if (y > ch || y + LH < 0) continue;
      let line = layout.lines[i];
      if (revealChars != null) {
        const s = layout.starts[i];
        if (s >= revealChars) break;
        if (s + line.length > revealChars) line = line.slice(0, revealChars - s);
      }
      ctx.fillText(line, pad, y);
    }
  }

  async function runCanvas() {
    $('status').textContent = '运行 Canvas 基准…';
    await idle();
    setupCanvas();
    gc();
    const before = heapMB();

    const initial = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = performance.now();
      const layout = wrapCanvas(longText, cw - 28);
      drawCanvasLayout(layout, 0, null);
      ctx.getImageData(0, 0, 1, 1);
      const t1 = performance.now();
      initial.push(t1 - t0);
      await idle();
    }
    const after = heapMB();

    const layoutType = wrapCanvas(typeText, cw - 28);
    const type = await measureFrames((i) => {
      const n = Math.floor(((i + 1) / 180) * typeText.length);
      drawCanvasLayout(layoutType, 0, n);
    }, 180);

    const layoutScroll = wrapCanvas(longText, cw - 28);
    const maxScroll = Math.max(0, layoutScroll.lines.length * LH - ch);
    const scroll = await measureFrames((i) => {
      drawCanvasLayout(layoutScroll, (i / 180) * maxScroll, null);
    }, 180);

    drawCanvasLayout(wrapCanvas(typeText, cw - 28), 0, null);
    const mem = after != null && before != null ? after - before : null;
    return {
      initialMs: round(median(initial)),
      typewriter: type,
      scroll,
      memoryMB: mem == null ? null : round(mem),
      nodes: 0,
      surfaceMB: round((canvas.width * canvas.height * 4) / 1048576)
    };
  }

  /* ================= 输入法 ================= */

  function imeTest(kind) {
    const log = { start: 0, update: 0, end: 0, input: 0, text: '' };
    let el;
    if (kind === 'dom') {
      el = document.createElement('div');
      el.contentEditable = 'true';
      el.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:30px;';
      document.body.appendChild(el);
      el.focus();
    } else {
      el = document.createElement('textarea');
      el.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:30px;';
      document.body.appendChild(el);
      el.focus();
    }
    el.addEventListener('compositionstart', () => (log.start += 1));
    el.addEventListener('compositionupdate', () => (log.update += 1));
    el.addEventListener('compositionend', () => (log.end += 1));
    el.addEventListener('input', (e) => {
      log.input += 1;
      log.text = el.value != null ? el.value : el.textContent;
      if (e && e.isComposing != null) log.isComposing = e.isComposing;
    });
    try {
      el.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }));
      el.dispatchEvent(new CompositionEvent('compositionupdate', { data: 'ni', bubbles: true }));
      el.dispatchEvent(new CompositionEvent('compositionend', { data: '你', bubbles: true }));
      if (kind === 'dom') el.textContent = '你';
      else el.value = '你';
      el.dispatchEvent(
        new InputEvent('input', { bubbles: true, data: '你', inputType: 'insertCompositionText', isComposing: false })
      );
    } catch (err) {
      log.error = String(err && err.message);
    }
    const focusable = document.activeElement === el;
    el.remove();
    return { ...log, focusable, native: kind === 'dom' };
  }

  /* ================= 可访问性 ================= */

  function a11yTest() {
    const dom = document.createElement('section');
    dom.innerHTML =
      '<h2>事件</h2><p>报到那天下了雨。</p><button type="button">选择 A</button><div aria-live="polite">当前：旁白</div>';
    document.body.appendChild(dom);
    const domOut = {
      roles: dom.querySelectorAll('[role]').length,
      headings: dom.querySelectorAll('h1,h2,h3').length,
      buttons: dom.querySelectorAll('button').length,
      ariaLive: dom.querySelectorAll('[aria-live]').length,
      textLength: (dom.innerText || '').length
    };
    dom.remove();

    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 120;
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', '事件：报到那天下了雨。当前：旁白');
    c.tabIndex = 0;
    const cx = c.getContext('2d');
    cx.font = '400 18px ' + FONT;
    cx.fillText('报到那天下了雨。', 8, 30);
    document.body.appendChild(c);
    const canvasOut = {
      roles: c.querySelectorAll('[role]').length,
      headings: 0,
      buttons: 0,
      ariaLive: 0,
      textLength: (c.innerText || '').length,
      ariaLabel: c.getAttribute('aria-label') || '',
      focusable: c.tabIndex === 0
    };
    c.remove();
    return { dom: domOut, canvas: canvasOut };
  }

  /* ================= 清晰度对照 ================= */

  function drawClarity(id, text, size, cssH) {
    const c = $(id);
    const d = Math.max(1, window.devicePixelRatio || 1);
    const w = c.clientWidth || 300;
    c.width = Math.round(w * d);
    c.height = Math.round(cssH * d);
    const cx = c.getContext('2d');
    cx.setTransform(d, 0, 0, d, 0, 0);
    cx.fillStyle = '#090c09';
    cx.fillRect(0, 0, w, cssH);
    cx.font = '400 ' + size + 'px ' + FONT;
    cx.textBaseline = 'middle';
    cx.fillStyle = '#f3ecda';
    cx.fillText(text, 4, cssH / 2);
  }

  function setupClarity() {
    drawClarity('clar-can13', $('clar-dom13').textContent, 13, 32);
    drawClarity('clar-can20', $('clar-dom20').textContent, 20, 44);
  }

  /* ================= 汇总与输出 ================= */

  function renderResults(r) {
    const rows = [
      ['初始渲染 (5 次中位数)', r.dom.initialMs + ' ms', r.canvas.initialMs + ' ms'],
      [
        '逐字更新 平均 / P95',
        r.dom.typewriter.workAvg + ' / ' + r.dom.typewriter.workP95 + ' ms',
        r.canvas.typewriter.workAvg + ' / ' + r.canvas.typewriter.workP95 + ' ms'
      ],
      [
        '逐字更新 掉帧 (>20ms)',
        r.dom.typewriter.dropped + ' / ' + r.dom.typewriter.frames,
        r.canvas.typewriter.dropped + ' / ' + r.canvas.typewriter.frames
      ],
      [
        '长文滚动 平均 / P95',
        r.dom.scroll.workAvg + ' / ' + r.dom.scroll.workP95 + ' ms',
        r.canvas.scroll.workAvg + ' / ' + r.canvas.scroll.workP95 + ' ms'
      ],
      [
        '长文滚动 掉帧 (>20ms)',
        r.dom.scroll.dropped + ' / ' + r.dom.scroll.frames,
        r.canvas.scroll.dropped + ' / ' + r.canvas.scroll.frames
      ],
      [
        'JS 堆增量',
        r.dom.memoryMB == null ? 'n/a' : r.dom.memoryMB + ' MB',
        r.canvas.memoryMB == null ? 'n/a' : r.canvas.memoryMB + ' MB'
      ],
      ['绘制表面', '0 MB', r.canvas.surfaceMB + ' MB'],
      ['语义节点', r.dom.nodes + ' 个', '0 个（位图）'],
      [
        '输入法 composition 事件',
        r.ime.dom.start + '/' + r.ime.dom.update + '/' + r.ime.dom.end + ' · 原生',
        r.ime.canvas.start + '/' + r.ime.canvas.update + '/' + r.ime.canvas.end + ' · 需隐藏输入框'
      ],
      [
        '可访问文本长度',
        r.a11y.dom.textLength + ' 字 · ' + r.a11y.dom.buttons + ' 按钮',
        r.a11y.canvas.textLength + ' 字 · 仅 aria-label'
      ]
    ];
    const better = r.dom.initialMs < r.canvas.initialMs ? 'DOM' : 'Canvas';
    $('results').innerHTML =
      '<table><thead><tr><th>指标</th><th>DOM / CSS</th><th>Canvas 2D</th></tr></thead><tbody>' +
      rows.map((row) => '<tr><td>' + row[0] + '</td><td><b>' + row[1] + '</b></td><td><b>' + row[2] + '</b></td></tr>').join('') +
      '</tbody></table>' +
      '<div class="sub" style="margin-top:8px">初始渲染更快：' +
      better +
      '；文本 ' +
      r.text.chars +
      ' 字 / ' +
      r.text.paragraphs +
      ' 段；DPR ' +
      r.meta.dpr +
      '；渲染器 ' +
      r.meta.renderer +
      '</div>';
    $('status').textContent = '完成。结果已写入 window.__BENCH_RESULTS__。';
  }

  async function runAll() {
    const meta = {
      ua: navigator.userAgent,
      dpr: window.devicePixelRatio || 1,
      viewport: [innerWidth, innerHeight],
      renderer: 'Canvas2D software',
      now: new Date().toISOString()
    };
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        meta.renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'WebGL';
      }
    } catch (e) {
      /* ignore */
    }

    const dom = await runDom();
    const canvasOut = await runCanvas();
    const ime = { dom: imeTest('dom'), canvas: imeTest('canvas') };
    const a11y = a11yTest();
    setupClarity();

    const results = {
      meta,
      text: { chars: longText.length, paragraphs: Math.ceil(longText.length / 500) },
      dom,
      canvas: canvasOut,
      ime,
      a11y,
      clarity: { sizes: [13, 20], dpr: meta.dpr }
    };
    results.summary = {
      initialFaster: dom.initialMs < canvasOut.initialMs ? 'DOM' : 'Canvas',
      initialRatio: round(dom.initialMs / canvasOut.initialMs),
      typewriterFaster: dom.typewriter.workAvg < canvasOut.typewriter.workAvg ? 'DOM' : 'Canvas',
      scrollFaster: dom.scroll.workAvg < canvasOut.scroll.workAvg ? 'DOM' : 'Canvas'
    };
    window.__BENCH_RESULTS__ = results;
    renderResults(results);
    $('meta').textContent =
      'viewport ' +
      meta.viewport.join('×') +
      ' · DPR ' +
      meta.dpr +
      ' · ' +
      meta.renderer +
      ' · ' +
      meta.now;
    window.__BENCH_DONE__ = true;
  }

  window.addEventListener('load', () => {
    if (params.get('clarity') === '1') {
      setupClarity();
      $('meta').textContent =
        'clarity only · viewport ' + innerWidth + '×' + innerHeight + ' · DPR ' + (window.devicePixelRatio || 1);
      $('status').textContent = '清晰度对照已就绪。';
      window.__BENCH_RESULTS__ = { mode: 'clarity', dpr: window.devicePixelRatio || 1 };
      window.__BENCH_DONE__ = true;
      return;
    }
    if (params.get('auto') === '1') {
      runAll().catch((err) => {
        $('status').textContent = '运行失败：' + err;
        window.__BENCH_RESULTS__ = { error: String(err && err.stack ? err.stack : err) };
        window.__BENCH_DONE__ = true;
      });
    } else {
      $('status').textContent = '加 ?auto=1 自动运行，或等待手动入口。';
      setupClarity();
    }
  });
})();
