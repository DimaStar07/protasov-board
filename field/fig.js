// Один чертёж в изолированном фрейме.
// Внутри фрейма апплет живёт в собственных пикселях, поэтому масштаб поля
// (CSS-трансформа снаружи) его не ломает.
(function () {
  var MODELS = window.__MODELS__ || [];
  var q = new URLSearchParams(location.search);
  var id = q.get("id");
  var MODEL = null;
  for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) { MODEL = MODELS[i]; break; }

  var APP_W = 560, APP_H = 400;

  function hexToRgb(h) {
    h = String(h).replace("#", "");
    if (h.length !== 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function applyStyle(g, name, st) {
    if (!g.exists(name)) return;
    try {
      if (st.color) {
        var rgb = hexToRgb(st.color);
        if (rgb) g.setColor(name, rgb[0], rgb[1], rgb[2]);
      }
      if (st.dash !== undefined) g.setLineStyle(name, st.dash);
      if (st.thick) g.setLineThickness(name, st.thick);
      if (st.fill !== undefined && st.fill > 0) g.setFilling(name, st.fill);
      if (st.pointStyle !== undefined) g.setPointStyle(name, st.pointStyle);
    } catch (e) {}
  }

  // getViewProperties() отдаёт СТРОКУ JSON, а не объект.
  function viewProps(g) {
    try {
      var raw = g.getViewProperties();
      if (typeof raw === "string") raw = JSON.parse(raw);
      return raw;
    } catch (e) { return null; }
  }

  function setRect(g, cx, cy, s) {
    var vp = viewProps(g);
    var w = vp.width * s, h = vp.height * s;
    g.setCoordSystem(cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2);
  }

  // Габарит по объектам. maxSpan отсекает гигантов (образы при инверсии),
  // near — привязка к якорному прямоугольнику: берём только то, что рядом.
  function contentBox(g, keep, maxSpan, near) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    function add(x, y) {
      if (!isFinite(x) || !isFinite(y)) return;
      if (near && (x < near.x0 || x > near.x1 || y < near.y0 || y > near.y1)) return;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
    }
    // Для боксов (окружности, эллипсы) проверяем ЦЕНТР, а не весь бокс:
    // окружность с центром в конструкции берём целиком, даже если она
    // торчит за якорь. Образы при инверсии (e18) имеют центр далеко —
    // они в кадр не попадают и чертёж не ужимают.
    function addBox(x0, y0, x1, y1) {
      if (!isFinite(x0) || !isFinite(x1) || !isFinite(y0) || !isFinite(y1)) return;
      if (maxSpan && (x1 - x0 > maxSpan || y1 - y0 > maxSpan)) return;
      var mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      if (near && (mx < near.x0 || mx > near.x1 || my < near.y0 || my > near.y1)) return;
      add(x0, y0); add(x1, y1);
    }
    g.getAllObjectNames().forEach(function (n) {
      if (!keep[n]) return;
      var ty;
      try { ty = g.getObjectType(n); } catch (e) { return; }
      try {
        if (ty === "point") {
          add(g.getXcoord(n), g.getYcoord(n));
        } else if (ty === "circle") {
          // getValue("x(c)") даёт 0 для окружности! Нужен центр явно.
          var c = g.getValue("x(Center(" + n + "))"), d = g.getValue("y(Center(" + n + "))");
          var r = g.getValue("Radius(" + n + ")");
          if (isFinite(c) && isFinite(d) && isFinite(r)) addBox(c - r, d - r, c + r, d + r);
        } else if (ty === "ellipse") {
          var ec = g.getValue("x(Center(" + n + "))"), ed = g.getValue("y(Center(" + n + "))");
          var a = g.getValue("a(" + n + ")"), bb = g.getValue("b(" + n + ")");
          if (isFinite(ec) && isFinite(ed)) addBox(ec - (isFinite(a) ? a : 1), ed - (isFinite(bb) ? bb : 1), ec + (isFinite(a) ? a : 1), ed + (isFinite(bb) ? bb : 1));
        } else if (ty === "segment" || ty === "arc") {
          var sx = g.getValue("x(AbsoluteStartPoint(" + n + "))");
          var sy = g.getValue("y(AbsoluteStartPoint(" + n + "))");
          var ex = g.getValue("x(AbsoluteEndPoint(" + n + "))");
          var ey = g.getValue("y(AbsoluteEndPoint(" + n + "))");
          add(sx, sy); add(ex, ey);
        } else if (/polygon|quadrilateral|triangle|pentagon|hexagon/.test(ty)) {
          var def = g.getDefinitionString ? g.getDefinitionString(n) : "";
          (def.match(/[A-Za-z][A-Za-z0-9_]*/g) || []).forEach(function (v) {
            if (g.exists(v) && g.getObjectType(v) === "point") add(g.getXcoord(v), g.getYcoord(v));
          });
        }
      } catch (e) {}
    });
    if (!isFinite(b.x0)) return null;
    return b;
  }

  // Габарит только по точкам: от него считаем, что считать гигантом.
  function pointSpan(g, keep) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    g.getAllObjectNames().forEach(function (n) {
      if (!keep[n]) return;
      try {
        if (g.getObjectType(n) !== "point") return;
        var x = g.getXcoord(n), y = g.getYcoord(n);
        if (!isFinite(x) || !isFinite(y)) return;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      } catch (e) {}
    });
    if (!isFinite(x0)) return 0;
    return Math.max(x1 - x0, y1 - y0);
  }

  async function fitView(g, keep, pts) {
    // Кадр = все видимые объекты, но без «гигантов»: образы окружностей при
    // инверсии (e18) в сотни раз больше чертежа и, попав в кадр, ужимают всё
    // в точку. Порог — от габарита подвижных точек.
    var span = pointSpan(g, keep);
    var b = contentBox(g, keep, Math.max(span * 4, 4), null);
    if (!b || !isFinite(b.x0)) b = contentBox(g, keep, 0, null);
    var cx = 0, cy = 0, w0 = 4, h0 = 4;
    if (b) {
      cx = (b.x0 + b.x1) / 2; cy = (b.y0 + b.y1) / 2;
      w0 = Math.max(b.x1 - b.x0, 1.2);
      h0 = Math.max(b.y1 - b.y0, 1.2);
    } else if (pts.length) {
      var xmn = pts[0][0], xmx = pts[0][0], ymn = pts[0][1], ymx = pts[0][1];
      pts.forEach(function (p) {
        if (p[0] < xmn) xmn = p[0]; if (p[0] > xmx) xmx = p[0];
        if (p[1] < ymn) ymn = p[1]; if (p[1] > ymx) ymx = p[1];
      });
      cx = (xmn + xmx) / 2; cy = (ymn + ymx) / 2;
      w0 = Math.max(xmx - xmn, 1.2); h0 = Math.max(ymx - ymn, 1.2);
    }
    var FILL = 0.74;
    for (var i = 0; i < 3; i++) {
      var vp = viewProps(g);
      var s = Math.max(w0 / (vp.width * FILL), h0 / (vp.height * FILL));
      setRect(g, cx, cy, s);
      var vp2 = viewProps(g);
      if (Math.abs(vp2.invXscale - vp2.invYscale) < 1e-12) break;
    }
  }

  function findSliders(m) {
    var src = (m.pre || []).concat(m.post || []);
    var out = [];
    for (var i = 0; i < src.length; i++) {
      var mm = /^([A-Za-z][A-Za-z0-9_]*)=Slider\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([\d.]+)\s*\)/.exec(src[i]);
      if (mm) out.push({ name: mm[1], min: parseFloat(mm[2]), max: parseFloat(mm[3]), step: parseFloat(mm[4]) });
    }
    return out;
  }

  function findSlider(m) {
    var all = findSliders(m);
    if (!all.length) return null;
    for (var i = 0; i < all.length; i++) if (all[i].name === m.animate) return all[i];
    return all[0];
  }

  var DIAG = [];
  var refitArgs = null;

  // Повторная подгонка кадра: размеры апплета и шрифтов меняются после
  // первичной отрисовки, поэтому старый кадр оказывается смещённым.
  async function refit() {
    if (!refitArgs) return;
    try {
      var g = refitArgs.g;
      if (MODEL.animate && autoSlider) {
        // Подвижная точка обегает окружность — кадр должен покрыть весь ход,
        // иначе при прокрутке ползунка чертёж уезжает за край.
        if (!autoBox) autoBox = await animBox();
        if (autoBox) await fitBox(g, autoBox);
        else await fitView(g, refitArgs.keep, refitArgs.pts);
      } else {
        await fitView(g, refitArgs.keep, refitArgs.pts);
      }
      report(g, refitArgs.fitKeep);
    } catch (e) {}
  }

  // Диагностика: инварианты и отступы содержимого до края кадра.
  function report(g, fitKeep) {
    var out = [];
    (MODEL.checks || []).forEach(function (ch, i) {
      var nm = "vk" + i, v = null;
      try { if (g.evalCommand(nm + "=" + ch.expr)) { v = g.getValue(nm); g.evalCommand("Delete(" + nm + ")"); } } catch (e) {}
      out.push({ name: ch.name, value: (typeof v === "number" && isFinite(v)) ? v : null });
    });
    var d = { id: MODEL.id, checks: out };
    try {
      var vp = viewProps(g);
      var cb = contentBox(g, fitKeep, Math.max(pointSpan(g, fitKeep) * 4, 4), null);
      d.view = { w: vp.width, h: vp.height,
        x0: vp.xMin, y0: vp.yMin,
        x1: vp.xMin + vp.width * vp.invXscale,
        y1: vp.yMin + vp.height * vp.invYscale,
        uniform: Math.abs(vp.invXscale - vp.invYscale) < 1e-9 };
      if (cb) {
        d.content = { x0: cb.x0, y0: cb.y0, x1: cb.x1, y1: cb.y1,
          padPx: [
            (cb.x0 - d.view.x0) / vp.invXscale,
            (cb.y0 - d.view.y0) / vp.invYscale,
            (d.view.x1 - cb.x1) / vp.invXscale,
            (d.view.y1 - cb.y1) / vp.invYscale
          ] };
      }
    } catch (e) {}
    var ex = -1;
    for (var k = 0; k < DIAG.length; k++) if (DIAG[k].id === MODEL.id) ex = k;
    if (ex >= 0) DIAG[ex] = d; else DIAG.push(d);
    var pre = document.getElementById("diag");
    if (pre) pre.textContent = JSON.stringify(DIAG);
  }

  async function runModel(g, MODEL) {
    var slider = findSlider(MODEL);
    var sliders = findSliders(MODEL);
    var sliderNames = {};
    sliders.forEach(function (s) { sliderNames[s.name] = 1; });

    MODEL.pre.forEach(function (c) { try { g.evalCommand(c); } catch (e) {} });
    (MODEL.init || []).forEach(function (it) { try { if (g.exists(it[0])) g.setCoords(it[0], it[1], it[2]); } catch (e) {} });
    (MODEL.initValues || []).forEach(function (it) { try { if (g.exists(it[0])) g.setValue(it[0], it[1]); } catch (e) {} });
    MODEL.post.forEach(function (c) { try { g.evalCommand(c); } catch (e) {} });

    var st = MODEL.style || {};
    Object.keys(st).forEach(function (n) { applyStyle(g, n, st[n]); });

    try { g.setAxesVisible(false, false); g.setGridVisible(false); } catch (e) {}
    try { if (g.setPerspective) g.setPerspective("G"); } catch (e) {}
    try { if (g.setAlgebraViewVisible) g.setAlgebraViewVisible(false); } catch (e) {}

    var keep = {};
    Object.keys(st).forEach(function (n) { keep[n] = 1; });
    (MODEL.moves || []).forEach(function (n) { keep[n] = 1; });
    (MODEL.show || []).forEach(function (n) { keep[n] = 1; });
    (MODEL.initValues || []).forEach(function (it) { if (!sliderNames[it[0]]) keep[it[0]] = 1; });
    if (MODEL.animate && !sliderNames[MODEL.animate]) keep[MODEL.animate] = 1;

    var MAIN = /^(A|B|C|D|E|F|H|K|L|M|N|O|P|Q|R|S|V|W|X|U|T[1-4]?|P[12]|Q[12]|M[12]|N[12]|A[12]|B[12]|E[12]|F[12]|O[12]|V0|VA|Ca|Cb|c|c[12]|k[1-4]|big|small|alpha|gam)$/;
    var names = g.getAllObjectNames();
    (MODEL.hide || []).forEach(function (n) { delete keep[n]; });
    names.forEach(function (n) {
      if (MAIN.test(n)) keep[n] = 1;
      // Текстовые объекты моделей (подписи вида «θ = …») на доске дублируют
      // HTML-ползунок, поэтому их не показываем.
    });
    (MODEL.hide || []).forEach(function (n) { keep[n] = 0; });
    sliders.forEach(function (s) { keep[s.name] = 0; });
    names.forEach(function (n) {
      if (sliderNames[n]) { try { g.setLabelVisible(n, false); } catch (e) {} }
    });

    names.forEach(function (n) {
      try { g.setVisible(n, !!keep[n]); } catch (e) {}
      try { g.setFixed(n, false); } catch (e) {}
    });

    var labList = MODEL.label || null;
    var lab = {};
    if (labList) labList.forEach(function (n) { lab[n] = 1; });
    names.forEach(function (n) {
      try {
        var isPt = (g.getObjectType(n) === "point");
        g.setLabelStyle(n, 0);
        g.setLabelVisible(n, !!(keep[n] && isPt && (!labList || lab[n])));
        if (keep[n] && MODEL.caption && MODEL.caption[n]) { g.setCaption(n, MODEL.caption[n]); g.setLabelMode(n, 3); }
      } catch (e) {}
    });
    (MODEL.moves || []).forEach(function (n) {
      try { if (g.exists(n)) g.setPointSize(n, 6); } catch (e) {}
    });

    var pts = [];
    names.forEach(function (n) {
      if (!keep[n]) return;
      try {
        if (g.getObjectType(n) !== "point") return;
        var x = g.getXcoord(n), y = g.getYcoord(n);
        if (isFinite(x) && isFinite(y)) pts.push([x, y]);
      } catch (e) {}
    });
    // MODEL.fit — якорь кадра; остальное добавляем, чтобы подвижные точки и
    // окружности не вылезали за край.
    var fitKeep = {};
    if (MODEL.fit && MODEL.fit.length) MODEL.fit.forEach(function (n) { fitKeep[n] = 1; });
    Object.keys(keep).forEach(function (n) { if (keep[n]) fitKeep[n] = 1; });
    await fitView(g, fitKeep, pts);
    // Апплет меняет размер после вставки в DOM, поэтому первый расчёт кадра
    // почти всегда «мимо». Пересчитываем, когда раскладка устоялась.
    refitArgs = { g: g, keep: fitKeep, fitKeep: fitKeep, pts: pts };
    [180, 600, 1400].forEach(function (t) { setTimeout(refit, t); });

    // Ползунок GeoGebra печатает подпись прямо на чертеже — прячем его,
    // управляем обычным input в панели под апплетом.
    if (slider) {
      var slBox = document.getElementById("sliderbox");
      var rng = document.getElementById("slider");
      var slLab = document.getElementById("sliderlabel");
      if (slBox && rng) {
        rng.min = slider.min; rng.max = slider.max; rng.step = slider.step;
        var cur = 0;
        try { cur = g.getValue(slider.name); } catch (e) {}
        rng.value = cur;
        var upd = function () {
          var v = parseFloat(rng.value);
          try { g.setValue(slider.name, v); g.updateConstruction(); } catch (e) {}
          if (slLab) slLab.textContent = slider.name + " = " + (Math.round(v * 100) / 100) + (slider.max === 360 ? "°" : "");
        };
        rng.addEventListener("input", function () { try { g.stopAnimation(); } catch (e) {} upd(); });
        upd();
        slBox.hidden = false;
      }
    }

    // Автоанимацию НЕ запускаем: кадр подогнан под начальную конфигурацию,
    // при вращении точки уезжают за край. Смотреть — кнопкой «▶».
    if (MODEL.animate && slider) { autoSlider = slider; }

    refitArgs.objects = names.length;
    report(g, fitKeep);
    document.body.setAttribute("data-ready", "1");
    try { parent.postMessage({ board: "ready", id: MODEL.id }, "*"); } catch (e) {}
  }

  function boot() {
    if (!MODEL) { document.body.innerHTML = '<div class="err">нет модели: ' + id + "</div>"; return; }
    var params = {
      appName: "geometry", width: APP_W, height: APP_H, showToolBar: false,
      showAlgebraInput: false, showMenuBar: false, showResetIcon: false,
      showFullscreenButton: false, language: "ru", borderColor: "#ffffff",
      allowStyleBar: false, enableRightClick: false, showZoomButtons: false,
      appletOnLoad: function (api) {
        window.ggbApplet = api;
        setTimeout(function () {
          try { runModel(api, MODEL); }
          catch (e) {
            document.getElementById("ggb").innerHTML = '<div class="err">не построилось: ' + e + "</div>";
          }
        }, 60);
      }
    };
    new GGBApplet(params, true).inject("ggb");
  }

  // кнопки под чертежом
  window.__play = function () { setAuto(true); };
  window.__stop = function () { setAuto(false); };
  window.__reset = function () { location.reload(); };

  var autoTimer = null, autoSlider = null, autoDir = 1, autoVal = 0, autoBox = null, animBusy = false;

  // Кадр на весь ход анимации. Прогоняем ползунок по опорным значениям и
  // объединяем габариты видимых точек: иначе при вращении P₁ и P₂
  // обегают окружности и уезжают за край кадра.
  async function animBox() {
    if (!autoSlider || !refitArgs || animBusy) return autoBox;
    animBusy = true;
    var g = refitArgs.g, box = null;
    var rng = document.getElementById("slider");
    var saved = parseFloat(rng.value);
    var stops = [autoSlider.min, autoSlider.max * 0.25,
      autoSlider.max * 0.5, autoSlider.max * 0.75, autoSlider.max];
    for (var i = 0; i < stops.length; i++) {
      try { g.setValue(autoSlider.name, stops[i]); g.updateConstruction(); } catch (e) {}
      await new Promise(function (r) { setTimeout(r, 150); });
      g.getAllObjectNames().forEach(function (n) {
        if (!refitArgs.keep[n]) return;
        try {
          if (g.getObjectType(n) !== "point") return;
          var x = g.getXcoord(n), y = g.getYcoord(n);
          if (!isFinite(x) || !isFinite(y)) return;
          if (!box) box = { x0: x, x1: x, y0: y, y1: y };
          if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x;
          if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y;
        } catch (e) {}
      });
    }
    try { g.setValue(autoSlider.name, saved); g.updateConstruction(); } catch (e) {}
    rng.value = saved;
    if (box) await fitBox(g, box);
    animBusy = false;
    return box;
  }

  // Подгонка кадра под заданный прямоугольник.
  async function fitBox(g, b) {
    if (!b) return;
    var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    var w0 = Math.max(b.x1 - b.x0, 1.2), h0 = Math.max(b.y1 - b.y0, 1.2);
    var FILL = 0.74;
    for (var i = 0; i < 3; i++) {
      var vp = viewProps(g);
      var s = Math.max(w0 / (vp.width * FILL), h0 / (vp.height * FILL));
      setRect(g, cx, cy, s);
      var vp2 = viewProps(g);
      if (Math.abs(vp2.invXscale - vp2.invYscale) < 1e-12) break;
    }
  }

  function setAuto(on) {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    if (!on || !autoSlider) return;
    var rng = document.getElementById("slider");
    autoTimer = setInterval(function () {
      var v = parseFloat(rng.value) + autoDir * autoSlider.step;
      if (v > autoSlider.max) { v = autoSlider.max; autoDir = -1; }
      if (v < autoSlider.min) { v = autoSlider.min; autoDir = 1; }
      rng.value = v;
      try {
        ggbApplet.setValue(autoSlider.name, v);
        ggbApplet.updateConstruction();
      } catch (e) {}
      var lb = document.getElementById("sliderlabel");
      if (lb) lb.textContent = autoSlider.name + " = " + (Math.round(v * 100) / 100) + (autoSlider.max === 360 ? "°" : "");
    }, 34);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
