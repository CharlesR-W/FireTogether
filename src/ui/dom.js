// Tiny DOM helpers: h() for HTML, s() for SVG. No framework.
const SVG = 'http://www.w3.org/2000/svg';

function build(el, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** h('div', { class: 'x', onclick }, ...children) */
export const h = (tag, attrs, ...kids) => build(document.createElement(tag), attrs, kids);
/** s('circle', { cx, cy, r }, ...children) */
export const s = (tag, attrs, ...kids) => build(document.createElementNS(SVG, tag), attrs, kids);

export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

/** Replace the contents of el with the given children. */
export function fill(el, ...kids) { clear(el); return build(el, null, kids); }

// Line icons on a 24-unit grid, drawn in currentColor (shapes from docs/redesign).
const ICONS = {
  map: 'M3 5L9 3L15 5L21 3V19L15 21L9 19L3 21ZM9 3V19M15 5V21',
  attempts: 'M3 4v5h5M3 9a9 9 0 1 1 .7 8M12 7v5l3 2',
  notebook: 'M12 6Q8 3 2 5V20Q8 18 12 21Q16 18 22 20V5Q16 3 12 6V21',
  help: 'M9 9a3 3 0 1 1 4 2.83Q12 12 12 14M12 17h.01M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0',
  wire: 'M8 17a3 3 0 1 1-6 0a3 3 0 1 1 6 0M22 7a3 3 0 1 1-6 0a3 3 0 1 1 6 0M8 17C15 17 9 7 16 7',
  move: 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
  plus: 'M5 12h14M12 5v14',
  undo: 'M3 4v6h6M3 10c6-8 17-6 17 3q0 6-7 6',
  redo: 'M21 4v6h-6M21 10C15 2 4 4 4 13q0 6 7 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  check: 'M4 12l5 5L20 6',
  cross: 'M6 6l12 12M18 6 6 18',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  back: 'M15 5l-7 7 7 7',
  rules: 'M6 3H20V21H6Q3 21 3 18V6Q3 3 6 3ZM3 18Q3 15 6 15H20M8 8h7',
  hint: 'M9 18h6M10 21h4M9 15C9 13 5.5 12 5.5 8a6.5 6.5 0 0 1 13 0c0 4-3.5 5-3.5 7Z',
  ruler: 'M3 6H21V18H3ZM7 6v6M12 6v4M17 6v6',
  play: 'M6 4L20 12L6 20Z',
  drug: 'M10.5 20.5l-7-7a5 5 0 0 1 7-7l7 7a5 5 0 0 1-7 7ZM7 10l7 7',
  clear: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  parts: 'M4 5h4v4H4ZM4 15h4v4H4ZM12 7h8M12 17h8',
};
/** An inline line icon by name (see ICONS). */
export function icon(name) {
  const svg = s('svg', { class: 'ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const d = ICONS[name] || '';
  svg.append(s('path', name === 'more' ? { d, style: 'stroke-width:4' } : name === 'play' ? { d, style: 'fill:currentColor' } : { d }));
  return svg;
}

/** Short-lived message near the top of the page. */
let toastTimer = null;
export function toast(text, kind = 'warn') {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status' }); document.body.append(el); }
  el.className = `toast ${kind} show`;
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}

/** Point in an SVG element's user space from a pointer event. */
export function svgPoint(svg, ev) {
  const p = svg.createSVGPoint();
  p.x = ev.clientX; p.y = ev.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}

/**
 * While a dialog is open the page behind it is inert (no tabbing or clicks into
 * the game). Returns release(), which lifts that once no other dialog is open
 * and gives focus back to whatever had it before.
 */
export function holdFocus(back) {
  const was = document.activeElement;
  const app = document.getElementById('app');
  if (app) app.inert = true;
  return () => {
    const others = [...document.querySelectorAll('.modal-back')].some((b) => b !== back && b.isConnected);
    if (app && !others) app.inert = false;
    if (was?.isConnected && was !== document.body && typeof was.focus === 'function') was.focus();
  };
}
