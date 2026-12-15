/* Canvas 2D 版 · C 融合界面
   目的不是做引擎，而是把“同样一屏”用 canvas 画出来，和 DOM 比真实差距。 */
(function () {
  const FONT_READ = '"Flipside Text SC", "Source Han Serif SC", "Noto Serif SC", "Songti SC", serif';
  const FONT_UI = '"Flipside Text SC", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  const FONT_DISPLAY = '"Flipside Display", "Bahnschrift", "DIN Alternate", sans-serif';
  const FONT_MONO = '"Cascadia Mono", "Consolas", "SFMono-Regular", monospace';

  const NO_LINE_START = '，。！？；：、）》」』】…—·,.!?;:)]}%';
  const NO_LINE_END = '（《「『【([{';
  const PUNCT = '，。！？；：、）》」』】…—·,.!?;:)]}';
  const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;

  function isCJK(ch) {
    return CJK.test(ch);
  }

  function isPunct(ch) {
    return PUNCT.indexOf(ch) >= 0;
  }

  function round(n) {
    return Math.round(n * 2) / 2;
  }

  class StoryCanvas {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.images = new Map();
      this.scene = null;
      this.portrait = null;
      this.state = null;
      this.hover = -1;
      this.choiceRects = [];
      this.dpr = 1;

      this._onMove = (e) => {
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        let hit = -1;
        for (let i = 0; i < this.choiceRects.length; i += 1) {
          const b = this.choiceRects[i];
          if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
            hit = i;
            break;
          }
        }
        if (hit !== this.hover) {
          this.hover = hit;
          this.draw();
        }
      };
      this._onLeave = () => {
        if (this.hover !== -1) {
          this.hover = -1;
          this.draw();
        }
      };
      this._onClick = (e) => {
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        for (let i = 0; i < this.choiceRects.length; i += 1) {
          const b = this.choiceRects[i];
          if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
            if (this.opts.onChoose) this.opts.onChoose(i);
            return;
          }
        }
      };
      canvas.addEventListener('mousemove', this._onMove);
      canvas.addEventListener('mouseleave', this._onLeave);
      canvas.addEventListener('click', this._onClick);
      canvas.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') return;
      });
    }

    destroy() {
      this.canvas.removeEventListener('mousemove', this._onMove);
      this.canvas.removeEventListener('mouseleave', this._onLeave);
      this.canvas.removeEventListener('click', this._onClick);
    }

    loadImage(url) {
      if (!url) return Promise.resolve(null);
      if (this.images.has(url)) return Promise.resolve(this.images.get(url));
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          this.images.set(url, img);
          resolve(img);
        };
        img.onerror = () => resolve(null);
        img.src = url;
      }).then((img) => {
        if (img) this.images.set(url, img);
        return img;
      });
    }

    async prepare(event, helpers) {
      this.event = event;
      this.scene = await this.loadImage(helpers.sceneUrl);
      this.portrait = await this.loadImage(helpers.portraitUrl);
      return this;
    }

    resize() {
      const w = this.canvas.clientWidth || 1;
      const h = this.canvas.clientHeight || 1;
      this.dpr = Math.max(1, window.devicePixelRatio || 1);
      const pw = Math.round(w * this.dpr);
      const ph = Math.round(h * this.dpr);
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width = pw;
        this.canvas.height = ph;
      }
      this.w = w;
      this.h = h;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    setState(state) {
      this.state = state;
      this.draw();
    }

    /* ---------- 测量与断行 ---------- */

    measure(ctx, ch, size) {
      const w = ctx.measureText(ch).width;
      if (isPunct(ch) && isCJK(ch)) return Math.max(size * 0.42, w - size * 0.16);
      return w;
    }

    wrap(ctx, text, maxWidth, size) {
      const chars = Array.from(text || '');
      const lines = [];
      let line = '';
      let width = 0;
      let prev = '';
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars[i];
        if (ch === '\n') {
          lines.push(line);
          line = '';
          width = 0;
          prev = '';
          continue;
        }
        let cw = this.measure(ctx, ch, size);
        if (width + cw > maxWidth && line) {
          if (NO_LINE_START.indexOf(ch) >= 0) {
            // 标点悬挂：让收尾标点挂在行末，不另起一行
            line += ch;
            lines.push(line);
            line = '';
            width = 0;
            prev = '';
            continue;
          }
          if (NO_LINE_END.indexOf(prev) >= 0) {
            // 开引号不留在行末
            line = line.slice(0, -1);
            lines.push(line);
            line = prev + ch;
            width = this.measure(ctx, prev, size) + cw;
            prev = ch;
            continue;
          }
          lines.push(line);
          line = ch;
          width = cw;
          prev = ch;
        } else {
          line += ch;
          width += cw;
          prev = ch;
        }
      }
      if (line) lines.push(line);
      return lines;
    }

    drawText(ctx, text, x, y, maxWidth, opts) {
      const o = opts || {};
      const size = o.size || 16;
      const lineHeight = o.lineHeight || size * 1.6;
      const weight = o.weight || 400;
      const font = o.font || FONT_READ;
      ctx.font = `${weight} ${size}px ${font}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = o.color || '#f3ecda';
      ctx.textAlign = o.align || 'left';
      if ('letterSpacing' in ctx && o.letterSpacing) ctx.letterSpacing = o.letterSpacing;
      else if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      const lines = this.wrap(ctx, text, maxWidth, size);
      const out = [];
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const ly = y + i * lineHeight;
        out.push({ text: line, x, y: ly, width: ctx.measureText(line).width });
        if (o.align === 'center') {
          ctx.fillText(line, x + maxWidth / 2, ly);
        } else if (o.justify && i < lines.length - 1) {
          this.fillJustified(ctx, line, x, ly, maxWidth, size);
        } else {
          ctx.fillText(line, x, ly);
        }
      }
      return { lines, out, height: lines.length * lineHeight };
    }

    fillJustified(ctx, line, x, y, maxWidth, size) {
      const chars = Array.from(line);
      if (chars.length < 2) {
        ctx.fillText(line, x, y);
        return;
      }
      let natural = 0;
      const widths = [];
      let prev = '';
      for (const ch of chars) {
        const w = this.measure(ctx, ch, size);
        widths.push(w);
        natural += w;
        prev = ch;
      }
      const extra = Math.max(0, (maxWidth - natural) / (chars.length - 1));
      let cx = x;
      for (let i = 0; i < chars.length; i += 1) {
        ctx.fillText(chars[i], cx, y);
        cx += widths[i] + (i < chars.length - 1 ? extra : 0);
      }
    }

    /* ---------- 图片 cover / contain ---------- */

    drawCover(ctx, img, x, y, w, h) {
      if (!img) return;
      const ir = img.width / img.height;
      const r = w / h;
      let sw = img.width;
      let sh = img.height;
      if (ir > r) {
        sw = img.height * r;
        sh = img.height;
      } else {
        sw = img.width;
        sh = img.width / r;
      }
      const sx = (img.width - sw) / 2;
      const sy = (img.height - sh) / 2;
      ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    }

    drawContainBottom(ctx, img, x, y, w, h) {
      if (!img) return;
      const ir = img.width / img.height;
      const r = w / h;
      let dw = w;
      let dh = h;
      if (ir > r) dh = w / ir;
      else dw = h * ir;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh), dw, dh);
    }

    /* ---------- 主绘制 ---------- */

    draw() {
      const st = this.state;
      if (!st) return;
      this.resize();
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      const left = w < 1120 || h < 690 ? 26 : 44;
      const rail = w < 1120 || h < 690 ? Math.min(238, w * 0.235) : Math.min(300, w * 0.235);
      const readSize = w < 1120 || h < 690 ? 20 : Math.min(27, Math.max(20, w * 0.0205));
      const small = w < 1120 || h < 690;
      const footerH = small ? 30 : 34;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#060806';
      ctx.fillRect(0, 0, w, h);

      // 场景
      this.drawCover(ctx, this.scene, 0, 0, w, h);
      let g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(4,6,4,0.86)');
      g.addColorStop(0.18, 'rgba(4,6,4,0.08)');
      g.addColorStop(0.62, 'rgba(4,6,4,0.12)');
      g.addColorStop(1, 'rgba(4,6,4,0.94)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(4,6,4,0.58)');
      g.addColorStop(0.56, 'rgba(4,6,4,0.02)');
      g.addColorStop(1, 'rgba(4,6,4,0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // 立绘卡（和 DOM 版一致：有框、压暗、底部姓名条）
      if (this.portrait) {
        const pw = w * (small ? 0.30 : 0.29);
        const ph = h * (small ? 0.64 : 0.7);
        const px = w - rail - w * 0.025 - pw;
        const py = h - footerH - ph;
        ctx.fillStyle = 'rgba(9,14,14,0.9)';
        ctx.fillRect(px, py, pw, ph);
        ctx.save();
        ctx.globalAlpha = 0.94;
        this.drawCover(ctx, this.portrait, px + 6, py + 6, pw - 12, ph - 12);
        ctx.restore();
        const pg = ctx.createLinearGradient(0, py + ph * 0.5, 0, py + ph);
        pg.addColorStop(0, 'rgba(5,7,5,0)');
        pg.addColorStop(1, 'rgba(5,7,5,0.94)');
        ctx.fillStyle = pg;
        ctx.fillRect(px + 6, py + 6, pw - 12, ph - 6);
        ctx.strokeStyle = 'rgba(243,236,218,0.2)';
        ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
        const c = st.line && st.line.ch && st.characters[st.line.ch];
        ctx.font = `400 8.5px ${FONT_MONO}`;
        ctx.fillStyle = 'rgba(243,236,218,0.72)';
        ctx.fillText(st.line.who + (c ? ' / ' + c.role : ''), px + 14, py + ph - 18);
      }

      // 右侧卷宗
      g = ctx.createLinearGradient(w - rail, 0, w, 0);
      g.addColorStop(0, 'rgba(5,7,5,0.55)');
      g.addColorStop(0.34, 'rgba(6,8,6,0.93)');
      g.addColorStop(1, 'rgba(6,8,6,0.96)');
      ctx.fillStyle = g;
      ctx.fillRect(w - rail, 0, rail, h);
      ctx.fillStyle = 'rgba(243,236,218,0.16)';
      ctx.fillRect(w - rail, 0, 1, h);

      const rx = w - rail + (small ? 16 : 20);
      const rw = rail - (small ? 32 : 40);
      let ry = small ? 42 : 52;

      ctx.font = `400 8.5px ${FONT_MONO}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(243,236,218,0.54)';
      ctx.fillText('本周记录 / DOSSIER', rx + 26, ry);
      ctx.fillStyle = '#d2543a';
      ctx.fillRect(rx, ry + 4, 18, 2);
      ry += small ? 22 : 26;

      ctx.font = `600 ${small ? 17 : 20}px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#f3ecda';
      const titleLines = this.wrap(ctx, st.event.title, rw, small ? 17 : 20);
      for (const line of titleLines) {
        ctx.fillText(line, rx, ry);
        ry += small ? 21 : 25;
      }
      ctx.font = `400 8px ${FONT_MONO}`;
      ctx.fillStyle = 'rgba(243,236,218,0.32)';
      ctx.fillText(st.event.id + ' · 第 ' + st.week + ' 周 · ' + st.sceneLabel, rx, ry + 2);
      ry += small ? 20 : 24;

      // 四项状态
      const stats = st.stats;
      const cols = ['精力', '压力', '专注', '金钱'];
      const vals = [stats.energy, stats.pressure, stats.focus, stats.money];
      const gap = 7;
      const cw = (rw - gap) / 2;
      for (let i = 0; i < 4; i += 1) {
        const cx = rx + (i % 2) * (cw + gap);
        const cy = ry + Math.floor(i / 2) * (small ? 27 : 30);
        ctx.fillStyle = 'rgba(12,15,11,0.5)';
        ctx.fillRect(cx, cy, cw, small ? 24 : 27);
        ctx.strokeStyle = 'rgba(243,236,218,0.12)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, cy + 0.5, cw - 1, small ? 23 : 26);
        ctx.font = `400 ${small ? 8 : 8.5}px ${FONT_MONO}`;
        ctx.fillStyle = 'rgba(243,236,218,0.5)';
        ctx.fillText(cols[i], cx + 6, cy + 8);
        ctx.font = `600 ${small ? 12 : 13}px ${FONT_DISPLAY}`;
        ctx.fillStyle = '#f3ecda';
        ctx.textAlign = 'right';
        ctx.fillText(String(vals[i]), cx + cw - 6, cy + 6);
        ctx.textAlign = 'left';
      }
      ry += small ? 66 : 74;

      // 上一段
      const prevLine = st.lineIndex > 0 ? st.event.lines[st.lineIndex - 1] : null;
      ctx.strokeStyle = 'rgba(243,236,218,0.14)';
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + rw, ry);
      ctx.stroke();
      ry += 10;
      ctx.font = `400 8px ${FONT_MONO}`;
      ctx.fillStyle = 'rgba(243,236,218,0.32)';
      ctx.fillText('刚才', rx, ry);
      ry += 13;
      if (prevLine) {
        this.drawText(ctx, prevLine.text, rx, ry, rw, {
          size: small ? 11.5 : 12.5,
          lineHeight: small ? 18.5 : 21,
          color: 'rgba(243,236,218,0.5)',
          font: FONT_READ
        });
      } else {
        ctx.font = `400 ${small ? 11.5 : 12.5}px ${FONT_READ}`;
        ctx.fillStyle = 'rgba(243,236,218,0.26)';
        ctx.fillText('这一页刚开始。', rx, ry);
      }

      // 节拍（贴着页脚上方排，避免被遮住）
      const beatTop = h - footerH - (small ? 16 : 20) - (st.event.lines.length - 1) * 13;
      ctx.font = `400 8px ${FONT_MONO}`;
      ctx.fillStyle = 'rgba(243,236,218,0.32)';
      ctx.fillText('节拍', rx, beatTop - 18);
      for (let i = 0; i < st.event.lines.length; i += 1) {
        const by = beatTop + i * 13;
        ctx.fillStyle =
          i === st.lineIndex ? '#d2543a' : i < st.lineIndex ? 'rgba(243,236,218,0.4)' : 'transparent';
        ctx.fillRect(rx, by, 5, 5);
        ctx.strokeStyle = 'rgba(243,236,218,0.3)';
        ctx.strokeRect(rx + 0.5, by + 0.5, 4, 4);
        ctx.font = `400 8px ${FONT_MONO}`;
        ctx.fillStyle = i <= st.lineIndex ? 'rgba(243,236,218,0.55)' : 'rgba(243,236,218,0.26)';
        ctx.fillText(String(i + 1).padStart(2, '0'), rx + 11, by - 2);
      }

      // 字幕 / 选项
      this.choiceRects = [];
      const sx = left;
      const sw = Math.min(small ? 520 : 620, w * 0.52);
      const line = st.event.lines[st.lineIndex] || st.event.lines[0];
      if (st.choiceOpen) {
        this.drawChoices(ctx, sx, h, sw, st, small);
      } else {
        const bottomLimit = h - footerH - (small ? 10 : 12);
        const lineHeight = readSize * 1.58;
        const opts = {
          size: readSize,
          lineHeight,
          weight: line.who === '旁白' ? 400 : 500,
          color: line.who === '旁白' ? 'rgba(243,236,218,0.94)' : '#fff8e8',
          font: FONT_READ
        };
        ctx.font = `${opts.weight} ${opts.size}px ${opts.font}`;
        const shown = line.text.slice(0, st.typed);
        const lines = this.wrap(ctx, shown, sw, readSize);
        const total = lines.length * lineHeight;
        const startY = Math.max(22, bottomLimit - total + (lineHeight - readSize) * 0.4);

        const who = line.who === '旁白' ? '旁白 / NARRATION' : line.who.toUpperCase() + ' · 对白';
        ctx.font = `400 9px ${FONT_MONO}`;
        ctx.fillStyle = '#e0a45e';
        ctx.fillText(who, sx, startY - (small ? 22 : 25));
        ctx.fillStyle = 'rgba(224,164,94,0.4)';
        ctx.fillRect(sx + ctx.measureText(who).width + 8, startY - (small ? 19 : 22), 44, 1);

        ctx.font = `${opts.weight} ${opts.size}px ${opts.font}`;
        ctx.fillStyle = opts.color;
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0,0,0,0.86)';
        ctx.shadowBlur = 18;
        let lastW = 0;
        let lastY = startY;
        for (let i = 0; i < lines.length; i += 1) {
          const y = startY + i * lineHeight;
          ctx.fillText(lines[i], sx, y);
          lastW = ctx.measureText(lines[i]).width;
          lastY = y;
        }
        ctx.shadowBlur = 0;
        if (st.typed < line.text.length) {
          ctx.fillStyle = '#d2543a';
          ctx.fillRect(sx + lastW + 2, lastY + 2, readSize * 0.5, readSize);
        }
      }

      // 顶栏
      ctx.font = `400 ${small ? 8 : 9}px ${FONT_MONO}`;
      ctx.fillStyle = 'rgba(243,236,218,0.5)';
      ctx.fillText('剧情事件 / STORY EVENT', left, small ? 14 : 16);
      ctx.fillStyle = '#f3ecda';
      ctx.fillText(st.event.id, left + (small ? 108 : 120), small ? 14 : 16);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(243,236,218,0.48)';
      ctx.fillText(st.weekLabel, w - rail - 18, small ? 14 : 16);
      ctx.textAlign = 'left';

      // 页脚
      ctx.fillStyle = 'rgba(5,7,5,0.86)';
      ctx.fillRect(0, h - (small ? 30 : 34), w, small ? 30 : 34);
      ctx.fillStyle = 'rgba(243,236,218,0.12)';
      ctx.fillRect(0, h - (small ? 30 : 34), w, 1);
      ctx.font = `400 ${small ? 7.5 : 8}px ${FONT_MONO}`;
      ctx.fillStyle = 'rgba(243,236,218,0.32)';
      ctx.fillText(st.footerLeft, left, h - (small ? 20 : 23));
      ctx.textAlign = 'right';
      ctx.fillText(st.footerRight, w - 26, h - (small ? 20 : 23));
      ctx.textAlign = 'left';
    }

    drawChoices(ctx, x, h, w, st, small) {
      const gap = 7;
      const rowH = small ? 45 : 52;
      const total = st.event.choices.length * rowH + (st.event.choices.length - 1) * gap;
      let y = h - (small ? 40 : 46) - total;
      for (let i = 0; i < st.event.choices.length; i += 1) {
        const c = st.event.choices[i];
        const hover = i === this.hover;
        this.choiceRects.push({ x, y, w, h: rowH });
        ctx.fillStyle = hover ? 'rgba(38,16,12,0.9)' : 'rgba(7,9,7,0.82)';
        ctx.fillRect(x, y, w, rowH);
        ctx.strokeStyle = hover ? 'rgba(210,84,58,0.9)' : 'rgba(243,236,218,0.24)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, rowH - 1);

        ctx.font = `400 10px ${FONT_MONO}`;
        ctx.fillStyle = 'rgba(243,236,218,0.42)';
        ctx.fillText(String.fromCharCode(65 + i), x + 12, y + rowH / 2 - 6);

        const textW = w - 24 - 12 - (small ? 150 : 190);
        const textOpts = {
          size: small ? 12.5 : 14,
          lineHeight: small ? 18 : 20,
          weight: 500,
          color: '#f8f1e2',
          font: FONT_UI
        };
        const box = this.drawText(ctx, c.text, x + 34, y + (rowH - (small ? 18 : 20)) / 2 - 1, textW, textOpts);

        const effs = effects(c, st.characters);
        let ex = x + w - 12;
        ctx.font = `400 ${small ? 8 : 8.5}px ${FONT_MONO}`;
        ctx.textAlign = 'right';
        for (let k = effs.length - 1; k >= 0; k -= 1) {
          const e = effs[k];
          ctx.fillStyle = e.good ? '#9caf98' : '#e28e76';
          ctx.fillText(e.text, ex, y + rowH / 2 - 5);
          ex -= ctx.measureText(e.text).width + 8;
        }
        ctx.textAlign = 'left';
        y += rowH + gap;
      }
    }
  }

  function effects(choice, characters) {
    const labels = {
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
    const out = [];
    const ef = choice.effects || {};
    for (const key of Object.keys(labels)) {
      const v = ef[key];
      if (typeof v !== 'number' || v === 0) continue;
      const inverted = key === 'pressure' || key === 'sleep';
      out.push({
        text: labels[key] + (v > 0 ? ' +' : ' ') + v,
        good: inverted ? v < 0 : v > 0
      });
    }
    for (const id of Object.keys(ef.rel || {})) {
      const v = ef.rel[id];
      if (!v) continue;
      const name = (characters && characters[id] && characters[id].name) || id;
      out.push({ text: name + (v > 0 ? ' +' : ' ') + v, good: v > 0 });
    }
    return out.slice(0, 4);
  }

  window.StoryCanvas = StoryCanvas;
  window.storyCanvasEffects = effects;
})();
