// Бесконечное поле: 19 пар «текст + живой чертёж» на одной плоскости.
// Пустое место тянется мышкой, колесо — масштаб. Чертежи живут в iframe,
// поэтому масштаб поля их не ломает (как вложения в Miro).
(function () {
  var DATA = window.__DATA__ || { models: [], solutions: {}, proofs: {} };
  var MODELS = DATA.models || [];
  var SOL = DATA.solutions || {};
  var PR = DATA.proofs || {};

  var TXT_W = 620;      // колонка текста
  var FIG_X = 660;      // отступ чертежа от текста
  var APP_W = 560, APP_H = 400;
  var FIG_W = APP_W + 16;  // ширина листа с чертежом
  var COL_PITCH = 1420;  // шаг между колонками блоков
  var CELL_GAP = 120;    // вертикальный зазор между блоками в колонке

  var GROUP = { z1: "Задачи 1–4", e1: "Упражнения 1–4", z5: "Задачи 5–6", butterfly: "Теорема о бабочке", e7: "Упражнения" };

  var stage = document.getElementById("stage");
  var world = document.getElementById("world");
  var grid = document.getElementById("grid");
  var state = { x: 0, y: 0, z: 1 };
  var cards = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function node(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  function build() {
    var intro = node("div", "intro");
    intro.style.left = "0px";
    intro.style.top = "0px";
    intro.innerHTML =
      '<div class="k">В. Протасов · Квант</div>' +
      '<h1>О двух велосипедистах<br>и вишнёвой косточке</h1>' +
      '<p>19 построений на одном бесконечном поле. Тяни пустое место мышкой, колесо — масштаб. ' +
      'В каждом чертеже точки двигаются: конструкция перестраивается, а утверждение остаётся верным.</p>' +
      '<div class="keys"><span>колесо</span>масштаб<span>перетаскивание</span>сдвиг' +
      '<span>двойной клик</span>подлететь к блоку<span>0</span>всё поле</div>';
    world.appendChild(intro);

    // Строками слева-направо, сверху вниз: первый ряд — 1, 2; второй — 3, 4; и т.д.
    // Каждая модель — текст (TXT_W) + рисунок (FIG_W) в одной ячейке шириной COL_PITCH.
    var CELL_W = FIG_X + FIG_W;
    var rowX = 0, rowY = 400, rowH = 0, maxW = 0;
    var COLS = 2;
    var col = 0, started = false;

    function newRow() {
      rowX = 0;
      rowY += rowH + CELL_GAP;
      rowH = 0;
    }

    MODELS.forEach(function (m, i) {
      if (!started) { started = true; }
      else if (col >= COLS) {
        newRow();
        col = 0;
      }
      var bx = rowX, by = rowY;

      if (GROUP[m.id]) {
        var g = node("div", "group");
        g.style.left = bx + "px";
        g.style.top = (by - 46) + "px";
        g.textContent = GROUP[m.id];
        world.appendChild(g);
      }

      var t = node("div", "b text");
      t.style.left = bx + "px";
      t.style.top = by + "px";
      t.style.width = TXT_W + "px";
      t.setAttribute("data-id", m.id);
      t.innerHTML =
        '<div class="num">' + esc(m.num) + '</div>' +
        '<h2>' + esc(m.title) + '</h2>' +
        '<p class="st">' + esc(m.statement) + '</p>' +
        (PR[m.id] ? '<div class="idea proof"><span>Доказательство</span>' +
           '<ol>' + PR[m.id].map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
           '</div>'
         : (SOL[m.id] ? '<div class="idea"><span>Идея решения</span>' + esc(SOL[m.id]) + '</div>' : '')) ;
      world.appendChild(t);

      var f = node("div", "b fig");
      f.style.left = (bx + FIG_X) + "px";
      f.style.top = by + "px";
      f.style.width = FIG_W + "px";
      f.setAttribute("data-id", m.id);
      f._model = m;
      f._text = t;
      f.innerHTML =
        '<div class="sheet">' +
          '<div class="frwrap" style="width:' + APP_W + 'px;height:' + APP_H + 'px">' +
            '<div class="fph"><span>' + esc(m.num) + ' — рисуется</span></div>' +
            '<iframe class="fr" scrolling="no" title="' + esc(m.num) + '" ' +
              'data-src="fig.html?id=' + encodeURIComponent(m.id) + '" ' +
              'style="width:' + APP_W + 'px;height:' + APP_H + 'px"></iframe>' +
          '</div>' +
        '</div>';
      world.appendChild(f);

      cards.push({ id: m.id, model: m, fig: f, text: t });

      var h = Math.max(t.offsetHeight + 26, APP_H + 16);
      rowH = Math.max(rowH, h);
      rowX += COL_PITCH;
      maxW = Math.max(maxW, rowX);
      col++;
    });

    world.style.height = (rowY + rowH + 160) + "px";
    world.style.width = (maxW + 160) + "px";
  }

  /* ---------------- вид ---------------- */

  function apply(animate) {
    world.style.transition = animate ? "transform .35s cubic-bezier(.22,.61,.36,1)" : "";
    world.style.transform = "translate3d(" + state.x.toFixed(2) + "px," + state.y.toFixed(2) + "px,0) scale(" + state.z + ")";
    var s = 32 * state.z;
    grid.style.backgroundSize = s + "px " + s + "px";
    grid.style.backgroundPosition = state.x + "px " + state.y + "px";
    var zi = document.getElementById("zoomval");
    if (zi) zi.textContent = Math.round(state.z * 100) + "%";
    syncFrames(false);
  }

  // Апплет тяжёлый: при отдалении он всё равно нечитаем, поэтому держим
  // живыми только те чертежи, что видны крупно, и не больше 4 одновременно.
  var syncTimer = null;
  var queue = [];
  var activeLoads = 0;
  var MAX_LOADS = 4;

  function frameKey(c) {
    var fr = c.fig.querySelector(".fr");
    return fr;
  }

  function pumpQueue() {
    while (activeLoads < MAX_LOADS && queue.length) {
      var fr = queue.shift();
      if (!fr || fr.getAttribute("data-loaded") === "1") continue;
      activeLoads++;
      fr._done = function () {
        activeLoads--;
        pumpQueue();
      };
      fr.addEventListener("load", function once() {
        fr.removeEventListener("load", once);
        if (fr._done) { fr._done(); fr._done = null; }
      });
      fr.setAttribute("src", fr.getAttribute("data-src"));
      fr.setAttribute("data-loaded", "1");
      // подстраховка, если load не придёт
      setTimeout(function () {
        if (fr._done) { activeLoads--; fr._done = null; pumpQueue(); }
      }, 9000);
    }
  }

  function syncFrames(force) {
    if (syncTimer && !force) return;
    syncTimer = setTimeout(function () {
      syncTimer = null;
      // мелко — чертёж не читается: выгружаем всё тяжёлое
      var tooSmall = state.z * APP_W < 330;
      var lim = Math.max(innerWidth, innerHeight) * 0.55 + 420;
      cards.forEach(function (c) {
        var fr = frameKey(c);
        if (!fr) return;
        var fx = parseFloat(c.fig.style.left) || 0;
        var fy = parseFloat(c.fig.style.top) || 0;
        var cx = state.x + (fx + APP_W / 2) * state.z;
        var cy = state.y + (fy + APP_H / 2) * state.z;
        var d = Math.hypot(cx - innerWidth / 2, cy - innerHeight / 2);
        var loaded = fr.getAttribute("data-loaded") === "1";
        var inQueue = fr.getAttribute("data-queued") === "1";
        var ph = c.fig.querySelector(".fph");
        if (ph) ph.style.display = loaded ? "none" : "flex";
        if (tooSmall || d > lim * 2.2) {
          if (loaded) {
            fr.removeAttribute("src");
            fr.removeAttribute("data-loaded");
            fr.removeAttribute("data-queued");
          }
          if (inQueue) { fr.removeAttribute("data-queued"); queue = queue.filter(function (q) { return q !== fr; }); }
          return;
        }
        if (d < lim && !loaded && !inQueue) {
          fr.setAttribute("data-queued", "1");
          queue.push(fr);
          pumpQueue();
        }
      });
    }, force ? 0 : 150);
  }

  function zoomAt(cx, cy, factor, animate) {
    var z0 = state.z;
    var z1 = Math.max(0.1, Math.min(2.4, z0 * factor));
    if (Math.abs(z1 - z0) < 1e-6) return;
    state.x = cx - (cx - state.x) * (z1 / z0);
    state.y = cy - (cy - state.y) * (z1 / z0);
    state.z = z1;
    apply(animate);
  }

  function centerOn(wx, wy, z, animate) {
    state.z = z;
    state.x = innerWidth / 2 - wx * z;
    state.y = innerHeight / 2 - wy * z;
    apply(animate);
  }

  function bounds() {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    Array.prototype.forEach.call(world.children, function (c) {
      if (c.classList.contains("group")) return;
      var l = parseFloat(c.style.left) || 0, t = parseFloat(c.style.top) || 0;
      x0 = Math.min(x0, l); y0 = Math.min(y0, t);
      x1 = Math.max(x1, l + c.offsetWidth); y1 = Math.max(y1, t + c.offsetHeight);
    });
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  function fitAll(animate) {
    var b = bounds();
    var pad = 60;
    // не мельче 28%: иначе текст не читается и чертежи всё равно не грузятся
    var z = Math.min((innerWidth - pad * 2) / (b.x1 - b.x0), (innerHeight - pad * 2) / (b.y1 - b.y0));
    z = Math.max(0.28, Math.min(1.1, z));
    state.z = z;
    state.x = (innerWidth - (b.x1 - b.x0) * z) / 2 - b.x0 * z;
    state.y = 80 - b.y0 * z;
    apply(animate);
  }

  // Двойной клик по блоку подлетает к паре «текст + чертёж» целиком,
  // а не только к чертежу: иначе длинное решение обрезается слева.
  function focusOn(c) {
    var t = c.text, f = c.fig;
    var x0 = Math.min(parseFloat(t.style.left) || 0, parseFloat(f.style.left) || 0);
    var x1 = Math.max((parseFloat(t.style.left) || 0) + (t.offsetWidth || TXT_W),
                      (parseFloat(f.style.left) || 0) + (f.offsetWidth || FIG_W));
    var y0 = Math.min(parseFloat(t.style.top) || 0, parseFloat(f.style.top) || 0);
    var y1 = Math.max((parseFloat(t.style.top) || 0) + (t.offsetHeight || 400),
                      (parseFloat(f.style.top) || 0) + APP_H + 16);
    var pw = Math.max(x1 - x0, 200), ph = Math.max(y1 - y0, 200);
    // Высота текста у сложных задач больше экрана: целиком вписать нельзя,
    // поэтому ограничиваем её разумным окном и ставим блок от верха.
    var z = Math.min(1.2, (innerWidth - 120) / pw, (innerHeight - 120) / Math.min(ph, 760));
    z = Math.max(0.32, z);
    state.z = z;
    state.x = Math.round((innerWidth - pw * z) / 2 - x0 * z);
    state.y = Math.round(70 - y0 * z);
    apply(true);
  }

  /* ---------------- ввод ---------------- */

  function initInput() {
    stage.addEventListener("wheel", function (ev) {
      if (ev.target.closest("input, iframe")) return;
      ev.preventDefault();
      var f = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.06 : 0.0017));
      zoomAt(ev.clientX, ev.clientY, f, false);
    }, { passive: false });

    var drag = null;
    stage.addEventListener("pointerdown", function (ev) {
      if (ev.target.closest("button, input, iframe")) return;
      drag = { sx: ev.clientX, sy: ev.clientY, x0: state.x, y0: state.y };
      stage.classList.add("panning");
      stage.setPointerCapture(ev.pointerId);
    });

    stage.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      state.x = drag.x0 + (ev.clientX - drag.sx);
      state.y = drag.y0 + (ev.clientY - drag.sy);
      apply(false);
    });

    function stop() { drag = null; stage.classList.remove("panning"); }
    stage.addEventListener("pointerup", stop);
    stage.addEventListener("pointercancel", stop);

    stage.addEventListener("dblclick", function (ev) {
      if (ev.target.closest("button, input, iframe")) return;
      var b = ev.target.closest(".b");
      if (!b) return;
      var c = cards.filter(function (x) { return x.fig === b || x.text === b; })[0];
      if (c) focusOn(c);
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.target.matches("input, textarea")) return;
      var cx = innerWidth / 2, cy = innerHeight / 2;
      if (ev.key === "+" || ev.key === "=") zoomAt(cx, cy, 1.22, true);
      else if (ev.key === "-" || ev.key === "_") zoomAt(cx, cy, 1 / 1.22, true);
      else if (ev.key === "0") fitAll(true);
      else if (ev.key === "ArrowLeft") { state.x += 140; apply(false); }
      else if (ev.key === "ArrowRight") { state.x -= 140; apply(false); }
      else if (ev.key === "ArrowUp") { state.y += 140; apply(false); }
      else if (ev.key === "ArrowDown") { state.y -= 140; apply(false); }
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-zoom]"), function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-zoom");
        var cx = innerWidth / 2, cy = innerHeight / 2;
        if (v === "in") zoomAt(cx, cy, 1.3, true);
        else if (v === "out") zoomAt(cx, cy, 1 / 1.3, true);
        else if (v === "fit") fitAll(true);
        else if (v === "start") centerOn((FIG_X + FIG_W) / 2, 360, startZ(), true);
      });
    });
  }

  function startZ() {
    var z = Math.min(1, (innerWidth - 110) / (FIG_X + FIG_W));
    return Math.max(0.46, z);
  }

  function start() {
    build();
    initInput();
    // стартовый вид: заголовок и первый блок целиком, дальше поле уходит вправо и вниз
    var z = Math.max(0.5, Math.min(0.9, (innerWidth - 110) / (FIG_X + FIG_W + 70)));
    state.z = z;
    state.x = 70;
    state.y = 40;
    apply(false);
    syncFrames(true);
    window.addEventListener("resize", function () { apply(false); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
