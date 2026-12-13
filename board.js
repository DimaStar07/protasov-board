// Рантайм «бесконечной доски»: строит апплеты GeoGebra внутри готовых блоков.
// Вёрстка (текст задач и решений) лежит в index.html статикой.
(function () {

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
        if (rgb) g.setColor(name, rgb[0], rgb[1], rgb[2]);   // "#hex" даёт чёрный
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

  // rect(xMin,xMax,yMin,yMax) задаётся точно, поэтому пропорция
  // прямоугольника обязана совпадать с пропорцией полотна в пикселях.
  function setRect(g, cx, cy, s) {
    var vp = viewProps(g);
    var w = vp.width * s, h = vp.height * s;
    g.setCoordSystem(cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2);
  }

  // Габариты рисунка по объектам. Бесконечные прямые пропускаем:
  // они всегда доходят до края кадра и ломают подгонку.
  function contentBox(g, keep) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    function add(x, y) {
      if (!isFinite(x) || !isFinite(y)) return;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
    }
    g.getAllObjectNames().forEach(function (n) {
      if (!keep[n]) return;
      var ty;
      try { ty = g.getObjectType(n); } catch (e) { return; }
      try {
        if (ty === "point") {
          add(g.getXcoord(n), g.getYcoord(n));
        } else if (ty === "circle") {
          var c = g.getValue("x(" + n + ")"), d = g.getValue("y(" + n + ")");
          var r = g.getValue("Radius(" + n + ")");
          if (isFinite(c) && isFinite(d) && isFinite(r)) { add(c - r, d - r); add(c + r, d + r); }
        } else if (ty === "ellipse") {
          var ec = g.getValue("x(" + n + ")"), ed = g.getValue("y(" + n + ")");
          var a = g.getValue("a(" + n + ")"), bb = g.getValue("b(" + n + ")");
          if (isFinite(ec) && isFinite(ed)) { add(ec, ed); add(ec + (isFinite(a) ? a : 1), ed + (isFinite(bb) ? bb : 1)); }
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

  async function fitView(g, keep, pts) {
    var b = contentBox(g, keep);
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
    var FILL = 0.80;
    for (var i = 0; i < 3; i++) {
      var vp = viewProps(g);
      var s = Math.max(w0 / (vp.width * FILL), h0 / (vp.height * FILL));
      setRect(g, cx, cy, s);
      var vp2 = viewProps(g);
      if (Math.abs(vp2.invXscale - vp2.invYscale) < 1e-12) break;
    }
  }

  // Все ползунки модели: их надо спрятать, они лезут на чертёж.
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
    // HTML-слайдер управляет тем, который анимируется (иначе — первым).
    for (var i = 0; i < all.length; i++) if (all[i].name === m.animate) return all[i];
    return all[0];
  }

  var DIAG = [];
  function pushDiag(d) {
    DIAG.push(d);
    var pre = document.getElementById("diag");
    if (pre) pre.textContent = JSON.stringify(DIAG);
  }

  async function runModel(g, MODEL, sec) {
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
    names.forEach(function (n) {
      if (MAIN.test(n)) keep[n] = 1;
      try { if (g.getObjectType(n) === "text") keep[n] = 1; } catch (e) {}
    });
    // ползунки прячем всегда: их подпись печатается прямо на чертеже
    sliders.forEach(function (s) { keep[s.name] = 0; });
    names.forEach(function (n) {
      if (sliderNames[n]) { try { g.setLabelVisible(n, false); } catch (e) {} }
    });

    names.forEach(function (n) {
      try { g.setVisible(n, !!keep[n]); } catch (e) {}
      try { g.setFixed(n, false); } catch (e) {}
    });

    // Стиль 1 — «имя = значение» с координатами. Нужен стиль 0.
    var labList = MODEL.label || null;
    var lab = {};
    if (labList) labList.forEach(function (n) { lab[n] = 1; });
    names.forEach(function (n) {
      try {
        var isPt = (g.getObjectType(n) === "point");
        g.setLabelStyle(n, 0);
        g.setLabelVisible(n, !!(keep[n] && isPt && (!labList || lab[n])));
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
    await fitView(g, keep, pts);

    // Ползунок GeoGebra лезет на чертёж — прячем, управляем HTML-слайдером.
    if (slider) {
      var slBox = sec.querySelector(".sliderbox");
      var rng = sec.querySelector(".slider");
      var slLab = sec.querySelector(".sliderlabel");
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

    if (MODEL.animate) { try { g.setAnimating(MODEL.animate, true); } catch (e) {} }

    var out = [];
    (MODEL.checks || []).forEach(function (ch, i) {
      var nm = "vk" + i, v = null;
      try { if (g.evalCommand(nm + "=" + ch.expr)) { v = g.getValue(nm); g.evalCommand("Delete(" + nm + ")"); } } catch (e) {}
      out.push({ name: ch.name, value: (typeof v === "number" && isFinite(v)) ? v : null });
    });

    var d = { id: MODEL.id, checks: out, objects: names.length };
    try {
      var vp = viewProps(g);
      var cb = contentBox(g, keep);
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
    pushDiag(d);

    sec.setAttribute("data-ready", "1");
  }

  function mount(sec) {
    if (sec.getAttribute("data-mounted") === "1") return;
    sec.setAttribute("data-mounted", "1");
    var id = sec.getAttribute("data-id");
    var MODEL = (window.__MODELS__ || []).filter(function (m) { return m.id === id; })[0];
    if (!MODEL) return;
    var host = sec.querySelector(".ggb");
    var w = Math.max(340, Math.round(host.clientWidth));
    host.innerHTML = '<div class="ph">чертёж загружается…</div>';

    var params = {
      appName: "geometry", width: w, height: 520, showToolBar: false,
      showAlgebraInput: false, showMenuBar: false, showResetIcon: false,
      showFullscreenButton: false, language: "ru", borderColor: "#ffffff",
      appletOnLoad: function (api) {
        sec._api = api;
        setTimeout(function () {
          try { runModel(api, MODEL, sec); }
          catch (e) { host.innerHTML = '<div class="ph" style="color:#c0392b">не удалось построить: ' + e + '</div>'; }
        }, 100);
      }
    };
    host.innerHTML = "";
    new GGBApplet(params, true).inject("ggb-" + id);
  }

  window.__boardInit = function () {
    var secs = Array.prototype.slice.call(document.querySelectorAll("section.card"));

    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { mount(en.target); io.unobserve(en.target); }
        });
      }, { rootMargin: "800px 0px" });
      secs.forEach(function (s) { io.observe(s); });
    } else {
      secs.forEach(mount);
    }

    secs.forEach(function (sec) {
      sec.addEventListener("click", function (ev) {
        var b = ev.target.closest("button[data-act]");
        if (!b) return;
        var act = b.getAttribute("data-act");
        if (act === "reset") {
          // перестроить только этот блок
          sec.setAttribute("data-mounted", "0");
          sec.setAttribute("data-ready", "0");
          sec._api = null;
          mount(sec);
          return;
        }
        secs.forEach(function (s) {
          if (s !== sec && s._api) { try { s._api.stopAnimation(); } catch (e) {} }
        });
        if (!sec._api) return;
        try {
          if (act === "play") sec._api.startAnimation();
          else sec._api.stopAnimation();
        } catch (e) {}
      });
    });
  };
})();
