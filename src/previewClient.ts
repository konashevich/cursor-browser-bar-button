/**
 * Runs inside the HTML panel. Link hand-off stays as it is when element
 * picking is off. The editor toolbar turns picking on and off. This script
 * only highlights and copies. The HTML file does not include a select button.
 */
export const PREVIEW_CLIENT_SCRIPT = `(function () {
  var api = acquireVsCodeApi();
  var picking = false;
  var pickEpoch = 0;
  var lastEl = null;
  var highlight = null;
  var highlightLabel = null;
  var pickerStyle = null;

  function paint(el, css) {
    var bits = css.split(';');
    for (var i = 0; i < bits.length; i++) {
      var part = bits[i].replace(/^\\s+|\\s+$/g, '');
      if (!part) continue;
      var cut = part.indexOf(':');
      if (cut < 0) continue;
      el.style.setProperty(part.slice(0, cut).replace(/^\\s+|\\s+$/g, ''), part.slice(cut + 1).replace(/^\\s+|\\s+$/g, ''), 'important');
    }
  }

  function eventElement(event) {
    var path = event.composedPath ? event.composedPath() : null;
    var node = path && path.length ? path[0] : event.target;
    if (!node) return null;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || node.nodeType !== 1) return null;
    return node;
  }

  function isChrome(node) {
    var current = node;
    while (current && current.nodeType === 1) {
      if (
        current.id === 'bbb-picker-root' ||
        current.id === 'bbb-picker-highlight' ||
        current.id === 'bbb-picker-style' ||
        (current.getAttribute && current.getAttribute('data-bbb-chrome') === '1')
      ) return true;
      var next = current.parentElement;
      if (!next && current.getRootNode) {
        var rootNode = current.getRootNode();
        next = rootNode && rootNode.host ? rootNode.host : null;
      }
      current = next;
    }
    return false;
  }

  function hideHighlight() {
    lastEl = null;
    if (!highlight) return;
    highlight.style.setProperty('display', 'none', 'important');
  }

  function placeHighlight(el) {
    if (!highlight || !highlightLabel) return;
    var rect = el.getBoundingClientRect();
    highlight.style.setProperty('display', 'block', 'important');
    highlight.style.setProperty('left', rect.left + 'px', 'important');
    highlight.style.setProperty('top', rect.top + 'px', 'important');
    highlight.style.setProperty('width', Math.max(rect.width, 0) + 'px', 'important');
    highlight.style.setProperty('height', Math.max(rect.height, 0) + 'px', 'important');
    var name = el.tagName ? String(el.tagName).toLowerCase() : 'element';
    if (el.id) name += '#' + String(el.id);
    if (name.length > 80) name = name.slice(0, 80);
    highlightLabel.textContent = name;
    highlightLabel.style.setProperty('transform', rect.top < 22 ? 'none' : 'translateY(-100%)', 'important');
  }

  function setPicking(on, epoch) {
    if (typeof epoch === 'number') {
      if (epoch < pickEpoch) return;
      pickEpoch = epoch;
    }
    picking = !!on;
    if (!picking) hideHighlight();
    if (document.documentElement) {
      if (picking) document.documentElement.setAttribute('data-bbb-picking', '1');
      else document.documentElement.removeAttribute('data-bbb-picking');
    }
    api.postMessage({ type: 'picking', on: picking, epoch: pickEpoch });
  }

  function classText(el) {
    if (!el.classList || !el.classList.length) return '';
    var names = [];
    for (var i = 0; i < el.classList.length; i++) names.push(el.classList[i]);
    return names.join(' ');
  }

  function cssIdent(value) {
    var text = String(value);
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(text);
    return text.replace(/[^a-zA-Z0-9_-]/g, '\\\\$&');
  }

  function nthOfType(el) {
    var tag = el.tagName;
    var index = 1;
    var sib = el;
    while ((sib = sib.previousElementSibling)) {
      if (sib.tagName === tag) index++;
    }
    var more = false;
    sib = el;
    while ((sib = sib.nextElementSibling)) {
      if (sib.tagName === tag) { more = true; break; }
    }
    if (index === 1 && !more) return '';
    return ':nth-of-type(' + index + ')';
  }

  function parentEl(node) {
    if (!node || node.nodeType !== 1) return null;
    if (node.parentElement) return node.parentElement;
    if (node.getRootNode) {
      var rootNode = node.getRootNode();
      if (rootNode && rootNode.host && rootNode.host.nodeType === 1) return rootNode.host;
    }
    return null;
  }

  function segment(el) {
    var part = el.tagName ? String(el.tagName).toLowerCase() : 'element';
    if (el.id) part += '#' + cssIdent(el.id);
    var classes = classText(el).split(/\\s+/);
    var added = 0;
    for (var i = 0; i < classes.length && added < 3; i++) {
      if (!classes[i]) continue;
      part += '.' + cssIdent(classes[i]);
      added++;
    }
    if (!el.id) part += nthOfType(el);
    return part;
  }

  function cssPath(el) {
    var parts = [];
    var node = el;
    var guard = 0;
    while (node && node.nodeType === 1 && guard < 32) {
      guard++;
      parts.unshift(segment(node));
      if (node === document.documentElement) break;
      node = parentEl(node);
    }
    return parts.join(' > ');
  }

  function detach(node) {
    if (!node || !node.parentNode) return null;
    var place = { parent: node.parentNode, next: node.nextSibling, node: node };
    node.parentNode.removeChild(node);
    return place;
  }

  function restore(place) {
    if (!place || !place.node || !place.parent) return;
    place.parent.insertBefore(place.node, place.next);
  }

  function cap(value, max) {
    var text = value == null ? '' : String(value);
    return text.length > max ? text.slice(0, max) : text;
  }

  function referenceOf(el) {
    var hadPicking = document.documentElement && document.documentElement.hasAttribute('data-bbb-picking');
    if (hadPicking) document.documentElement.removeAttribute('data-bbb-picking');
    var stylePlace = detach(pickerStyle);
    var highlightPlace = detach(highlight);
    var info;
    try {
      var html = '';
      try { html = el.outerHTML ? String(el.outerHTML) : ''; } catch (err) { html = ''; }
      info = {
        tag: el.tagName ? String(el.tagName).toLowerCase() : '',
        id: el.id ? String(el.id) : '',
        classes: classText(el),
        path: cssPath(el),
        outerHTML: html
      };
    } finally {
      restore(highlightPlace);
      restore(stylePlace);
      if (hadPicking && document.documentElement) {
        document.documentElement.setAttribute('data-bbb-picking', '1');
      }
    }
    return info;
  }

  function copyElement(el) {
    var info = referenceOf(el);
    api.postMessage({
      type: 'copy-element',
      title: cap(document.title || '', 500),
      tag: cap(info.tag, 80),
      id: cap(info.id, 300),
      classes: cap(info.classes, 800),
      path: cap(info.path, 2000),
      outerHTML: cap(info.outerHTML, 4096)
    });
  }

  function onPickClick(event) {
    if (!picking) return;
    var el = eventElement(event);
    if (!el || isChrome(el)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (event.type !== 'click') return;
    if (event.button && event.button !== 0) return;
    try { copyElement(el); } finally { setPicking(false); }
  }

  function onHover(event) {
    if (!picking || !highlight) return;
    var el = eventElement(event);
    if (!el || isChrome(el)) {
      hideHighlight();
      return;
    }
    lastEl = el;
    placeHighlight(el);
  }

  function onPickKey(event) {
    if (!picking) return;
    var el = eventElement(event);
    if (el && isChrome(el) && event.key !== 'Escape') return;
    if (event.key !== 'Escape' && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (event.key === 'Escape') setPicking(false);
  }

  function reposition() {
    if (!picking || !lastEl || !highlight) return;
    if (!lastEl.isConnected) {
      hideHighlight();
      return;
    }
    placeHighlight(lastEl);
  }

  function hasVisibleBackground(style) {
    if (!style) return false;
    if (style.backgroundImage && style.backgroundImage !== 'none') return true;
    var bg = style.backgroundColor || '';
    var match = bg.match(/rgba?\\([^)]*\\)/);
    if (!match) return false;
    if (bg.indexOf('rgba') !== 0) return true;
    var parts = bg.slice(5, -1).split(',');
    var alpha = parts.length >= 4 ? parseFloat(parts[3]) : 1;
    return !(isNaN(alpha) || alpha <= 0);
  }

  function luminanceOf(color) {
    var match = (color || '').match(/rgba?\\(([^)]*)\\)/);
    if (!match) return 0;
    var parts = match[1].split(',');
    var ch = function (i) {
      var v = Math.max(0, Math.min(1, (parseFloat(parts[i]) || 0) / 255));
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(0) + 0.7152 * ch(1) + 0.0722 * ch(2);
  }

  // A page without a background of its own (plain invoices, print sheets)
  // is drawn on the webview's dark canvas, so dark text becomes unreadable.
  // Like a browser, give it the default white canvas instead, and switch
  // light text left over from the editor theme to a dark one. A page that
  // sets its own background (dark reports, coloured styles) stays untouched.
  function ensureCanvas() {
    var html = document.documentElement;
    var body = document.body;
    if (!html || !body || !window.getComputedStyle) return;
    var htmlStyle = window.getComputedStyle(html);
    var bodyStyle = window.getComputedStyle(body);
    if (hasVisibleBackground(htmlStyle) || hasVisibleBackground(bodyStyle)) return;
    html.style.setProperty('background', '#ffffff', '');
    if (bodyStyle && luminanceOf(bodyStyle.color) > 0.5) {
      body.style.setProperty('color', '#1a1a1a', '');
    }
  }

  function mount() {
    ensureCanvas();
    if (document.getElementById('bbb-picker-highlight')) return;
    var parent = document.body || document.documentElement;
    if (!parent) return;

    pickerStyle = document.createElement('style');
    pickerStyle.id = 'bbb-picker-style';
    pickerStyle.setAttribute('data-bbb-chrome', '1');
    pickerStyle.textContent = 'html[data-bbb-picking="1"], html[data-bbb-picking="1"] *{cursor:crosshair !important;}';
    (document.head || parent).appendChild(pickerStyle);

    highlight = document.createElement('div');
    highlight.id = 'bbb-picker-highlight';
    highlight.setAttribute('data-bbb-chrome', '1');
    paint(highlight, 'position:fixed;display:none;left:0;top:0;width:0;height:0;z-index:2147483646;margin:0;padding:0;border:2px solid #3794ff;background:rgba(55,148,255,0.2);box-sizing:border-box;pointer-events:none');
    highlightLabel = document.createElement('div');
    highlightLabel.setAttribute('data-bbb-chrome', '1');
    paint(highlightLabel, 'position:absolute;left:0;top:0;max-width:240px;overflow:hidden;padding:1px 6px;font:12px/1.3 system-ui,Segoe UI,sans-serif;color:#fff;background:#3794ff;white-space:nowrap;pointer-events:none');
    highlight.appendChild(highlightLabel);

    parent.appendChild(highlight);
  }

  // Window capture runs before any document or page listener, so a pick click
  // never reaches the page's own handlers or the link hand-off below.
  window.addEventListener('click', onPickClick, true);
  window.addEventListener('auxclick', onPickClick, true);
  window.addEventListener('mouseover', onHover, true);
  window.addEventListener('keydown', onPickKey, true);
  window.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  function rawHref(anchor) {
    var raw = anchor.getAttribute('href');
    return raw == null ? '' : String(raw).trim();
  }
  function isWorkspacePdf(href) {
    var lower = href.toLowerCase();
    if (lower.indexOf('http:') === 0 || lower.indexOf('https:') === 0) return false;
    if (href.indexOf('//') === 0) return false;
    var bare = lower.split('#')[0].split('?')[0];
    return bare.endsWith('.pdf');
  }
  function leaveToWebview(href) {
    if (!href || href.charAt(0) === '#') return true;
    var lower = href.toLowerCase();
    if (lower.indexOf('http:') === 0 || lower.indexOf('https:') === 0) return true;
    if (lower.indexOf('mailto:') === 0 || lower.indexOf('tel:') === 0) return true;
    if (lower.indexOf('data:') === 0 || lower.indexOf('javascript:') === 0) return true;
    if (href.indexOf('//') === 0) return true;
    return false;
  }
  function scrollToId(id) {
    var el = document.getElementById(id) || document.getElementsByName(id)[0];
    if (el && el.scrollIntoView) el.scrollIntoView();
  }
  function onActivate(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var anchor = target.closest('a, area');
    if (!anchor) return;
    var href = rawHref(anchor);
    if (href.charAt(0) === '#') {
      event.preventDefault();
      event.stopPropagation();
      var id = href.slice(1);
      try { id = decodeURIComponent(id); } catch (e) {}
      scrollToId(id);
      return;
    }
    if (isWorkspacePdf(href)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      api.postMessage({ type: 'open-link', href: href });
      return;
    }
    if (leaveToWebview(href)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    api.postMessage({ type: 'open-link', href: href });
  }
  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'scroll' && typeof msg.id === 'string') {
      scrollToId(msg.id);
      return;
    }
    if (msg.type === 'set-picking') setPicking(!!msg.on, msg.epoch);
  });
  document.addEventListener('click', onActivate, true);
  document.addEventListener('auxclick', onActivate, true);
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter') return;
    onActivate(event);
  }, true);
  // Tell the extension this script is listening. It answers with the current pick state.
  api.postMessage({ type: 'ready' });
})();`;
