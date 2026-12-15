/* 剧情推进原型 · 交互与状态
   不改主流程、不写存档，只吃 data.js 里的真实事件文本。 */
(function () {
  const DATA = window.PROTO_DATA;
  const params = new URLSearchParams(location.search);
  const byId = (id) => document.getElementById(id);

  const SCENE_LABEL = {
    dorm: 'C区18号公寓208',
    classroom: '教室',
    library: '图书馆',
    canteen: '食堂',
    sports: '操场',
    club: '社团活动室',
    lab: '机房',
    office: '办公室',
    gate: '校门',
    city: '城市',
    home: '家',
    online: '线上'
  };
  const TIME_LABEL = { day: '白天', night: '夜晚', morning: '清晨' };
  const WEATHER_LABEL = { clear: '晴', rain: '雨', snow: '雪' };
  const PORTRAITS = {
    chen: 'portrait-chen.webp',
    zhao: 'portrait-zhao.webp',
    lin: 'portrait-lin.webp',
    su: 'portrait-su.webp',
    ke: 'portrait-ke.webp',
    mom: 'portrait-mom.webp',
    dad: 'portrait-dad.webp',
    teacher: 'portrait-teacher.webp',
    zhou: 'portrait-zhou.webp',
    lover: 'portrait-lover.webp'
  };
  const EFFECT_LABELS = {
    study: '学业',
    english: '英语',
    energy: '精力',
    pressure: '压力',
    focus: '专注',
    selfTrust: '自信',
    boundary: '边界',
    money: '金钱',
    sleep: '睡眠',
    stability: '稳定'
  };

  const stats = { energy: 68, pressure: 42, focus: 55, boundary: 31, selfTrust: 40, fame: 12, money: -180 };

  const state = {
    view: params.get('view') || 'A',
    renderer: params.get('render') || 'dom',
    eventIndex: 0,
    lineIndex: 0,
    typed: 0,
    choiceOpen: false,
    resultOpen: false,
    resultChoice: -1,
    shot: params.get('ui') === '0',
    motion: params.get('motion') !== '0',
    instant: params.get('typed') === '1' || params.get('ui') === '0',
    raf: 0,
    typing: false,
    lastTs: 0,
    cps: 48,
    canvas: null
  };

  const root = byId('view-root');
  const stage = byId('stage');
  const sceneImg = byId('scene-img');
  const portraitImg = byId('portrait-img');
  const portraitLayer = byId('portrait-layer');
  const chapterCard = byId('chapter-card');
  const resultOverlay = byId('result-overlay');
  const srLive = byId('sr-live');

  function currentEvent() {
    return DATA.events[state.eventIndex];
  }

  function currentLine() {
    const ev = currentEvent();
    return ev.lines[Math.min(state.lineIndex, ev.lines.length - 1)];
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sceneLabel(ev) {
    return SCENE_LABEL[ev.scene] || '校园';
  }

  function portraitUrl(line) {
    if (!line || !line.ch || !PORTRAITS[line.ch]) return '';
    return '../src/renderer/assets/' + PORTRAITS[line.ch];
  }

  function sceneUrl(ev) {
    return '../src/renderer/assets/scene-' + (ev.scene || 'dorm') + '.webp';
  }

  function whoLabel(line) {
    if (line.who === '旁白') return '旁白 / NARRATION';
    const c = line.ch && DATA.characters[line.ch];
    return c ? line.who + ' · ' + c.role : line.who;
  }

  function effectItems(choice) {
    const out = [];
    const ef = choice.effects || {};
    for (const key of Object.keys(EFFECT_LABELS)) {
      const v = ef[key];
      if (typeof v !== 'number' || v === 0) continue;
      const inverted = key === 'pressure' || key === 'sleep';
      out.push({
        text: EFFECT_LABELS[key] + ' ' + (v > 0 ? '+' : '') + v,
        good: inverted ? v < 0 : v > 0
      });
    }
    for (const id of Object.keys(ef.rel || {})) {
      const v = ef.rel[id];
      if (!v) continue;
      const name = (DATA.characters[id] && DATA.characters[id].name) || id;
      out.push({ text: name + ' ' + (v > 0 ? '+' : '') + v, good: v > 0 });
    }
    return out.slice(0, 6);
  }

  function effectsHTML(choice) {
    return effectItems(choice)
      .map((e) => '<em class="' + (e.good ? 'good' : 'bad') + '">' + esc(e.text) + '</em>')
      .join('');
  }

  function sceneMeta(ev) {
    return (
      sceneLabel(ev) +
      ' <span>/</span> ' +
      (TIME_LABEL[ev.time] || '白天') +
      ' <span>/</span> ' +
      (WEATHER_LABEL[ev.weather] || '晴')
    );
  }

  function castHTML(ev) {
    const ids = Array.from(new Set(ev.lines.map((l) => l.ch).filter(Boolean))).slice(0, 4);
    return ids
      .map((id) => {
        const c = DATA.characters[id];
        return c ? '<span>' + esc(c.name) + '</span>' : '';
      })
      .join('');
  }

  function statHTML(mark, label, value) {
    return (
      '<span class="stat"><i>' +
      mark +
      ' ' +
      label +
      '</i><b>' +
      Number(value).toLocaleString('zh-CN') +
      '</b></span>'
    );
  }

  function lineHTML(line, typedText, typing) {
    const inner =
      '<span class="txb">' +
      esc(typedText) +
      '</span>' +
      (typing ? '<span class="cursor"></span>' : '');
    return '<span class="txt">' + inner + '</span>';
  }

  /* ---------------- A · 重文本 ---------------- */

  function viewA() {
    const ev = currentEvent();
    // A 版是“整页阅读”：一次把事件内的段落全部铺开，点一次进入选择。
    // 这是和逐字/逐行 VN 的核心差异。
    const current = ev.lines.length - 1;
    const paras = ev.lines
      .map((line, i) => {
        const isCurrent = i === current;
        const text = line.text;
        const typing = false;
        return (
          '<div class="a-para ' +
          (isCurrent ? 'current' : 'prev') +
          '" data-i="' +
          i +
          '">' +
          '<span class="who">' +
          esc(whoLabel(line)) +
          '</span>' +
          lineHTML(line, text, typing) +
          '</div>'
        );
      })
      .join('');

    const choices = ev.choices
      .map(
        (c, i) =>
          '<button type="button" class="a-choice" data-choose="' +
          i +
          '" data-index="' +
          i +
          '">' +
          '<span class="ci">' +
          String.fromCharCode(65 + i) +
          '</span>' +
          '<span><span class="ct">' +
          esc(c.text) +
          '</span><span class="ce">' +
          effectsHTML(c) +
          '</span></span>' +
          '</button>'
      )
      .join('');

    return (
      '<div class="view-a">' +
      '<div class="a-top"><b>剧情事件 / STORY EVENT</b><span>' +
      esc(ev.id) +
      '</span><span class="a-top-title">' +
      esc(ev.title) +
      '</span></div>' +
      '<div class="a-scene-meta"><i></i><b>' +
      sceneMeta(ev) +
      '</b></div>' +
      '<div class="a-cast">' +
      castHTML(ev) +
      '</div>' +
      '<aside class="a-col' +
      (state.choiceOpen ? ' choices-open' : '') +
      '">' +
      '<header class="a-head"><div class="a-id">' +
      esc(ev.id) +
      ' · 整页 ' +
      ev.lines.length +
      ' 段 · 一次读完</div><h1>' +
      esc(ev.title) +
      '</h1><div class="a-sub">' +
      esc(sceneMeta(ev).replace(/<[^>]+>/g, ' ')) +
      ' · 记录编号 ' +
      esc(ev.id) +
      '</div></header>' +
      '<div class="a-read" id="a-read">' +
      paras +
      '</div>' +
      '<div class="a-choices" id="a-choices" ' +
      (state.choiceOpen ? '' : 'hidden') +
      '>' +
      '<div class="a-choices-head">选择 · 代价直接写在按钮上</div>' +
      choices +
      '</div>' +
      '</aside>' +
      '<footer class="a-foot">' +
      statHTML('精', '精力', stats.energy) +
      statHTML('压', '压力', stats.pressure) +
      statHTML('专', '专注', stats.focus) +
      statHTML('¥', '金钱', stats.money) +
      '<span class="hint"><b>Space</b> 继续 · <b>1–3</b> 选择 · <b>↑↓</b> 回看</span>' +
      '</footer>' +
      '</div>'
    );
  }

  /* ---------------- B · 影游 ---------------- */

  function viewB() {
    const ev = currentEvent();
    const line = currentLine();
    const narr = line.who === '旁白';
    const ticks = ev.lines
      .map((_, i) => '<i class="' + (i < state.lineIndex ? 'done' : i === state.lineIndex ? 'on' : '') + '"></i>')
      .join('');
    const last = state.lineIndex > 0 ? ev.lines[state.lineIndex - 1] : null;

    const choices = ev.choices
      .map(
        (c, i) =>
          '<button type="button" class="b-choice" data-choose="' +
          i +
          '"><span class="ci">' +
          String.fromCharCode(65 + i) +
          '</span><span class="ct">' +
          esc(c.text) +
          '</span><span class="ce">' +
          effectsHTML(c) +
          '</span></button>'
      )
      .join('');

    const subtitle = state.choiceOpen
      ? '<div class="b-choices">' +
        (last ? '<div class="b-last-inline">“' + esc(last.text) + '”</div>' : '') +
        choices +
        '</div>'
      : '<div class="b-sub ' +
        (narr ? 'b-narr' : '') +
        '"><div class="who">' +
        esc(line.who === '旁白' ? '旁白' : line.who) +
        '</div>' +
        lineHTML(line, line.text.slice(0, state.typed), state.typed < line.text.length) +
        '<div class="b-progress">' +
        ticks +
        '</div></div>';

    return (
      '<div class="view-b">' +
      '<header class="b-top"><div class="left"><i></i><b>剧情事件 / STORY EVENT</b><span>' +
      esc(ev.id) +
      '</span></div><div class="right">' +
      statHTMLB('精', stats.energy) +
      statHTMLB('压', stats.pressure) +
      statHTMLB('专', stats.focus) +
      statHTMLB('¥', stats.money) +
      '</div></header>' +
      '<div class="b-eyebrow">' +
      esc(sceneMeta(ev).replace(/<[^>]+>/g, ' ')) +
      ' · 第 ' +
      (state.lineIndex + 1) +
      ' / ' +
      ev.lines.length +
      ' 拍</div>' +
      subtitle +
      '<footer class="b-foot"><span>' +
      esc(ev.title) +
      '</span><span class="hint"><b>Space</b> 继续 · <b>1–3</b> 选择 · <b>[ ]</b> 换事件</span></footer>' +
      '</div>'
    );
  }

  function statHTMLB(mark, value) {
    return '<span class="stat"><i>' + mark + '</i><b>' + value + '</b></span>';
  }

  /* ---------------- C · 融合 ---------------- */

  function viewC() {
    const ev = currentEvent();
    const line = currentLine();
    const narr = line.who === '旁白';
    const prev = state.lineIndex > 0 ? ev.lines[state.lineIndex - 1] : null;
    const beats = ev.lines
      .map(
        (l, i) =>
          '<div class="c-beat ' +
          (i < state.lineIndex ? 'done' : i === state.lineIndex ? 'on' : '') +
          '"><i></i><span>' +
          String(i + 1).padStart(2, '0') +
          ' ' +
          esc(l.who) +
          '</span></div>'
      )
      .join('');
    const choices = ev.choices
      .map(
        (c, i) =>
          '<button type="button" class="c-choice" data-choose="' +
          i +
          '"><span class="ci">' +
          String.fromCharCode(65 + i) +
          '</span><span class="ct">' +
          esc(c.text) +
          '</span><span class="ce">' +
          effectsHTML(c) +
          '</span></button>'
      )
      .join('');

    const body = state.choiceOpen
      ? '<div class="c-choice-wrap" id="c-choice-wrap"><div class="kicker" style="margin-bottom:2px">选择 · CHOICE</div>' +
        choices +
        '</div>'
      : '<div class="c-sub ' +
        (narr ? 'narr' : '') +
        '"><div class="who">' +
        esc(line.who === '旁白' ? '旁白 / NARRATION' : line.who + ' · 对白') +
        '</div>' +
        lineHTML(line, line.text.slice(0, state.typed), state.typed < line.text.length) +
        '</div>';

    return (
      '<div class="view-c">' +
      '<header class="c-top"><b>剧情事件 / STORY EVENT</b><span>' +
      esc(ev.id) +
      '</span><span class="c-top-title">' +
      esc(ev.title) +
      '</span></header>' +
      '<aside class="c-rail">' +
      '<div class="rail-kicker"><i></i>本周记录 / DOSSIER</div>' +
      '<div><h2>' +
      esc(ev.title) +
      '</h2><div class="rail-sub">' +
      esc(ev.id) +
      ' · 第 ' +
      (state.lineIndex + 1) +
      ' / ' +
      ev.lines.length +
      ' 段 · ' +
      esc(sceneLabel(ev)) +
      '</div></div>' +
      '<div class="c-stats">' +
      cStat('精力', stats.energy) +
      cStat('压力', stats.pressure) +
      cStat('专注', stats.focus) +
      cStat('金钱', stats.money) +
      '</div>' +
      '<div class="c-recap"><span class="label">刚才</span><p>' +
      esc(prev ? prev.text : '这一页刚开始。') +
      '</p></div>' +
      '<div class="c-beats"><span class="label">节拍</span>' +
      beats +
      '</div>' +
      '</aside>' +
      body +
      '<footer class="c-foot"><span>' +
      esc(sceneMeta(ev).replace(/<[^>]+>/g, ' ')) +
      '</span><span class="hint"><b>Space</b> 继续 · <b>1–3</b> 选择 · <b>[ ]</b> 换事件</span></footer>' +
      '</div>'
    );
  }

  function cStat(label, value) {
    return '<div class="c-stat"><i>' + label + '</i><b>' + value + '</b></div>';
  }

  /* ---------------- 渲染与打字机 ---------------- */

  function setScene() {
    const ev = currentEvent();
    const line = currentLine();
    sceneImg.src = sceneUrl(ev);
    const url = portraitUrl(line);
    if (url) {
      portraitImg.src = url;
      portraitImg.alt = line.who;
      portraitLayer.dataset.on = '1';
      document.body.dataset.hasPortrait = '1';
      const c = line.ch && DATA.characters[line.ch];
      byId('portrait-cap').textContent = line.who + (c ? ' / ' + c.role : '');
    } else {
      portraitImg.removeAttribute('src');
      portraitLayer.dataset.on = '0';
      document.body.dataset.hasPortrait = '0';
      byId('portrait-cap').textContent = '';
    }
  }

  function render() {
    const ev = currentEvent();
    document.body.dataset.view = state.view;
    document.body.dataset.render = state.renderer;
    document.body.dataset.chrome = state.shot ? 'off' : 'on';
    document.body.dataset.motion = state.motion ? '1' : '0';
    setScene();

    if (state.view === 'C' && state.renderer === 'canvas') {
      renderCanvas();
    } else {
      window.__CANVAS_READY__ = true;
      if (state.canvas) {
        state.canvas.destroy();
        state.canvas = null;
      }
      if (state.view === 'A') root.innerHTML = viewA();
      else if (state.view === 'B') root.innerHTML = viewB();
      else root.innerHTML = viewC();
      bindDom();
    }
    updateChrome();
    setSrText();
  }

  function bindDom() {
    root.querySelectorAll('[data-choose]').forEach((btn) => {
      btn.addEventListener('click', () => choose(Number(btn.dataset.choose)));
    });
    const read = byId('a-read');
    if (read) {
      requestAnimationFrame(() => {
        read.scrollTop = read.scrollHeight;
      });
    }
    if (state.choiceOpen && !state.shot) {
      const first = root.querySelector('[data-choose]');
      if (first) first.focus({ preventScroll: true });
    }
  }

  function renderCanvas() {
    if (state.canvas) {
      state.canvas.destroy();
      state.canvas = null;
    }
    root.innerHTML = '<canvas id="story-canvas" tabindex="0" role="application" aria-label="剧情界面 Canvas 渲染"></canvas>';
    const canvas = byId('story-canvas');
    state.canvas = new window.StoryCanvas(canvas, {
      onChoose: (i) => choose(i)
    });
    const ev = currentEvent();
    const line = currentLine();
    window.__CANVAS_READY__ = false;
    state.canvas
      .prepare(ev, { sceneUrl: sceneUrl(ev), portraitUrl: portraitUrl(line) })
      .then(() => {
        paintCanvas();
        window.__CANVAS_READY__ = true;
        if (!state.shot) canvas.focus({ preventScroll: true });
      });
  }

  function paintCanvas() {
    if (!state.canvas) return;
    const ev = currentEvent();
    const line = currentLine();
    state.canvas.setState({
      event: ev,
      lineIndex: state.lineIndex,
      typed: state.typed,
      choiceOpen: state.choiceOpen,
      stats,
      characters: DATA.characters,
      sceneLabel: sceneLabel(ev),
      week: 1,
      weekLabel: '大一上 · 第 1 周 / ' + ev.id,
      footerLeft: sceneMeta(ev).replace(/<[^>]+>/g, ' '),
      footerRight: 'Space 继续 · 1–3 选择 · [ ] 换事件',
      line
    });
  }

  function paintTyping() {
    if (state.view === 'C' && state.renderer === 'canvas') {
      paintCanvas();
      return;
    }
    const ev = currentEvent();
    const line = currentLine();
    if (state.view === 'A') {
      const para = root.querySelector('.a-para[data-i="' + state.lineIndex + '"]');
      if (!para) return;
      const body = para.querySelector('.txb');
      if (body) body.textContent = line.text.slice(0, state.typed);
      const cursor = para.querySelector('.cursor');
      if (cursor && state.typed >= line.text.length) cursor.remove();
    } else {
      const body = root.querySelector('.txb');
      if (body) body.textContent = line.text.slice(0, state.typed);
      const cursor = root.querySelector('.cursor');
      if (cursor && state.typed >= line.text.length) cursor.remove();
    }
    if (state.typed >= line.text.length) {
      state.typing = false;
      setSrText();
    }
  }

  function startTyping() {
    const line = currentLine();
    if (state.view === 'A' && state.renderer === 'dom') {
      state.lineIndex = currentEvent().lines.length - 1;
      state.typed = currentLine().text.length;
      state.typing = false;
      render();
      return;
    }
    state.typed = state.instant ? line.text.length : 0;
    state.typing = state.typed < line.text.length;
    state.lastTs = 0;
    if (state.instant) {
      state.typing = false;
      render();
      return;
    }
    render();
    if (!state.typing) return;
    cancelAnimationFrame(state.raf);
    const tick = (ts) => {
      if (!state.typing) return;
      if (!state.lastTs) state.lastTs = ts;
      const dt = Math.min(80, ts - state.lastTs);
      state.lastTs = ts;
      state.typed = Math.min(line.text.length, state.typed + (dt / 1000) * state.cps);
      paintTyping();
      if (state.typed >= line.text.length) {
        state.typed = line.text.length;
        state.typing = false;
        paintTyping();
        return;
      }
      state.raf = requestAnimationFrame(tick);
    };
    state.raf = requestAnimationFrame(tick);
  }

  function setSrText() {
    const ev = currentEvent();
    const line = currentLine();
    srLive.textContent =
      ev.title + '。' + (line.who === '旁白' ? '' : line.who + '：') + line.text + (state.choiceOpen ? '。请选择。' : '');
  }

  /* ---------------- 交互 ---------------- */

  function advance() {
    if (state.resultOpen) {
      nextEvent();
      return;
    }
    if (state.choiceOpen) return;
    const ev = currentEvent();
    const line = currentLine();
    if (state.view === 'A' && state.renderer === 'dom') {
      state.choiceOpen = true;
      render();
      return;
    }
    if (state.typed < line.text.length) {
      state.typed = line.text.length;
      state.typing = false;
      paintTyping();
      return;
    }
    if (state.lineIndex < ev.lines.length - 1) {
      state.lineIndex += 1;
      startTyping();
      return;
    }
    state.choiceOpen = true;
    render();
  }

  function choose(index) {
    if (!state.choiceOpen) return;
    const ev = currentEvent();
    const choice = ev.choices[index];
    if (!choice) return;
    state.resultOpen = true;
    state.resultChoice = index;
    byId('result-title').textContent = ev.title;
    byId('result-choice').textContent = '你选择了：' + choice.text;
    byId('result-body').textContent = choice.result;
    byId('result-effects').innerHTML = effectsHTML(choice)
      .replace(/<em class="good">/g, '<span class="good">')
      .replace(/<em class="bad">/g, '<span class="bad">')
      .replace(/<\/em>/g, '</span>');
    resultOverlay.hidden = false;
    if (!state.shot) byId('rc-next').focus({ preventScroll: true });
  }

  function nextEvent() {
    resultOverlay.hidden = true;
    state.resultOpen = false;
    state.eventIndex = (state.eventIndex + 1) % DATA.events.length;
    resetEvent(false);
    if (!state.shot) showChapterCard();
  }

  function resetEvent(keepCard) {
    cancelAnimationFrame(state.raf);
    state.lineIndex = 0;
    state.typed = 0;
    state.choiceOpen = false;
    state.resultOpen = false;
    resultOverlay.hidden = true;
    chapterCard.hidden = true;
    chapterCard.classList.remove('out');
    startTyping();
  }

  function showChapterCard() {
    const ev = currentEvent();
    byId('cc-kicker').textContent = '剧情事件 · ' + ev.id + ' · 第 1 周';
    byId('cc-title').textContent = ev.title;
    byId('cc-sub').textContent =
      sceneMeta(ev).replace(/<[^>]+>/g, ' ') + ' · ' + ev.lines.length + ' 段记录';
    chapterCard.hidden = false;
    chapterCard.classList.remove('out');
    setTimeout(() => {
      chapterCard.classList.add('out');
      setTimeout(() => {
        chapterCard.hidden = true;
      }, 420);
    }, 900);
  }

  /* ---------------- 顶栏 / 查询参数 ---------------- */

  function updateChrome() {
    document.querySelectorAll('#proto-chrome [data-view]').forEach((b) => {
      b.classList.toggle('on', b.dataset.view === state.view);
    });
    document.querySelectorAll('#proto-chrome [data-render]').forEach((b) => {
      b.classList.toggle('on', b.dataset.render === state.renderer);
      b.disabled = b.dataset.render === 'canvas' && state.view !== 'C';
    });
    byId('pc-meta').textContent =
      innerWidth + '×' + innerHeight + ' · ' + state.renderer + ' · ' + currentEvent().title;
  }

  function applyQuery() {
    const evId = params.get('event');
    if (evId) {
      const idx = DATA.events.findIndex((e) => e.id === evId);
      if (idx >= 0) state.eventIndex = idx;
    }
    const line = Number(params.get('line') || '0');
    if (Number.isFinite(line)) state.lineIndex = Math.max(0, Math.min(line, currentEvent().lines.length - 1));
    if (params.get('choices') === '1') {
      state.lineIndex = currentEvent().lines.length - 1;
      state.typed = currentLine().text.length;
      state.choiceOpen = true;
    }
    if (params.get('result') === '1') {
      state.lineIndex = currentEvent().lines.length - 1;
      state.typed = currentLine().text.length;
      state.choiceOpen = true;
      state.resultChoice = 0;
      setTimeout(() => choose(0), 60);
    }
    if (state.renderer === 'canvas' && state.view !== 'C') state.view = 'C';
  }

  function bindChrome() {
    document.querySelectorAll('#proto-chrome [data-view]').forEach((b) => {
      b.addEventListener('click', () => {
        state.view = b.dataset.view;
        if (state.view !== 'C') state.renderer = 'dom';
        resetEvent(true);
      });
    });
    document.querySelectorAll('#proto-chrome [data-render]').forEach((b) => {
      b.addEventListener('click', () => {
        state.renderer = b.dataset.render;
        if (state.renderer === 'canvas') state.view = 'C';
        resetEvent(true);
      });
    });
    const sel = byId('pc-event');
    DATA.events.forEach((e, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = e.id + ' · ' + e.title;
      sel.appendChild(opt);
    });
    sel.value = String(state.eventIndex);
    sel.addEventListener('change', () => {
      state.eventIndex = Number(sel.value);
      resetEvent(true);
    });
    byId('pc-reset').addEventListener('click', () => resetEvent(false));
    byId('pc-choices').addEventListener('click', () => {
      state.lineIndex = currentEvent().lines.length - 1;
      state.typed = currentLine().text.length;
      state.choiceOpen = true;
      render();
    });
    byId('rc-next').addEventListener('click', nextEvent);
  }

  function bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (state.resultOpen) {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          nextEvent();
        }
        return;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        if (e.target && e.target.tagName === 'BUTTON' && e.target.dataset.choose != null) return;
        e.preventDefault();
        advance();
        return;
      }
      if (state.choiceOpen && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        choose(Number(e.key) - 1);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const read = byId('a-read');
        if (read) {
          read.scrollTop += e.key === 'ArrowDown' ? 60 : -60;
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        resetEvent(false);
        return;
      }
      if (e.key === '[' || e.key === ']') {
        state.eventIndex =
          (state.eventIndex + (e.key === ']' ? 1 : DATA.events.length - 1)) % DATA.events.length;
        byId('pc-event').value = String(state.eventIndex);
        resetEvent(false);
      }
    });
    window.addEventListener('resize', () => {
      if (state.canvas) paintCanvas();
      updateChrome();
    });
  }

  function boot() {
    applyQuery();
    bindChrome();
    bindKeys();
    document.fonts.ready.then(() => {
      startTyping();
      window.__READY__ = true;
      window.__PROTO__ = { state, DATA };
      if (params.get('card') === '1') showChapterCard();
    });
  }

  boot();
})();
