export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

export class SafeHtml {
  constructor(value) {
    this.value = String(value);
  }
  toString() {
    return this.value;
  }
}
export const raw = (value) => new SafeHtml(value);

/** Tagged template: interpolations are escaped unless wrapped with raw()/html``. Arrays are joined. */
export function html(strings, ...values) {
  const part = (v) => {
    if (v == null || v === false) return '';
    if (v instanceof SafeHtml) return v.value;
    if (Array.isArray(v)) return v.map(part).join('');
    return escapeHtml(v);
  };
  return new SafeHtml(strings.reduce((out, s, i) => out + s + (i < values.length ? part(values[i]) : ''), ''));
}

export function render(target, content) {
  const node = typeof target === 'string' ? $(target) : target;
  if (!node) return null;
  if (content instanceof Node) node.replaceChildren(content);
  else node.innerHTML = content instanceof SafeHtml ? content.value : escapeHtml(content);
  return node;
}

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'html') node.innerHTML = value instanceof SafeHtml ? value.value : escapeHtml(value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Event delegation: on(root, 'click', '[data-action]', (event, matchedEl) => …) */
export function on(root, type, selector, handler, options) {
  const listener = (event) => {
    const match = event.target instanceof Element ? event.target.closest(selector) : null;
    if (match && root.contains(match)) handler(event, match);
  };
  root.addEventListener(type, listener, options);
  return () => root.removeEventListener(type, listener, options);
}

const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'CODE', 'KBD', 'BR', 'MARK', 'SPAN', 'A']);
const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH']);

/** Whitelist sanitizer for lab.json `html` fields (b/strong/i/em/u/s/code/kbd/br/mark/span + safe <a>). */
export function sanitizeHtml(input) {
  const doc = new DOMParser().parseFromString(`<body>${String(input ?? '')}`, 'text/html');
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE) {
        child.remove();
        continue;
      }
      if (DROP_TAGS.has(child.tagName)) {
        child.remove();
        continue;
      }
      walk(child);
      if (!ALLOWED_TAGS.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
        continue;
      }
      const href = child.tagName === 'A' ? child.getAttribute('href') || '' : '';
      for (const attr of [...child.attributes]) child.removeAttribute(attr.name);
      if (child.tagName === 'A') {
        if (/^(https?:|mailto:)/i.test(href)) {
          child.setAttribute('href', href);
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        }
      }
      if (child.tagName === 'KBD') child.className = 'hl-kbd';
      if (child.tagName === 'CODE') child.className = 'hl-code';
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const uid = (prefix = '') => prefix + Math.random().toString(36).slice(2, 10);
export const param = (name, search = location.search) => new URLSearchParams(search).get(name);
