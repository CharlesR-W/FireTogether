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
