/**
 * The page-side runtime for Worky's browser tools. It's injected into the agent browser on
 * demand (idempotently) and gives tools a stable, semantic view of any page:
 *  - stable element ids that survive re-snapshots while the page is open
 *  - real accessible labels (aria, <label for>, wrapping labels, placeholders)
 *  - values and states (checked, disabled, required, expanded, selected option)
 *  - React-style "clickable divs" detected by cursor:pointer
 *  - occlusion checks before clicking, readable Markdown extraction, find-in-page,
 *    form filling helpers, waits, annotated screenshots and search-result parsing.
 *
 * Written as plain ES2019 in a raw string (no backticks or template placeholders) so it runs
 * unchanged in any page, independent of how the main process is bundled.
 */
export const PAGE_RUNTIME = String.raw`function () {
  if (window.__worky && window.__worky.v === 3) return true;
  var W = { v: 3, seq: (window.__worky && window.__worky.seq) || 0 };
  var INTERACTIVE = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=checkbox],[role=radio],[role=switch],[role=option],[role=combobox],[role=textbox],[role=searchbox],[role=slider],[role=spinbutton],[contenteditable=""],[contenteditable=true],[onclick]';
  var FIELDS = 'input:not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable=true],[role=textbox],[role=combobox],[role=searchbox]';
  var LINKISH = 'a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[role=option]';

  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    var s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  }
  function inView(el) { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; }
  function labelOf(el) {
    var a = el.getAttribute('aria-label');
    if (a && clean(a)) return clean(a);
    var lb = el.getAttribute('aria-labelledby');
    if (lb) {
      var t = lb.split(/\s+/).map(function (id) { var n = document.getElementById(id); return n ? n.innerText : ''; }).join(' ');
      if (clean(t)) return clean(t);
    }
    var tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (el.labels && el.labels.length) {
        var l = clean(Array.prototype.map.call(el.labels, function (x) { return x.innerText; }).join(' '));
        if (l) return l;
      }
      if (tag === 'INPUT' && /^(submit|button|reset)$/i.test(el.type)) return clean(el.value);
      return clean(el.placeholder || el.getAttribute('title') || el.name || el.id);
    }
    if (tag === 'IMG') return clean(el.alt);
    var txt = clean(el.innerText || el.textContent);
    if (txt) return txt.slice(0, 100);
    var img = el.querySelector('img[alt]');
    return clean(el.getAttribute('title') || (img && img.alt) || '');
  }
  function idOf(el) {
    var id = el.getAttribute('data-worky-id');
    if (!id) { id = String(++W.seq); el.setAttribute('data-worky-id', id); }
    return id;
  }
  function byId(id) { return document.querySelector('[data-worky-id="' + id + '"]'); }
  function roleOf(el) {
    var r = el.getAttribute('role');
    if (r) return r;
    var t = el.tagName.toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'button' || t === 'summary') return 'button';
    if (t === 'input') {
      var ty = (el.type || 'text').toLowerCase();
      if (/^(submit|button|reset|image)$/.test(ty)) return 'button';
      if (ty === 'checkbox' || ty === 'radio') return ty;
      return 'input:' + ty;
    }
    if (t === 'select' || t === 'textarea') return t;
    if (el.isContentEditable) return 'editable';
    return el.hasAttribute('data-worky-clickable') || el.hasAttribute('onclick') ? 'clickable' : t;
  }
  function describe(el) {
    var s = '[' + idOf(el) + '] ' + roleOf(el);
    var label = labelOf(el);
    if (label) s += ' "' + label.slice(0, 90) + '"';
    if (el.tagName === 'A') {
      var h = el.getAttribute('href') || '';
      if (h && !/^(javascript:|#$)/i.test(h)) s += ' -> ' + h.slice(0, 100);
    }
    var isField = /^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(submit|button|reset|image|checkbox|radio)$/i.test(el.type || '');
    if (isField) {
      var v = el.type === 'password' ? (el.value ? '****' : '') : String(el.value || '');
      s += v ? ' value="' + clean(v).slice(0, 60) + '"' : ' (empty)';
    }
    if (el.tagName === 'SELECT') {
      var o = el.options[el.selectedIndex];
      s += ' selected="' + (o ? clean(o.text).slice(0, 40) : '') + '" (' + el.options.length + ' options)';
    }
    if (el.checked || el.getAttribute('aria-checked') === 'true') s += ' [checked]';
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') s += ' [disabled]';
    if (el.required) s += ' [required]';
    var ex = el.getAttribute('aria-expanded');
    if (ex) s += ex === 'true' ? ' [expanded]' : ' [collapsed]';
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current')) s += ' [current]';
    if (!inView(el)) s += ' (offscreen)';
    return s;
  }
  function candidates() {
    var all = Array.prototype.filter.call(document.querySelectorAll(INTERACTIVE), visible);
    var set = new Set(all);
    // Framework apps often use clickable <div>s: detect them by cursor:pointer (capped for speed).
    var extra = Array.prototype.slice.call(document.querySelectorAll('div,span,li,img,label,p,h3,h4'), 0, 3000);
    extra.forEach(function (el) {
      if (set.has(el) || el.closest(INTERACTIVE)) return;
      var st = getComputedStyle(el);
      if (st.cursor !== 'pointer') return;
      var p = el.parentElement;
      if (p && getComputedStyle(p).cursor === 'pointer') return;
      if (!visible(el) || !(labelOf(el) || el.tagName === 'IMG')) return;
      el.setAttribute('data-worky-clickable', '');
      all.push(el);
      set.add(el);
    });
    // Drop elements nested inside a button/link (the outer one is what you click), keep form fields.
    return all.filter(function (el) {
      var p = el.parentElement && el.parentElement.closest(LINKISH);
      return !(p && set.has(p)) || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
    });
  }
  function get(q) {
    q = q || {};
    if (q.id != null) { var e = byId(q.id); if (e) return e; }
    if (q.selector) { try { var s = document.querySelector(q.selector); if (s) return s; } catch (err) {} }
    var want = clean(q.label || q.text).toLowerCase();
    if (!want) return null;
    var pools = q.label ? [FIELDS] : [INTERACTIVE, 'label,h1,h2,h3,h4,li,td,th,p,span,div'];
    for (var i = 0; i < pools.length; i++) {
      var list = Array.prototype.filter.call(document.querySelectorAll(pools[i]), visible);
      var exact = list.find(function (e) { return labelOf(e).toLowerCase() === want; });
      if (exact) return exact;
      var part = list.find(function (e) { return labelOf(e).toLowerCase().indexOf(want) >= 0 && (i === 0 || e.children.length < 6); });
      if (part) return part;
    }
    if (q.label) {
      var lab = Array.prototype.find.call(document.querySelectorAll('label'), function (l) { return clean(l.innerText).toLowerCase().indexOf(want) >= 0; });
      if (lab) return lab.control || lab.querySelector(FIELDS);
    }
    return null;
  }

  W.snapshot = function (max) {
    var list = candidates();
    var view = list.filter(inView), rest = list.filter(function (e) { return !inView(e); });
    var picked = view.concat(rest).slice(0, max);
    var headings = Array.prototype.filter.call(document.querySelectorAll('h1,h2,h3'), visible).slice(0, 18).map(function (h) { return h.tagName.toLowerCase() + ' ' + clean(h.innerText).slice(0, 90); });
    var dialog = Array.prototype.find.call(document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]'), visible);
    var consent = picked.find(function (el) {
      return /^(accept|accept all|accept cookies|accept all cookies|agree|i agree|allow all|allow cookies|got it|ok)$/i.test(labelOf(el)) &&
        el.closest('[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[aria-label*=cookie i],[aria-label*=consent i],[id*=gdpr i]');
    });
    var h = document.documentElement;
    return {
      url: location.href, title: document.title,
      scroll: Math.round(scrollY) + '/' + Math.max(0, h.scrollHeight - innerHeight),
      total: list.length, shown: picked.length, lines: picked.map(describe), headings: headings,
      dialog: dialog ? clean(dialog.getAttribute('aria-label') || (dialog.querySelector('h1,h2,h3') || {}).innerText || 'dialog').slice(0, 80) : null,
      consent: consent ? idOf(consent) : null
    };
  };

  W.text = function (limit) {
    var t = (document.body ? document.body.innerText : '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return t.length > limit ? t.slice(0, limit) + '\n... (truncated, use browser_read for the full content)' : t;
  };

  W.point = function (q) {
    var el = get(q);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    var r = el.getBoundingClientRect();
    var x = Math.round(r.left + r.width / 2), y = Math.round(r.top + Math.min(r.height / 2, 18));
    x = Math.max(1, Math.min(innerWidth - 2, x)); y = Math.max(1, Math.min(innerHeight - 2, y));
    var top = document.elementFromPoint(x, y), occ = null;
    if (top && top !== el && !el.contains(top) && !top.contains(el) && !(top.tagName === 'LABEL' && top.control === el)) {
      var lt = labelOf(top);
      occ = top.tagName.toLowerCase() + (lt ? ' "' + lt.slice(0, 40) + '"' : '');
    }
    return { x: x, y: y, occluded: occ, label: labelOf(el).slice(0, 60), tag: el.tagName.toLowerCase(), id: idOf(el) };
  };

  W.focus = function (id, clear) {
    var el = byId(id);
    if (!el) return false;
    el.focus();
    if (clear) {
      if ('value' in el && typeof el.select === 'function') el.select();
      else if (el.isContentEditable) {
        var range = document.createRange(); range.selectNodeContents(el);
        var sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      }
    }
    return true;
  };

  W.jsClick = function (id) { var el = byId(id); if (el) { if (el.focus) el.focus(); el.click(); } return !!el; };

  W.kind = function (q) {
    var el = get(q);
    if (!el) return null;
    idOf(el);
    if (el.tagName === 'SELECT') return 'select';
    if (el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type)) return el.type.toLowerCase();
    var r = el.getAttribute('role');
    if (r === 'checkbox' || r === 'switch' || r === 'radio') return 'checkbox';
    return 'text';
  };

  W.setValue = function (id, value) {
    var el = byId(id);
    if (!el) return 'element not found';
    function fire() { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    if (el.tagName === 'SELECT') {
      var want = clean(value).toLowerCase();
      var opts = Array.prototype.slice.call(el.options);
      var opt = opts.find(function (o) { return clean(o.text).toLowerCase() === want || String(o.value).toLowerCase() === want; }) ||
        opts.find(function (o) { return clean(o.text).toLowerCase().indexOf(want) >= 0; });
      if (!opt) return 'no option matches "' + value + '". Options: ' + opts.slice(0, 20).map(function (o) { return clean(o.text); }).join(', ');
      var setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(el, opt.value);
      fire();
      return 'selected "' + clean(opt.text) + '"';
    }
    var on = value === true || /^(true|yes|on|1|checked)$/i.test(String(value));
    if (el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type)) { if (el.checked !== on) el.click(); return on ? 'checked' : 'unchecked'; }
    var ac = el.getAttribute('aria-checked');
    if (ac != null) { if ((ac === 'true') !== on) el.click(); return on ? 'checked' : 'unchecked'; }
    return 'not a checkbox or select';
  };

  W.markdown = function (selector, max) {
    var root = selector ? document.querySelector(selector) : (document.querySelector('main,article,[role=main]') || document.body);
    if (!root) return null;
    var auto = !selector && root === document.body;
    var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, SVG: 1, IFRAME: 1, TEMPLATE: 1, CANVAS: 1, VIDEO: 1, AUDIO: 1, BUTTON: 1, SELECT: 1, INPUT: 1 };
    var CHROME = { NAV: 1, FOOTER: 1, ASIDE: 1, HEADER: 1 };
    var out = [], count = 0, tick = '\x60';
    function inline(node) {
      var s = '';
      node.childNodes.forEach(function (c) {
        if (c.nodeType === 3) { s += c.textContent.replace(/\s+/g, ' '); return; }
        if (c.nodeType !== 1 || SKIP[c.tagName]) return;
        var t = c.tagName;
        if (t === 'BR') { s += '\n'; return; }
        if (!visible(c)) return;
        if (t === 'A') { var tx = clean(inline(c)); var h = c.href; s += tx ? (h && !/^javascript:/i.test(h) ? '[' + tx + '](' + h + ')' : tx) : ''; }
        else if (t === 'STRONG' || t === 'B') { var b = clean(inline(c)); s += b ? '**' + b + '**' : ''; }
        else if (t === 'EM' || t === 'I') { var e = clean(inline(c)); s += e ? '_' + e + '_' : ''; }
        else if (t === 'CODE') { s += tick + c.textContent + tick; }
        else if (t === 'IMG') { if (c.alt) s += '![' + clean(c.alt) + ']'; }
        else s += inline(c);
      });
      return s;
    }
    function block(node, depth) {
      if (count++ > 8000) return;
      node.childNodes.forEach(function (c) {
        if (c.nodeType === 3) { var tx = c.textContent.replace(/\s+/g, ' '); if (tx.trim()) out.push(tx); return; }
        if (c.nodeType !== 1 || SKIP[c.tagName]) return;
        if (auto && CHROME[c.tagName]) return;
        if (!visible(c)) return;
        var t = c.tagName;
        if (/^H[1-6]$/.test(t)) { var hd = clean(inline(c)); if (hd) out.push('\n\n' + '######'.slice(0, +t[1]) + ' ' + hd + '\n\n'); }
        else if (t === 'P' || t === 'BLOCKQUOTE' || t === 'FIGCAPTION' || t === 'DT' || t === 'DD') { var p = clean(inline(c)); if (p) out.push('\n\n' + (t === 'BLOCKQUOTE' ? '> ' : '') + p + '\n\n'); }
        else if (t === 'UL' || t === 'OL') {
          var i = 0;
          Array.prototype.forEach.call(c.children, function (li) {
            if (li.tagName !== 'LI' || !visible(li)) return;
            i++;
            var txt = clean(inline(li));
            if (txt) out.push('\n' + '  '.repeat(depth) + (t === 'OL' ? i + '. ' : '- ') + txt);
          });
          out.push('\n');
        }
        else if (t === 'PRE') { out.push('\n\n' + tick + tick + tick + '\n' + c.innerText.replace(/\n+$/, '') + '\n' + tick + tick + tick + '\n\n'); }
        else if (t === 'TABLE') {
          var rows = Array.prototype.slice.call(c.rows, 0, 80).map(function (r) {
            return '| ' + Array.prototype.map.call(r.cells, function (cell) { return clean(cell.innerText).replace(/\|/g, '/'); }).join(' | ') + ' |';
          });
          if (rows.length) {
            var n = (c.rows[0] && c.rows[0].cells.length) || 1;
            rows.splice(1, 0, '|' + ' --- |'.repeat(n));
            out.push('\n\n' + rows.join('\n') + '\n\n');
          }
        }
        else if (t === 'IMG') { if (c.alt) out.push(' ![' + clean(c.alt) + '] '); }
        else if (/^(A|STRONG|B|EM|I|SPAN|CODE|LABEL|SMALL|TIME|ABBR|MARK|SUP|SUB)$/.test(t)) { var s = clean(inline(c)); if (s) out.push(' ' + s + ' '); }
        else block(c, depth + (t === 'LI' ? 1 : 0));
      });
    }
    block(root, 0);
    var md = out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+(?=[^-\d ])/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').trim();
    return md.length > max ? md.slice(0, max) + '\n\n... (truncated: scope it with a selector or scroll for more)' : md;
  };

  W.find = function (text) {
    var want = clean(text).toLowerCase();
    if (!want) return { count: 0, matches: [] };
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var matches = [], count = 0, first = null, seen = new Set();
    while (walker.nextNode()) {
      var n = walker.currentNode, t = n.textContent, idx = t.toLowerCase().indexOf(want);
      if (idx < 0) continue;
      var el = n.parentElement;
      if (!el || seen.has(el) || !visible(el)) continue;
      seen.add(el); count++;
      if (!first) first = el;
      if (matches.length < 15) {
        var act = el.closest(INTERACTIVE);
        matches.push('- "' + clean(t.slice(Math.max(0, idx - 70), idx + want.length + 70)) + '"' + (act ? '  in ' + describe(act) : ''));
      }
    }
    Array.prototype.forEach.call(document.querySelectorAll(FIELDS), function (f) {
      if (visible(f) && labelOf(f).toLowerCase().indexOf(want) >= 0) { count++; if (!first) first = f; if (matches.length < 15) matches.push('- field ' + describe(f)); }
    });
    if (first) {
      first.scrollIntoView({ block: 'center', behavior: 'instant' });
      var prev = first.style.outline;
      first.style.outline = '2px solid #6e6ee8';
      setTimeout(function () { first.style.outline = prev; }, 1500);
    }
    return { count: count, matches: matches };
  };

  W.scroll = function (dir, id) {
    if (id != null) { var el = byId(id); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    else if (dir === 'top') scrollTo({ top: 0, behavior: 'smooth' });
    else if (dir === 'bottom') scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    else scrollBy({ top: (dir === 'up' ? -1 : 1) * innerHeight * 0.85, behavior: 'smooth' });
    return new Promise(function (r) { setTimeout(function () { r(Math.round(scrollY) + '/' + Math.max(0, document.documentElement.scrollHeight - innerHeight)); }, 480); });
  };

  W.check = function (c) {
    var found = false;
    if (c.selector) { try { var e = document.querySelector(c.selector); found = !!e && visible(e); } catch (err) {} }
    if (!found && c.text) found = (document.body ? document.body.innerText : '').toLowerCase().indexOf(String(c.text).toLowerCase()) >= 0;
    return c.gone ? !found : found;
  };

  W.annotate = function (on) {
    var old = document.getElementById('__worky_marks');
    if (old) old.remove();
    if (!on) return true;
    var layer = document.createElement('div');
    layer.id = '__worky_marks';
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    candidates().filter(inView).slice(0, 120).forEach(function (el) {
      var r = el.getBoundingClientRect(), id = idOf(el);
      var box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;outline:1.5px solid rgba(94,94,214,.85);border-radius:3px';
      var tag = document.createElement('div');
      tag.textContent = id;
      tag.style.cssText = 'position:fixed;left:' + Math.max(0, r.left) + 'px;top:' + Math.max(0, r.top - 14) + 'px;background:#5e5ed6;color:#fff;font:600 10px/14px system-ui;padding:0 4px;border-radius:3px';
      layer.appendChild(box); layer.appendChild(tag);
    });
    document.documentElement.appendChild(layer);
    return true;
  };

  W.searchResults = function (limit) {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('.result:not(.result--ad)'), function (r) {
      if (out.length >= limit) return;
      var a = r.querySelector('.result__a');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (href.indexOf('//') === 0) href = 'https:' + href;
      try { var u = new URL(href, location.href); var real = u.searchParams.get('uddg'); href = real || u.href; } catch (e) {}
      if (/duckduckgo\.com\/y\.js/.test(href)) return;
      var sn = r.querySelector('.result__snippet');
      out.push({ title: clean(a.innerText), url: href, snippet: sn ? clean(sn.innerText).slice(0, 240) : '' });
    });
    return out;
  };

  window.__worky = W;
  return true;
}`
