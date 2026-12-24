// Corner shapes follow the system, as in MidSky's other windows.
if (!/Mac/.test(navigator.platform))
  document.documentElement.classList.add("win");
if (navigator.platform.startsWith("Win"))
  document.documentElement.classList.add("windows");
// The full-screen window can be a fraction of a DIP wider than the monitor.
// Position its marks from the native pixel offset when supplied.
function overlayPoint({ x, y }, pixel) {
  if (pixel)
    return { x: pixel.x / devicePixelRatio, y: pixel.y / devicePixelRatio };
  return { x: (x * innerWidth) / 1000, y: (y * innerHeight) / 1000 };
}
const place = (el, left, top, width, height) =>
  Object.assign(el.style, {
    left: left + "px",
    top: top + "px",
    width: width + "px",
    height: height + "px",
  });
function add(action) {
  const el = document.createElement("div");
  el.className = "mark " + action;
  document.body.append(el);
  return el;
}
// A box stands a little outside its target, but never off the screen.
function drawBox(el, x, y, w, h, pad = 10) {
  const edge = 4;
  const left = Math.max(edge, x - pad);
  const top = Math.max(edge, y - pad);
  const right = Math.min(innerWidth - edge, x + w + pad);
  const bottom = Math.min(innerHeight - edge, y + h + pad);
  place(el, left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}
function drawLine(el, x, y, w, h) {
  place(el, x, y, w, h);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.innerHTML = '<line x2="100%" y2="100%"/>';
  el.append(svg);
}
// MidSky's own pointer, the peak of its logo. The tip is the exact place. It
// glides there from where it last was, and dips as it presses.
let peak, cursorCard;
function clearCursorCard() {
  if (cursorCard) {
    cursorCard.remove();
    cursorCard = null;
    sky.send("overlay:hover", false);
  }
}
function renderCursorState(s, pixel) {
  if (s.state === "off") {
    clearCursorCard();
    if (peak) {
      peak.remove();
      peak = null;
    }
    return;
  }
  const hasPos = Number.isFinite(s.x) && Number.isFinite(s.y);
  const pos = hasPos
    ? overlayPoint(s, pixel)
    : { x: innerWidth / 2, y: innerHeight / 2 };
  movePointer(
    { x: s.x ?? 500, y: s.y ?? 500, slow: s.slow },
    hasPos ? pixel : null,
  );
  if (peak) {
    for (const cls of ["listening", "hover", "dragging", "loading", "ai"]) {
      peak.classList.toggle(
        cls,
        s.state === cls || (cls === "ai" && s.ai === true),
      );
    }
  }
  if (s.target) showTargetIndicator(s.target, pixel);
  const opts = Array.isArray(s.options) ? s.options : [];
  if (!s.text && !opts.length) {
    clearCursorCard();
    return;
  }
  if (!cursorCard?.isConnected) {
    cursorCard = document.createElement("div");
    cursorCard.className = "cursor-card";
    cursorCard.addEventListener("mouseenter", () =>
      sky.send("overlay:hover", true),
    );
    cursorCard.addEventListener("mouseleave", () =>
      sky.send("overlay:hover", false),
    );
    document.body.append(cursorCard);
  }
  cursorCard.replaceChildren();
  if (s.text) {
    const q = document.createElement("div");
    q.className = "cursor-q";
    q.textContent = s.text;
    cursorCard.append(q);
  }
  if (opts.length) {
    const list = document.createElement("div");
    list.className = "cursor-opts";
    opts.forEach((opt, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cursor-opt";
      const label = typeof opt === "string" ? opt : opt.label || String(opt);
      btn.textContent = `${i + 1}. ${label}`;
      btn.onclick = () => {
        clearCursorCard();
        sky.send("overlay:choose", opt);
      };
      list.append(btn);
    });
    cursorCard.append(list);
  }
  const cardX = Math.min(innerWidth - 272, Math.max(8, pos.x + 18));
  const cardY = Math.min(innerHeight - 160, Math.max(8, pos.y + 18));
  cursorCard.style.transform = `translate(${cardX}px, ${cardY}px)`;
}
function showTargetIndicator(target, pixel) {
  const el = add("target-indicator");
  const { x, y } = overlayPoint(target, pixel);
  const w = ((target.w || 36) * innerWidth) / 1000;
  const h = ((target.h || 36) * innerHeight) / 1000;
  drawBox(el, x - w / 2, y - h / 2, w, h, 4);
}

function movePointer(step, pixel) {
  const { x, y } = overlayPoint(step, pixel);
  const at = `translate(${x}px, ${y}px)`;
  if (!peak?.isConnected) {
    peak = document.createElement("div");
    peak.innerHTML =
      '<svg viewBox="0 0 28 28"><path d="M3.2 2.6 L21.4 13.4 C22.3 13.9 22.1 15.3 21.0 15.6 L13.8 17.3 L10.6 24.0 C10.1 25.0 8.7 24.8 8.4 23.7 L2.4 3.8 C2.1 2.9 2.6 2.2 3.2 2.6 Z"/></svg><span class="pointer-badge" aria-hidden="true"></span>';
    peak.className = "pointer";
    document.body.append(peak);
    // The first time, it comes up from a little below.
    peak.style.transform = at + " translate(24px, 36px)";
    void peak.offsetWidth;
  }
  const stateClasses = ["pointer"];
  if (step.slow) stateClasses.push("slow");
  if (
    step.state &&
    ["hover", "dragging", "loading", "listening", "ai"].includes(step.state)
  ) {
    stateClasses.push(step.state);
  }
  peak.className = stateClasses.join(" ");
  peak.style.transform = at;
}
function tapPointer() {
  if (!peak) return;
  peak.classList.remove("tap");
  void peak.offsetWidth;
  peak.classList.add("tap");
  const ripple = document.createElement("span");
  ripple.className = "pointer-ripple";
  peak.append(ripple);
  ripple.addEventListener("animationend", () => ripple.remove(), {
    once: true,
  });
}
sky.on("clear", () => {
  clearCursorCard();
  document.body.replaceChildren();
});
sky.on("mark", (s, pixel) => {
  if (s.action === "cursor:state") return renderCursorState(s, pixel);
  if (s.action === "target") return showTargetIndicator(s, pixel);
  if (s.action === "pointer") return movePointer(s, pixel);
  if (s.action === "tap") return tapPointer();
  if (s.action === "numbers") {
    document.body.replaceChildren();
    for (const [i, { x, y }] of s.points.entries()) {
      const badge = add("number");
      badge.style.left = x + "px";
      badge.style.top = y + "px";
      badge.textContent = String(i + 1);
    }
    return;
  }
  const el = add(s.action);
  const { x, y } = overlayPoint(s, pixel);
  if (s.action === "label") {
    place(el, x, y, 0, 0);
    return placeLabel(el, s, x, y);
  }
  const w = ((s.w || 0) * innerWidth) / 1000;
  const h = ((s.h || 0) * innerHeight) / 1000;
  if (s.action === "translate") {
    place(el, x, y, w, h);
    el.textContent = s.text || "";
    return;
  }
  if (s.action === "line") drawLine(el, x, y, w, h);
  else if (s.action === "ring" || s.action === "error")
    drawBox(el, x, y, w, h, 9);
  else drawBox(el, x, y, w, h);
  if (s.text) placeCaption(el, s.text);
});
