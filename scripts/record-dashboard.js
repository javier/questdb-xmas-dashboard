/**
 * record-dashboard.js
 *
 * Records a live QuestDB notebook dashboard to MP4 from inside the page, with
 * a virtual camera. Example code: written for the "Happy New Year 2027"
 * dashboard, so panel indexes, camera positions and timings are specific to it.
 *
 * Usage
 *   1. Open the dashboard in Chrome and switch the notebook to Preview and
 *      fullscreen first.
 *   2. Paste this file into the DevTools console.
 *   3. Optional: dashboardRecorder.preview(10) shows the framing at t = 10 s.
 *      dashboardRecorder.closePreview() removes it.
 *   4. dashboardRecorder.record() waits for the next aligned start, records,
 *      and downloads the file. dashboardRecorder.cancel() aborts.
 *
 * Keep the tab visible, keep the mouse off the panels, and do not scroll or
 * resize while it records.
 * Nothing in the notebook is modified. Reload the page to remove everything.
 *
 * It relies on React and ECharts internals, which can change between versions.
 */
(() => {
  'use strict';

  // ------------------------------------------------------------------ config

  const CONFIG = {
    fileName: 'dashboard.mp4',
    width: 1576, // same proportions as the dashboard, so no side bars
    height: 1200,
    fps: 60, // upper limit: the real rate depends on the display and the load
    bitrate: 16e6,
    mimeType: 'video/mp4;codecs=avc1.64002A', // H.264 High, level 4.2
    closeUpPixelRatio: 1.75, // charts are re-rendered at this scale in close-ups
    minDuration: 21, // from here on, stop as soon as the headline scrambles
    maxDuration: 21.85, // hard stop, just before the candlesticks restart at 22 s
  };

  // Order of the charts in the DOM.
  const HEADLINE = 0;
  const CANDLES = 2;

  // The animations follow the wall clock (epoch seconds):
  //   candlestick replay restarts when epoch % 11 === 0
  //   world map wave restarts when     epoch % 35 === 0
  // Starting at map phase 10 makes new cities light up during the map shot.
  // The map only refreshes about every 3 s, so the moment can slip; phase 9
  // once let it land just after the camera left the map.
  // Both conditions are met together once every 385 s.
  const isGoodStart = (epoch) => epoch % 11 === 0 && epoch % 35 === 10;

  // ----------------------------------------------------- find ECharts charts

  // ECharts is not a global here, so look for the instance in the React fiber
  // tree: either a hook holding it, or an echarts-for-react class component.
  function findChart(el) {
    let node = el;
    for (let up = 0; up < 4 && node; up++, node = node.parentElement) {
      const key = Object.keys(node).find((k) => k.startsWith('__reactFiber$'));
      if (!key) continue;
      let fiber = node[key];
      for (let depth = 0; depth < 25 && fiber; depth++, fiber = fiber.return) {
        let hook = fiber.memoizedState;
        for (let i = 0; i < 40 && hook && typeof hook === 'object'; i++, hook = hook.next) {
          const value = hook.memoizedState;
          for (const x of [value, value && value.current]) {
            if (x && typeof x.getZr === 'function' && x.getDom && x.getDom() === el) return x;
          }
        }
        const instance = fiber.stateNode;
        if (instance && typeof instance.getEchartsInstance === 'function') {
          try {
            return instance.getEchartsInstance();
          } catch (_) {
            /* keep looking */
          }
        }
      }
    }
    return null;
  }

  const charts = [...document.querySelectorAll('[_echarts_instance_]')].map(findChart);
  if (!charts.length || charts.some((c) => !c)) {
    throw new Error('Could not find every ECharts instance on this page');
  }

  let scroller = charts[0].getDom();
  while (scroller && !/GridScroll/.test(String(scroller.className))) {
    scroller = scroller.parentElement;
  }
  if (!scroller) throw new Error('Could not find the dashboard scroll container');

  const seriesCount = (chart, series) => {
    try {
      return charts[chart].getModel().getSeries()[series].getData().count();
    } catch (_) {
      return null; // the chart is between two refreshes
    }
  };

  // The headline dots move to new positions on every refresh. It is readable
  // when nearly all of them have reached the position set by the layout.
  function headlineIsReadable() {
    try {
      let total = 0;
      let moving = 0;
      for (const series of charts[HEADLINE].getModel().getSeries()) {
        const data = series.getData();
        for (let i = 0; i < data.count(); i += 2) {
          const el = data.getItemGraphicEl(i);
          const target = data.getItemLayout(i);
          if (!el || !target) continue;
          total++;
          if (Math.abs(el.x - target[0]) + Math.abs(el.y - target[1]) > 4) moving++;
        }
      }
      return total > 0 && moving / total < 0.1;
    } catch (_) {
      return false;
    }
  }

  // ------------------------------------------------ read the layout, once

  let layout = null;

  async function readLayout() {
    scroller.scrollTop = 0;
    await document.fonts.ready;

    const origin = scroller.getBoundingClientRect();
    const rel = (r) => ({
      x: r.left - origin.left,
      y: r.top - origin.top,
      w: r.width,
      h: r.height,
    });

    // Panel cards and any other filled background.
    const boxes = [];
    for (const el of scroller.querySelectorAll('*')) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (rect.width < 5 || rect.height < 3) continue;
      if (style.visibility === 'hidden' || style.opacity === '0') continue;
      const isCell = /CellWrapper/.test(String(el.className));
      const isFilled =
        rect.width > 100 && rect.height > 15 && style.backgroundColor !== 'rgba(0, 0, 0, 0)';
      if (!isCell && !isFilled) continue;
      boxes.push({
        ...rel(rect),
        fill: style.backgroundColor,
        radius: isCell ? 8 : 0,
        border: isCell ? style.borderTopColor : null,
      });
    }

    // Titles, refresh intervals and the countdown. The DOM node is kept, so the
    // text is read again on every frame and the countdown keeps ticking.
    const texts = [];
    const walker = document.createTreeWalker(scroller, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim()) continue;
      const parent = node.parentElement;
      const style = getComputedStyle(parent);
      if (/STYLE|SCRIPT/.test(parent.tagName) || style.visibility === 'hidden') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (rect.width < 2) continue;
      const box = rel(rect);
      texts.push({
        node,
        x: box.x,
        y: box.y + box.h / 2,
        font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
        color: style.color,
      });
    }

    // Small SVG icons, turned into images.
    const icons = [];
    for (const svg of scroller.querySelectorAll('svg')) {
      const rect = svg.getBoundingClientRect();
      const style = getComputedStyle(svg);
      let opacity = 1;
      for (let n = svg; n && n !== scroller; n = n.parentElement) {
        opacity *= Number(getComputedStyle(n).opacity);
      }
      if (rect.width < 4 || rect.width > 40 || opacity < 0.05) continue;
      if (style.visibility === 'hidden') continue;
      const copy = svg.cloneNode(true);
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      copy.setAttribute('width', rect.width * 3);
      copy.setAttribute('height', rect.height * 3);
      copy.setAttribute('style', `color:${style.color}`);
      if (style.fill !== 'rgb(0, 0, 0)') copy.setAttribute('fill', style.fill);
      const image = new Image();
      image.src =
        'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
      try {
        await image.decode();
        icons.push({ image, ...rel(rect) });
      } catch (_) {
        /* skip icons that cannot be drawn */
      }
    }

    layout = {
      width: scroller.clientWidth,
      height: scroller.scrollHeight,
      background: getComputedStyle(scroller).backgroundColor,
      boxes,
      texts,
      icons,
      charts: charts.map((c) => rel(c.getDom().getBoundingClientRect())),
    };
  }

  // ---------------------------------------------------------- virtual camera

  // A camera is a centre point plus the width it covers, in dashboard pixels.
  // Coordinates assume the dashboard is about 2063 x 1568.
  function buildKeyframes() {
    const full = { x: layout.width / 2, y: layout.height / 2, w: layout.width };
    const tree = { x: 1574, y: 358, w: 990 };
    const map = { x: 910, y: 1131, w: 1160 };
    const candlesFrom = { x: 760, y: 366, w: 980 };
    const candlesTo = { x: 895, y: 366, w: 960 };
    return [
      { t: 0, cam: full },
      { t: 8.2, cam: full }, // one whole replay, no camera movement
      { t: 9.2, cam: tree },
      { t: 10.3, cam: tree },
      { t: 11.4, cam: map },
      { t: 14.7, cam: map },
      { t: 15.8, cam: candlesFrom, gentle: true }, // slow pan with the price
      { t: 18.3, cam: candlesTo },
      { t: 19.4, cam: full },
      { t: Infinity, cam: full },
    ];
  }

  const smoothstep = (u) => u * u * (3 - 2 * u);
  const smootherstep = (u) => u * u * u * (u * (6 * u - 15) + 10);

  function cameraAt(keyframes, t) {
    let i = 0;
    while (t >= keyframes[i + 1].t) i++;
    const from = keyframes[i];
    const to = keyframes[i + 1];
    if (from.cam === to.cam) return from.cam;
    const linear = (t - from.t) / (to.t - from.t);
    const u = from.gentle ? smoothstep(linear) : smootherstep(linear);
    return {
      x: from.cam.x + (to.cam.x - from.cam.x) * u,
      y: from.cam.y + (to.cam.y - from.cam.y) * u,
      w: from.cam.w * Math.pow(to.cam.w / from.cam.w, u), // even-looking zoom
    };
  }

  // ------------------------------------------------------------ draw a frame

  const canvas = document.createElement('canvas');
  canvas.width = CONFIG.width;
  canvas.height = CONFIG.height;
  const ctx = canvas.getContext('2d', { alpha: false });

  const closeUps = []; // last high-resolution render of each chart
  let frameCount = 0;

  function drawFrame(cam) {
    const zoom = CONFIG.width / cam.w;
    const viewHeight = CONFIG.height / zoom;
    const left = cam.x - cam.w / 2;
    const top = cam.y - viewHeight / 2;
    const isVisible = (r) =>
      r.x < left + cam.w && r.x + r.w > left && r.y < top + viewHeight && r.y + r.h > top;
    frameCount++;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = layout.background;
    ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);
    ctx.setTransform(zoom, 0, 0, zoom, -left * zoom, -top * zoom);
    ctx.imageSmoothingQuality = 'high';

    for (const box of layout.boxes) {
      if (!isVisible(box)) continue;
      ctx.fillStyle = box.fill;
      ctx.beginPath();
      if (box.radius) ctx.roundRect(box.x, box.y, box.w, box.h, box.radius);
      else ctx.rect(box.x, box.y, box.w, box.h);
      ctx.fill();
      if (box.border) {
        ctx.strokeStyle = box.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    charts.forEach((chart, i) => {
      const box = layout.charts[i];
      if (!isVisible(box)) {
        closeUps[i] = null;
        return;
      }
      if (zoom <= 0.95) {
        // Full view: the canvases on screen already have enough detail.
        closeUps[i] = null;
        for (const layer of chart.getDom().querySelectorAll('canvas')) {
          ctx.drawImage(layer, box.x, box.y, box.w, box.h);
        }
        return;
      }
      // Close-up: render the chart again at a higher resolution. Each chart
      // does it every second frame, alternating, to spread the work.
      if (!closeUps[i] || (frameCount + i) % 2 === 0) {
        closeUps[i] = chart
          .getZr()
          .painter.getRenderedCanvas({ pixelRatio: CONFIG.closeUpPixelRatio });
      }
      ctx.drawImage(closeUps[i], box.x, box.y, box.w, box.h);
    });

    for (const icon of layout.icons) ctx.drawImage(icon.image, icon.x, icon.y, icon.w, icon.h);

    ctx.textBaseline = 'middle';
    for (const text of layout.texts) {
      ctx.font = text.font;
      ctx.fillStyle = text.color;
      ctx.fillText(text.node.textContent, text.x, text.y + 1);
    }
  }

  // ------------------------------------------------------------------ record

  let busy = false;
  let cancelled = false;
  let lastBlob = null;

  function nextStart() {
    let epoch = Math.ceil(Date.now() / 1000 + 3);
    while (!isGoodStart(epoch)) epoch++;
    return epoch;
  }

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  async function record() {
    if (busy) throw new Error('Already recording');
    if (!MediaRecorder.isTypeSupported(CONFIG.mimeType)) {
      throw new Error(`This browser cannot record ${CONFIG.mimeType}`);
    }
    busy = true;
    cancelled = false;
    let recorder = null;
    let stream = null;
    try {
      closePreview();
      await readLayout();
      const keyframes = buildKeyframes();

      const startEpoch = nextStart();
      console.log(`Recording starts in ${Math.round(startEpoch - Date.now() / 1000)} s`);

      // Wait for the start time, then for the candlestick chart to be empty.
      for (;;) {
        await nextFrame();
        if (cancelled) return null;
        if (Date.now() < startEpoch * 1000 - 50) continue;
        const candles = seriesCount(CANDLES, 0);
        if (candles !== null && candles < 8) break;
      }

      // captureStream(0) adds a frame only when requestFrame() is called.
      stream = canvas.captureStream(0);
      const track = stream.getVideoTracks()[0];
      const chunks = [];
      recorder = new MediaRecorder(stream, {
        mimeType: CONFIG.mimeType,
        videoBitsPerSecond: CONFIG.bitrate,
      });
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const stopped = new Promise((resolve) => {
        recorder.onstop = resolve;
      });

      drawFrame(cameraAt(keyframes, 0));
      recorder.start();
      track.requestFrame();

      const startedAt = performance.now();
      const gaps = [];
      let lastDraw = startedAt;
      let lastSlot = 0;
      let wasReadable = false;

      for (;;) {
        await nextFrame();
        if (cancelled) return null;
        const now = performance.now();
        const t = (now - startedAt) / 1000;

        if (t >= CONFIG.maxDuration) break;
        if (t >= CONFIG.minDuration) {
          // Stop before drawing the first scrambled frame.
          const readable = headlineIsReadable();
          if (wasReadable && !readable) break;
          wasReadable = readable;
        }

        const slot = Math.floor(t * CONFIG.fps + 0.3);
        if (slot === lastSlot) continue;
        lastSlot = slot;
        drawFrame(cameraAt(keyframes, t));
        track.requestFrame();
        gaps.push(now - lastDraw);
        lastDraw = now;
      }

      recorder.stop();
      await stopped;
      lastBlob = new Blob(chunks, { type: 'video/mp4' });

      const stutters = gaps.filter((gap) => gap > 40).length;
      console.log(
        `Done: ${gaps.length + 1} frames, ${stutters} gaps over 40 ms, ` +
          `${(lastBlob.size / 1e6).toFixed(1)} MB`
      );
      download();
      return lastBlob;
    } finally {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      if (stream) stream.getTracks().forEach((track) => track.stop());
      busy = false;
    }
  }

  function download(fileName = CONFIG.fileName) {
    if (!lastBlob) throw new Error('Nothing recorded yet');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(lastBlob);
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  // ----------------------------------------------------------------- preview

  let overlay = null;

  async function preview(t = 0) {
    if (busy) throw new Error('Recording in progress');
    closePreview();
    await readLayout();
    drawFrame(cameraAt(buildKeyframes(), t));
    overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:99999;background:#000;display:flex;' +
      'align-items:center;justify-content:center';
    canvas.style.cssText = 'max-width:100%;max-height:100%';
    overlay.appendChild(canvas);
    document.body.appendChild(overlay);
  }

  function closePreview() {
    if (overlay) overlay.remove();
    overlay = null;
  }

  window.dashboardRecorder = {
    config: CONFIG,
    record,
    preview,
    closePreview,
    download,
    cancel: () => {
      cancelled = true;
    },
  };
  console.log('Ready. Run dashboardRecorder.record(), or dashboardRecorder.preview(10).');
})();
