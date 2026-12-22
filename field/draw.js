// Карандаш поверх доски: рисуешь от руки, при отпускании штрих
// дорисовывается до ровной фигуры (прямая, круг, эллипс, прямоугольник, квадрат).
(function () {
  var world = document.getElementById("world");
  var stage = document.getElementById("stage");
  var btnPen = document.getElementById("btnPen");
  var btnClear = document.getElementById("btnClear");
  var btnSave = document.getElementById("btnSave");
  if (!world || !stage) return;

  var NS = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(NS, "svg");
  svg.setAttribute("id", "drawLayer");
  svg.setAttribute("width", "12000");
  svg.setAttribute("height", "12000");
  svg.setAttribute("viewBox", "-4000 -4000 12000 12000");
  svg.style.position = "absolute";
  svg.style.left = "0";
  svg.style.top = "0";
  svg.style.overflow = "visible";
  svg.style.pointerEvents = "none";
  svg.style.zIndex = "9999";
  world.appendChild(svg);

  var on = false;
  var strokes = [];   // { el, pts }
  var cur = null;
  var COLOR = "#1f6feb";
  var W = 4;          // толщина в мировых пикселях

  function toWorld(cx, cy) {
    var m = new DOMMatrix(getComputedStyle(world).transform || "none");
    var inv = m.inverse();
    var p = new DOMPoint(cx, cy).matrixTransform(inv);
    return { x: p.x, y: p.y };
  }

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function pathFree(pts) {
    if (pts.length < 2) return "";
    var d = "M" + pts[0].x.toFixed(1) + " " + pts[0].y.toFixed(1);
    for (var i = 1; i < pts.length; i++) d += "L" + pts[i].x.toFixed(1) + " " + pts[i].y.toFixed(1);
    return d;
  }

  // --- распознавание фигуры по точкам штриха ---
  function recognize(pts) {
    if (pts.length < 4) return null;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      if (i) len += dist(pts[i], pts[i - 1]);
    }
    var w = x1 - x0, h = y1 - y0, diag = Math.hypot(w, h);
    if (diag < 18) return null;

    var a = pts[0], b = pts[pts.length - 1];
    var gap = dist(a, b);
    var closed = gap < Math.max(40, diag * 0.28) && len > diag * 1.2;

    // средняя точка и разброс
    var mx = 0, my = 0;
    for (i = 0; i < pts.length; i++) { mx += pts[i].x; my += pts[i].y; }
    mx /= pts.length; my /= pts.length;

    // прямая (незамкнутый штрих)
    if (!closed) {
      var dl = dist(a, b);
      if (dl > 18) {
        var nx = -(b.y - a.y) / dl, ny = (b.x - a.x) / dl, maxd = 0;
        for (i = 0; i < pts.length; i++) {
          var dd = Math.abs((pts[i].x - a.x) * nx + (pts[i].y - a.y) * ny);
          if (dd > maxd) maxd = dd;
        }
        if (maxd < Math.max(7, dl * 0.10)) {
          // идёт ли штрих в обратную сторону (сильно загнутый конец) — не важно
          var ang = Math.atan2(b.y - a.y, b.x - a.x);
          var deg = Math.abs(ang * 180 / Math.PI);
          var snap = 7; // градусов
          if (deg < snap || deg > 180 - snap) { // горизонталь
            var yy = (a.y + b.y) / 2;
            return { type: "line", d: "M" + a.x.toFixed(1) + " " + yy.toFixed(1) + "L" + b.x.toFixed(1) + " " + yy.toFixed(1) };
          }
          if (Math.abs(deg - 90) < snap) { // вертикаль
            var xx = (a.x + b.x) / 2;
            return { type: "line", d: "M" + xx.toFixed(1) + " " + a.y.toFixed(1) + "L" + xx.toFixed(1) + " " + b.y.toFixed(1) };
          }
          return { type: "line", d: "M" + a.x.toFixed(1) + " " + a.y.toFixed(1) + "L" + b.x.toFixed(1) + " " + b.y.toFixed(1) };
        }
      }
      return null;
    }

    // замкнутые фигуры
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    var rSum = 0, rList = [];
    for (i = 0; i < pts.length; i++) {
      var r = Math.hypot(pts[i].x - mx, pts[i].y - my);
      rList.push(r); rSum += r;
    }
    var rMean = rSum / rList.length;
    var varSum = 0;
    for (i = 0; i < rList.length; i++) varSum += (rList[i] - rMean) * (rList[i] - rMean);
    var rStd = Math.sqrt(varSum / rList.length);

    // угловая полнота охвата
    var minA = Infinity, maxA = -Infinity, angs = [];
    for (i = 0; i < pts.length; i++) {
      angs.push(Math.atan2(pts[i].y - my, pts[i].x - mx));
    }
    angs.sort(function (p, q) { return p - q; });
    var maxGap = 0;
    for (i = 0; i < angs.length; i++) {
      var next = (i === angs.length - 1) ? angs[0] + Math.PI * 2 : angs[i + 1];
      var g = next - angs[i];
      if (g > maxGap) maxGap = g;
    }
    var cover = Math.PI * 2 - maxGap;

    // прямоугольник / квадрат: точки лежат на границе bbox
    var near = 0, tol = Math.max(6, Math.min(w, h) * 0.13);
    for (i = 0; i < pts.length; i++) {
      var p = pts[i];
      var dEdge = Math.min(Math.abs(p.x - x0), Math.abs(p.x - x1), Math.abs(p.y - y0), Math.abs(p.y - y1));
      if (dEdge < tol) near++;
    }
    if (w > 26 && h > 26 && near / pts.length > 0.86) {
      var sq = Math.abs(w - h) < Math.max(w, h) * 0.14;
      var s = Math.max(w, h);
      var rx0 = x0, ry0 = y0, rx1 = x1, ry1 = y1;
      if (sq) {
        s = (w + h) / 2;
        rx0 = (x0 + x1 - s) / 2; rx1 = rx0 + s;
        ry0 = (y0 + y1 - s) / 2; ry1 = ry0 + s;
      }
      return { type: "rect", d: "M" + rx0.toFixed(1) + " " + ry0.toFixed(1) + "H" + rx1.toFixed(1) + "V" + ry1.toFixed(1) + "H" + rx0.toFixed(1) + "Z" };
    }

    // углы: точки накапливаются у 4 углов bbox (проекции угла), а не размазаны по сторонам
    function angDiff(a1, a2) {
      var d = Math.abs(a1 - a2) % (Math.PI * 2);
      return d > Math.PI ? Math.PI * 2 - d : d;
    }
    var cornerHits = 0;
    for (i = 0; i < pts.length; i++) {
      var pp = pts[i];
      var aCorner = Math.atan2(pp.y - my, pp.x - mx);
      var corners = [Math.atan2(y0 - my, x0 - mx), Math.atan2(y0 - my, x1 - mx),
                     Math.atan2(y1 - my, x1 - mx), Math.atan2(y1 - my, x0 - mx)];
      var hit = false;
      for (var ci = 0; ci < 4; ci++) if (angDiff(aCorner, corners[ci]) < 0.35) hit = true;
      // угловые точки также близки к углу bbox
      if (!hit) {
        var cd = Math.min(Math.hypot(pp.x - x0, pp.y - y0), Math.hypot(pp.x - x1, pp.y - y0),
                          Math.hypot(pp.x - x1, pp.y - y1), Math.hypot(pp.x - x0, pp.y - y1));
        if (cd < Math.max(10, diag * 0.16)) hit = true;
      }
      if (hit) cornerHits++;
    }
    var cornerFrac = cornerHits / pts.length;

    // круг: почти одинаковый радиус, охват почти полный, нет сгустков в углах
    var aspect = w / Math.max(1, h);
    if (rMean > 10 && rStd / rMean < 0.10 && cover > Math.PI * 1.45 && aspect > 0.82 && aspect < 1.22 && cornerFrac < 0.22) {
      var rc = (rMean + (w + h) / 4) / 2;
      return { type: "circle", d: circlePath(mx, my, rc) };
    }

    // эллипс: точки на эллипсе, вписанном в bbox
    var rx = Math.max(1, w / 2), ry = Math.max(1, h / 2), ok = 0;
    for (i = 0; i < pts.length; i++) {
      var u = (pts[i].x - cx) / rx, v = (pts[i].y - cy) / ry;
      var e = u * u + v * v;
      if (e > 0.55 && e < 1.6) ok++;
    }
    if (ok / pts.length > 0.82 && cover > Math.PI * 1.35) {
      var d = "M" + (cx + rx).toFixed(1) + " " + cy.toFixed(1) +
        "A" + rx.toFixed(1) + " " + ry.toFixed(1) + " 0 1 1 " + (cx - rx).toFixed(1) + " " + cy.toFixed(1) +
        "A" + rx.toFixed(1) + " " + ry.toFixed(1) + " 0 1 1 " + (cx + rx).toFixed(1) + " " + cy.toFixed(1) + "Z";
      return { type: "ellipse", d: d };
    }
    return null;
  }

  function circlePath(cx, cy, r) {
    return "M" + (cx + r).toFixed(1) + " " + cy.toFixed(1) +
      "A" + r.toFixed(1) + " " + r.toFixed(1) + " 0 1 1 " + (cx - r).toFixed(1) + " " + cy.toFixed(1) +
      "A" + r.toFixed(1) + " " + r.toFixed(1) + " 0 1 1 " + (cx + r).toFixed(1) + " " + cy.toFixed(1) + "Z";
  }

  function makePath(stroke) {
    var el = document.createElementNS(NS, "path");
    el.setAttribute("fill", "none");
    el.setAttribute("stroke", COLOR);
    el.setAttribute("stroke-width", W);
    el.setAttribute("stroke-linecap", "round");
    el.setAttribute("stroke-linejoin", "round");
    el.setAttribute("d", stroke.d);
    svg.appendChild(el);
    return el;
  }

  function startStroke(ev) {
    var w = toWorld(ev.clientX, ev.clientY);
    cur = { pts: [w], el: document.createElementNS(NS, "path") };
    cur.el.setAttribute("fill", "none");
    cur.el.setAttribute("stroke", COLOR);
    cur.el.setAttribute("stroke-width", W);
    cur.el.setAttribute("stroke-linecap", "round");
    cur.el.setAttribute("stroke-linejoin", "round");
    cur.el.setAttribute("d", pathFree(cur.pts));
    svg.appendChild(cur.el);
    strokes.push(cur);
  }

  function moveStroke(ev) {
    if (!cur) return;
    var w = toWorld(ev.clientX, ev.clientY);
    var last = cur.pts[cur.pts.length - 1];
    if (dist(w, last) < 2.2) return;
    cur.pts.push(w);
    cur.el.setAttribute("d", pathFree(cur.pts));
  }

  function endStroke() {
    if (!cur) return;
    var s = cur; cur = null;
    var fit = null;
    try { fit = recognize(s.pts); } catch (e) {}
    if (fit && fit.d) {
      s.el.setAttribute("d", fit.d);
      s.snapped = fit.type;
    }
  }

  // Перехватываем указатель в фазе capture, чтобы панорама доски не мешала.
  document.addEventListener("pointerdown", function (ev) {
    if (!on) return;
    if (ev.target.closest("button, #hud")) return;
    if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === "mouse") return;
    ev.preventDefault();
    ev.stopPropagation();
    startStroke(ev);
    try { stage.setPointerCapture(ev.pointerId); } catch (e) {}
  }, true);

  document.addEventListener("pointermove", function (ev) {
    if (!on || !cur) return;
    ev.stopPropagation();
    moveStroke(ev);
  }, true);

  function up(ev) {
    if (!on || !cur) return;
    endStroke();
  }
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);

  function setOn(v) {
    on = !!v;
    document.body.classList.toggle("drawing", on);
    if (btnPen) btnPen.classList.toggle("active", on);
  }

  if (btnPen) btnPen.addEventListener("click", function () { setOn(!on); });
  document.addEventListener("keydown", function (ev) {
    if (ev.target.matches("input, textarea")) return;
    if (ev.key === "p" || ev.key === "P" || ev.key === "з" || ev.key === "З") setOn(!on);
    if (ev.key === "Escape") setOn(false);
    if ((ev.key === "z" || ev.key === "Z" || ev.key === "я" || ev.key === "Я") && (ev.ctrlKey || ev.metaKey)) {
      if (strokes.length) {
        var s = strokes.pop();
        if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
        ev.preventDefault();
      }
    }
  });

  if (btnClear) btnClear.addEventListener("click", function () {
    strokes.forEach(function (s) { if (s.el.parentNode) s.el.parentNode.removeChild(s.el); });
    strokes = [];
  });

  if (btnSave) btnSave.addEventListener("click", function () {
    if (!strokes.length) { alert("На доске пока ничего не нарисовано."); return; }
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    strokes.forEach(function (s) {
      s.pts.forEach(function (p) {
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      });
    });
    var pad = 40, sc = 2;
    var w = Math.max(200, Math.ceil((x1 - x0 + pad * 2) * sc)), h = Math.max(200, Math.ceil((y1 - y0 + pad * 2) * sc));
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.scale(sc, sc);
    g.translate(-x0 + pad, -y0 + pad);
    g.strokeStyle = COLOR; g.lineWidth = W; g.lineCap = "round"; g.lineJoin = "round";
    strokes.forEach(function (s) {
      g.stroke(new Path2D(s.el.getAttribute("d")));
    });
    c.toBlob(function (blob) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "drawing.png";
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
  });
})();
