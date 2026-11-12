const MAX_CANVAS_HEIGHT = 16384; // Chromeのcanvas高さ上限の目安
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function progress(text) {
  chrome.runtime.sendMessage({ type: 'progress', text }).catch(() => {});
}

// ページ内で実行される関数群 (関数式で書くこと: toString()で注入されるため)
const inPage = {
  prepare: function () {
    try {
      const style = document.createElement('style');
      style.id = '__scrollshot_style';
      style.textContent = '::-webkit-scrollbar{display:none!important}html,*{scrollbar-width:none!important}';
      document.head.appendChild(style);

      const de = document.documentElement;
      let el = null; // null = window
      const winScrolls = Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0) > innerHeight + 1;
      if (!winScrolls) {
        // ページ内のスクロール領域を探す: 表示面積が最大のもの
        let best = null, bestScore = 0;
        for (const e of document.querySelectorAll('*')) {
          if (e.scrollHeight <= e.clientHeight + 1 || e.clientHeight < 150 || e.clientWidth < 150) continue;
          const oy = getComputedStyle(e).overflowY;
          if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
          const r = e.getBoundingClientRect();
          if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
          const score = e.clientWidth * e.clientHeight;
          if (score > bestScore) { best = e; bestScore = score; }
        }
        el = best;
      }
      window.__ss = { el, x: scrollX, y: scrollY, top: el ? el.scrollTop : 0, hidden: [] };

      if (el) {
        const r = el.getBoundingClientRect();
        return {
          mode: 'inner', total: el.scrollHeight, vh: el.clientHeight, vw: innerWidth, dpr: devicePixelRatio,
          rect: { x: r.left + el.clientLeft, y: r.top + el.clientTop, w: el.clientWidth, h: el.clientHeight },
        };
      }
      return {
        mode: 'window',
        total: Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0),
        vh: innerHeight, vw: innerWidth, dpr: devicePixelRatio,
        rect: { x: 0, y: 0, w: innerWidth, h: innerHeight },
      };
    } catch (e) {
      return { error: String((e && e.message) || e) };
    }
  },
  scrollTo: function (y) {
    const el = window.__ss.el;
    if (el) { el.scrollTop = y; return el.scrollTop; }
    window.scrollTo(0, y);
    return window.scrollY;
  },
  hideFixed: function () {
    for (const el of document.querySelectorAll('*')) {
      const pos = getComputedStyle(el).position;
      if ((pos === 'fixed' || pos === 'sticky') && el.style.visibility !== 'hidden') {
        window.__ss.hidden.push([el, el.style.visibility]);
        el.style.visibility = 'hidden';
      }
    }
  },
  restore: function () {
    const s = window.__ss;
    if (!s) return;
    for (const [e, v] of s.hidden) e.style.visibility = v;
    document.getElementById('__scrollshot_style')?.remove();
    if (s.el) s.el.scrollTop = s.top;
    window.scrollTo(s.x, s.y);
    delete window.__ss;
  },
};

async function run(tabId, fn, args = []) {
  const results = await chrome.scripting.executeScript({ target: { tabId }, func: fn, args });
  const r = results && results[0];
  if (!r || (r.result == null && fn === inPage.prepare)) {
    const tab = await chrome.tabs.get(tabId);
    throw new Error(t('errCannotRun', tab.url || t('unknownUrl')));
  }
  if (r.result && r.result.error) throw new Error(t('errPageScript', r.result.error));
  return r.result;
}

async function capture(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const win = tab.windowId;
  const m = await run(tabId, inPage.prepare);
  try {
    if (m.total * m.dpr > MAX_CANVAS_HEIGHT) {
      throw new Error(t('errTooLong', Math.round(m.total * m.dpr), MAX_CANVAS_HEIGHT));
    }
    const shots = [];
    const lastY = Math.max(m.total - m.vh, 0);
    for (let y = 0, i = 0; ; i++) {
      const target = Math.min(y, lastY);
      const actual = await run(tabId, inPage.scrollTo, [target]);
      await sleep(600); // 描画待ち + captureVisibleTabのレート制限(約2回/秒)対策
      if (i === 1 && m.mode === 'window') { await run(tabId, inPage.hideFixed); await sleep(100); }
      const dataUrl = await chrome.tabs.captureVisibleTab(win, { format: 'png' });
      const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
      shots.push({ y: actual, bitmap });
      progress(t('progressCapturing', Math.min(actual + m.vh, m.total), m.total));
      if (target >= lastY) break;
      y += m.vh;
    }
    progress(t('progressStitching'));
    const scale = shots[0].bitmap.width / m.vw; // 実際の画像倍率
    const sx = Math.round(m.rect.x * scale), sw = Math.round(m.rect.w * scale);
    const sy = Math.round(m.rect.y * scale), sh = Math.round(m.rect.h * scale);
    const canvas = new OffscreenCanvas(sw, Math.round(m.total * scale));
    const ctx = canvas.getContext('2d');
    for (const s of shots) ctx.drawImage(s.bitmap, sx, sy, sw, sh, 0, Math.round(s.y * scale), sw, sh);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const url = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
    const title = (tab.title || 'page').replace(/[\/:*?"<>|]/g, '_').slice(0, 60);
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const filename = `scrollshot_${title}_${stamp}.png`;
    await chrome.downloads.download({ url, filename, saveAs: false });
    return filename;
  } finally {
    await run(tabId, inPage.restore).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'capture') return;
  capture(msg.tabId)
    .then((filename) => sendResponse({ ok: true, filename }))
    .catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});
