(function () {
  'use strict';
  var view = document.getElementById('view');
  var token = (location.pathname.match(/^\/p\/([^/]+)\/?$/) || [])[1];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function show() { view.replaceChildren.apply(view, arguments); }
  function message(emoji, title, text) {
    var box = el('div', 'msg');
    box.append(el('div', 'emoji', emoji), el('h1', '', title), el('p', '', text));
    show(box);
  }
  function fmtDate(ms) {
    return new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  function fileUrl(f, download) { return f.url + (download ? '?download=1' : ''); }

  function downloadLink(f, label, small) {
    var a = el('a', 'btn' + (small ? ' small' : ''), label);
    a.href = fileUrl(f, true);
    a.setAttribute('download', 'picsnaps-' + f.name);
    return a;
  }
  function imageCard(f, cls, labelText, btnText, small) {
    var card = el('div', 'card' + (cls ? ' ' + cls : ''));
    if (labelText) card.append(el('div', 'label', labelText));
    var img = el('img');
    img.src = fileUrl(f, false);
    img.alt = labelText || 'Your photo';
    img.loading = 'lazy';
    card.append(img, downloadLink(f, btnText, small));
    return card;
  }

  function render(data) {
    var files = data.files || [];
    var strip = files.filter(function (f) { return f.name === 'photo-strip.jpg'; })[0];
    var gif = files.filter(function (f) { return f.name === 'animation.gif'; })[0];
    var photos = files.filter(function (f) { return /^photo-\d\.jpg$/.test(f.name); });

    var out = [el('h1', '', 'Your photos are ready!')];
    var exp = el('div', 'expiry');
    exp.append('Available until ', el('strong', '', fmtDate(data.expiresAt)), '. After that they are deleted automatically, so save them now.');
    out.push(exp);

    if (strip) out.push(imageCard(strip, 'strip', 'Photo strip', 'Download Photo'));
    if (gif) out.push(imageCard(gif, '', 'Your GIF', 'Download GIF'));
    if (photos.length) {
      var label = el('div', 'label', 'Individual photos');
      var grid = el('div', 'grid');
      photos.forEach(function (f, i) { grid.append(imageCard(f, '', null, 'Download', true)); });
      out.push(label, grid);
    }
    if (files.length > 1) {
      var all = el('button', 'btn primary', 'Download All (.zip)');
      all.type = 'button';
      var err = el('p', 'err');
      all.addEventListener('click', function () { downloadAll(files, all, err); });
      out.push(all, err);
    }
    out.push(el('p', 'tip', 'Tip: press and hold a photo to save it to your phone gallery.'));
    show.apply(null, out);
  }

  async function downloadAll(files, btn, err) {
    var original = btn.textContent;
    btn.disabled = true; btn.textContent = 'Preparing...'; err.textContent = '';
    try {
      var items = [];
      for (var i = 0; i < files.length; i++) {
        var r = await fetch(files[i].url);
        if (!r.ok) throw new Error('download failed');
        items.push({ name: 'picsnaps-' + files[i].name, data: new Uint8Array(await r.arrayBuffer()) });
      }
      var url = URL.createObjectURL(makeZip(items));
      var a = document.createElement('a');
      a.href = url; a.download = 'picsnaps-photos.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    } catch (e) {
      err.textContent = 'Could not prepare the zip. Please use the individual download buttons.';
    } finally {
      btn.disabled = false; btn.textContent = original;
    }
  }

  async function load(attempt) {
    var res, data = {};
    try {
      res = await fetch('/api/sessions/' + encodeURIComponent(token), { cache: 'no-store' });
      data = await res.json().catch(function () { return {}; });
    } catch (e) {
      return message('📡', 'No connection', 'Check your internet connection and reload this page.');
    }
    if (res.status === 410) return message('⌛', 'This link has expired', 'Photos are kept for a limited time and have now been deleted. Ask the photobooth staff if you need help.');
    if (res.status === 200 && data.status === 'complete') return render(data);
    // not found / still being prepared: retry a few times (the booth may have only just finished uploading)
    if ((res.status === 202 && attempt < 60) || (res.status === 404 && attempt < 10)) {   // guests may scan while the booth is still uploading
      show(el('p', 'note', 'Getting your photos ready...'));
      return setTimeout(function () { load(attempt + 1); }, 3000);
    }
    if (res.status === 202) return message('⏳', 'Almost there', 'Your photos are still being prepared. Please try again in a minute.');
    return message('🔍', 'Photos not available', 'This link is invalid, or the photos are no longer available. Please scan the QR code on your receipt again.');
  }

  if (!token) message('🔍', 'Photos not available', 'Please scan the QR code on your receipt to open your photos.');
  else load(0);
})();
