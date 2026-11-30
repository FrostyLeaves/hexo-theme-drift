/* Drift theme — image lightbox. Clicking a figure in an article deals it out as a playing card in
   the middle of the page instead of following the link to the file. Raster images and theme_svg
   diagrams both work; links stay in the markup, so middle-click, Ctrl+click and no-JS still open
   the original. The card reuses .card / .card__inner / .card__foil and the tilt from theme.js. */
(function () {
  'use strict';

  var content = document.querySelector('.post-content');
  if (!content) return;

  var root = document.documentElement;
  var theme = window.__THEME || {};
  var IMAGE_URL = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i;
  var ZOOMABLE = 'img, .theme-svg-figure';
  var MIN_SIDE = 64;        // smaller images are icons or badges, not figures
  var MIN_FACE = 240;       // the card never gets narrower than this
  var RASTER_ZOOM = 2;      // raster images are enlarged up to 2x their own pixels
  var REST = 900;           // ms without pointer movement before the card lies flat again
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var active = null;

  function reduced() { return !!(reduce && reduce.matches); }

  function label(key, fallback) {
    var i18n = theme.i18n;
    var dictionary = i18n && i18n.dictionaries && i18n.dictionaries[root.lang];
    return dictionary && Object.prototype.hasOwnProperty.call(dictionary, key) ? dictionary[key] : fallback;
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ---------------------------------------------------------------- what can be enlarged */
  function linkOf(img) {
    var link = img.closest('a');
    return link && content.contains(link) ? link : null;
  }

  function isImageUrl(href) {
    try { return IMAGE_URL.test(new URL(href, window.location.href).pathname); } catch (e) { return false; }
  }

  // -> { kind, el, src | svg, caption, label, linked } or null when the click should be left alone
  function describe(el) {
    if (el.closest('figure.highlight')) return null;
    if (el.tagName === 'IMG') {
      if (el.naturalWidth && el.naturalWidth < MIN_SIDE && el.naturalHeight < MIN_SIDE) return null;
      var link = linkOf(el);
      var src = el.currentSrc || el.src;
      if (link) {
        // an image that links to a page (a paper, a repository) keeps behaving like a link
        if (!isImageUrl(link.href)) return null;
        src = link.href;
      }
      if (!src) return null;
      var title = el.getAttribute('title') || '';
      var alt = el.getAttribute('alt') || '';
      // asset_img carries a short title next to a long alt; plain markdown images only have the alt
      return { kind: 'img', el: el, src: src, caption: title || alt, label: alt || title, linked: !!link };
    }
    var svg = el.querySelector('svg');
    if (!svg) return null;
    var holder = el.querySelector('.theme-svg-link, .theme-svg-panel');
    var described = (holder && holder.getAttribute('aria-label')) || '';
    return {
      kind: 'svg', el: el, svg: svg, caption: described,
      label: described,
      linked: !!el.querySelector('a.theme-svg-link')
    };
  }

  function zoomables() {
    return Array.prototype.filter.call(content.querySelectorAll(ZOOMABLE), function (el) { return !!describe(el); });
  }

  function mark() {
    zoomables().forEach(function (el) {
      var item = describe(el);
      el.classList.add('is-zoomable');
      // linked figures are reachable through their <a>; bare ones need their own tab stop
      if (item.linked) return;
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      if (item.kind === 'svg' && item.label) el.setAttribute('aria-label', item.label);
    });
  }

  /* ---------------------------------------------------------------- the card */
  function build(item) {
    var box = make('div', 'lightbox');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', item.label || item.caption || label('post.zoom', 'Enlarged image'));

    var stage = make('div', 'lightbox__stage');
    var card = make('figure', 'lightbox__card card');
    var inner = make('div', 'card__inner');

    var top = make('div', 'lightbox__bar');
    // the caption sits in two opposite corners, the second one upside down, like the rank on a playing card
    var caption = make('figcaption', 'lightbox__caption px', item.caption);
    if (item.caption) caption.title = item.caption;
    var close = make('button', 'btn lightbox__close', label('post.close', 'Close'));
    close.type = 'button';
    close.setAttribute('data-i18n', 'post.close');
    top.appendChild(caption);
    top.appendChild(close);

    var media = make('div', 'lightbox__media lightbox__media--' + item.kind);
    var picture;
    if (item.kind === 'svg') {
      // clone the inline SVG so it keeps following the palette; loading the file would lose it
      picture = item.svg.cloneNode(true);
      picture.removeAttribute('width');
      picture.removeAttribute('height');
    } else {
      picture = make('img');
      picture.alt = item.el.getAttribute('alt') || '';
      picture.decoding = 'async';
      picture.src = item.src;
    }
    picture.classList.add('lightbox__picture');
    media.appendChild(picture);

    var bottom = make('div', 'lightbox__bar');
    var flipped = make('span', 'lightbox__caption lightbox__caption--flip px', item.caption);
    flipped.setAttribute('aria-hidden', 'true');
    bottom.appendChild(flipped);

    var foil = make('span', 'card__foil');
    foil.setAttribute('aria-hidden', 'true');

    inner.appendChild(top);
    inner.appendChild(media);
    inner.appendChild(bottom);
    inner.appendChild(foil);
    card.appendChild(inner);
    stage.appendChild(card);
    box.appendChild(stage);
    return { box: box, stage: stage, card: card, inner: inner, media: media, picture: picture, close: close };
  }

  function naturalSize(item, picture) {
    if (item.kind === 'svg') {
      var viewBox = item.svg.viewBox && item.svg.viewBox.baseVal;
      if (viewBox && viewBox.width > 0 && viewBox.height > 0) return { w: viewBox.width, h: viewBox.height };
      var rect = item.svg.getBoundingClientRect();
      return { w: rect.width || 4, h: rect.height || 3 };
    }
    if (picture.naturalWidth) return { w: picture.naturalWidth, h: picture.naturalHeight };
    if (item.el.naturalWidth) return { w: item.el.naturalWidth, h: item.el.naturalHeight };
    return { w: item.el.width || 4, h: item.el.height || 3 };
  }

  // Size the picture to the viewport, then the card around it. The frame (bars, padding, border)
  // is measured from the DOM, so the CSS stays the single source for those numbers.
  function layout() {
    if (!active) return;
    var view = active.view;
    var item = active.item;
    var margin = window.innerWidth < 640 ? 12 : 32;

    view.inner.style.width = '320px';
    view.media.style.width = 'auto';
    view.media.style.height = '100px';
    var frameW = 320 - view.media.offsetWidth;
    var frameH = view.inner.offsetHeight - 100;
    var depth = parseFloat(window.getComputedStyle(view.card).getPropertyValue('--lightbox-depth')) || 0;

    var availW = Math.max(120, window.innerWidth - margin * 2 - frameW);
    var availH = Math.max(120, window.innerHeight - margin * 2 - frameH - depth);
    var size = naturalSize(item, view.picture);
    var cap = item.kind === 'svg' ? Infinity : RASTER_ZOOM;
    var scale = Math.min(availW / size.w, availH / size.h, cap);
    var w = Math.max(1, Math.floor(size.w * scale));
    var h = Math.max(1, Math.floor(size.h * scale));
    var face = Math.max(w, Math.min(MIN_FACE, availW));

    view.picture.style.width = w + 'px';
    view.picture.style.height = h + 'px';
    view.media.style.width = face + 'px';
    view.media.style.height = h + 'px';
    view.inner.style.width = (face + frameW) + 'px';
  }

  /* ---------------------------------------------------------------- dealing the card in and out */
  function fly(view, item, opening, done) {
    if (reduced() || typeof view.stage.animate !== 'function') { done(); return; }
    var from = item.el.getBoundingClientRect();
    var to = view.picture.getBoundingClientRect();
    if (!from.width || !to.width) { done(); return; }
    var dx = (from.left + from.width / 2) - (to.left + to.width / 2);
    var dy = (from.top + from.height / 2) - (to.top + to.height / 2);
    var scale = Math.max(0.05, from.width / to.width);
    var far = 'translate(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px) scale(' + scale.toFixed(4) + ')';
    var frames = opening ? [{ transform: far }, { transform: 'none' }] : [{ transform: 'none' }, { transform: far }];
    var finished = false;
    var finish = function () { if (!finished) { finished = true; done(); } };
    // the same springy curve the list cards settle with on the way in, a plain ease-in on the way out
    var animation = view.stage.animate(frames, {
      duration: opening ? 260 : 180,
      easing: opening ? 'cubic-bezier(0.2, 0.8, 0.3, 1.15)' : 'ease-in',
      fill: 'both'
    });
    animation.onfinish = finish;
    animation.oncancel = finish;
  }

  function onKeydown(event) {
    if (!active) return;
    if (event.key === 'Escape' || event.key === 'Esc') { event.preventDefault(); close(); return; }
    // the close button is the only control, so focus stays on it
    if (event.key === 'Tab') { event.preventDefault(); active.view.close.focus(); }
  }

  function onResize() {
    if (!active) return;
    if (active.resetTilt) active.resetTilt();
    layout();
  }

  // The page is not scroll-locked (that would shift the layout by the scrollbar's width); wheel and
  // one-finger drags are swallowed by the overlay, and scrolling by any other means puts the card away.
  function onScroll() {
    if (active && Math.abs(window.scrollY - active.scrollY) > 24) close();
  }

  function swallowWheel(event) { event.preventDefault(); }
  function swallowDrag(event) { if (event.touches.length === 1) event.preventDefault(); }

  function open(item) {
    if (active) return;
    var view = build(item);
    active = { item: item, view: view, scrollY: window.scrollY, returnFocus: document.activeElement, resetTilt: null, closing: false };

    document.body.appendChild(view.box);
    layout();
    if (item.kind === 'img' && !view.picture.complete) view.picture.addEventListener('load', layout);

    view.box.addEventListener('click', close);
    view.box.addEventListener('wheel', swallowWheel, { passive: false });
    view.box.addEventListener('touchmove', swallowDrag, { passive: false });
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });

    var current = active;
    window.requestAnimationFrame(function () { view.box.classList.add('is-open'); });
    fly(view, item, true, function () {
      if (active !== current || current.closing) return;
      // tilt only once the card has landed: theme.js caches the card's rectangle
      if (typeof theme.bindTilt === 'function') current.resetTilt = theme.bindTilt(view.card, REST) || null;
    });
    try { view.close.focus({ preventScroll: true }); } catch (e) { view.close.focus(); }
  }

  function close() {
    if (!active || active.closing) return;
    var current = active;
    current.closing = true;
    if (current.resetTilt) current.resetTilt();
    current.view.box.classList.remove('is-open');
    document.removeEventListener('keydown', onKeydown);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('scroll', onScroll);
    fly(current.view, current.item, false, function () {
      if (current.view.box.parentNode) current.view.box.parentNode.removeChild(current.view.box);
      if (active === current) active = null;
      var target = current.returnFocus;
      if (target && typeof target.focus === 'function' && document.contains(target)) {
        try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
      }
    });
  }

  /* ---------------------------------------------------------------- wiring */
  function targetOf(event) {
    var node = event.target;
    if (!node || typeof node.closest !== 'function') return null;
    var el = node.closest(ZOOMABLE);
    if (!el) {
      // Enter on a focused <a><img></a> reports the link, not the image
      var link = node.closest('a');
      var img = link && link.querySelector('img');
      if (img && !link.textContent.trim()) el = img;
    }
    return el && content.contains(el) ? el : null;
  }

  content.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var el = targetOf(event);
    var item = el && describe(el);
    if (!item) return;
    event.preventDefault();
    open(item);
  });

  content.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var el = event.target;
    if (!el || !el.classList || !el.classList.contains('is-zoomable') || el.getAttribute('role') !== 'button') return;
    var item = describe(el);
    if (!item) return;
    event.preventDefault();
    open(item);
  });

  mark();
})();
