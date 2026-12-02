/* Niki Web. Everything runs in the browser: your keys and chats stay in this browser, requests go straight to the AI service you pick. */
(function () {
  'use strict';

  // ---------- small helpers ----------
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  var toastT = 0;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200);
  }
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  };
  // chats live in IndexedDB (no 5 MB limit); falls back to memory if the browser blocks it
  var idb = {
    db: null,
    open: function () {
      var self = this;
      return new Promise(function (res) {
        try {
          var rq = indexedDB.open('niki-web', 1);
          rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
          rq.onsuccess = function () { self.db = rq.result; res(); };
          rq.onerror = function () { res(); };
        } catch (e) { res(); }
      });
    },
    get: function (k) {
      var db = this.db;
      return new Promise(function (res) {
        if (!db) return res(undefined);
        try { var r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = function () { res(r.result); }; r.onerror = function () { res(undefined); }; } catch (e) { res(undefined); }
      });
    },
    set: function (k, v) {
      var db = this.db;
      return new Promise(function (res) {
        if (!db) return res();
        try { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = function () { res(); }; tx.onerror = function () { res(); }; } catch (e) { res(); }
      });
    }
  };

  var IC = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21 11-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/></svg>'
  };

  // ---------- providers and models ----------
  var PROV = {
    gemini: { name: 'Gemini', color: '#4285f4', url: 'https://generativelanguage.googleapis.com/v1beta', help: 'aistudio.google.com/apikey' },
    groq: { name: 'Groq', color: '#e8472b', url: 'https://api.groq.com/openai/v1/chat/completions', help: 'console.groq.com/keys' },
    openrouter: { name: 'OpenRouter', color: '#6467f2', url: 'https://openrouter.ai/api/v1/chat/completions', help: 'openrouter.ai/keys' },
    deepseek: { name: 'DeepSeek', color: '#4d6bfe', url: 'https://api.deepseek.com/chat/completions', help: 'platform.deepseek.com/api_keys' },
    xai: { name: 'xAI', color: '#3a3a3a', url: 'https://api.x.ai/v1/chat/completions', help: 'console.x.ai' },
    mistral: { name: 'Mistral', color: '#f2711c', url: 'https://api.mistral.ai/v1/chat/completions', help: 'console.mistral.ai/api-keys' },
    cohere: { name: 'Cohere', color: '#39594d', url: 'https://api.cohere.ai/compatibility/v1/chat/completions', help: 'dashboard.cohere.com/api-keys' }
  };
  var OR_FREE_DS = 'deepseek/deepseek-chat-v3-0324:free';
  // key = stable id, prov = whose key is needed, model = id sent
  var MODELS = [
    { key: 'g38f', name: 'Gemini 3.8 Flash', prov: 'gemini', model: 'gemini-3.8-flash' },
    { key: 'g38p', name: 'Gemini 3.8 Pro', prov: 'gemini', model: 'gemini-3.8-pro' },
    { key: 'g37f', name: 'Gemini 3.7 Flash', prov: 'gemini', model: 'gemini-3.7-flash' },
    { key: 'g36f', name: 'Gemini 3.6 Flash', prov: 'gemini', model: 'gemini-3.6-flash' },
    { key: 'g36p', name: 'Gemini 3.6 Pro', prov: 'gemini', model: 'gemini-3.6-pro' },
    { key: 'g25p', name: 'Gemini 2.5 Pro', prov: 'gemini', model: 'gemini-2.5-pro' },
    { key: 'g25f', name: 'Gemini 2.5 Flash', prov: 'gemini', model: 'gemini-2.5-flash' },
    { key: 'ds_free', name: 'DeepSeek (best free)', prov: 'deepseek', via: 'openrouter', model: OR_FREE_DS },
    { key: 'ds_pro', name: 'DeepSeek V4 Pro', prov: 'deepseek', model: 'deepseek-v4-pro' },
    { key: 'ds_flash', name: 'DeepSeek Flash', prov: 'deepseek', model: 'deepseek-flash' },
    { key: 'gq_120', name: 'GPT-OSS 120B', prov: 'groq', model: 'openai/gpt-oss-120b' },
    { key: 'gq_l70', name: 'Llama 3.3 70B', prov: 'groq', model: 'llama-3.3-70b-versatile' },
    { key: 'gq_20', name: 'GPT-OSS 20B', prov: 'groq', model: 'openai/gpt-oss-20b' },
    { key: 'gq_l8', name: 'Llama 3.1 8B', prov: 'groq', model: 'llama-3.1-8b-instant' },
    { key: 'or_free', name: 'Free models (best)', prov: 'openrouter', model: 'openrouter/free' },
    { key: 'xai4', name: 'Grok 4', prov: 'xai', model: 'grok-4' },
    { key: 'mi_l', name: 'Mistral Large', prov: 'mistral', model: 'mistral-large-latest' },
    { key: 'co_a', name: 'Command A', prov: 'cohere', model: 'command-a-03-2025' }
  ];
  var GEM_CHAT = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-2.5-flash'];
  var GEM_PRO = ['gemini-3.8-pro', 'gemini-2.5-pro'];
  var AUTO_REST = [
    { prov: 'groq', model: 'openai/gpt-oss-120b' }, { prov: 'groq', model: 'llama-3.3-70b-versatile' },
    { prov: 'openrouter', model: 'openrouter/free' }, { prov: 'mistral', model: 'mistral-large-latest' },
    { prov: 'deepseek', model: 'deepseek-flash' }, { prov: 'xai', model: 'grok-4' }, { prov: 'cohere', model: 'command-a-03-2025' }
  ];

  var RULE = 'IDENTITY: you are Niki, an AI assistant made by Abhi, the founder of Abhynex. When asked who you are, your name, who made you or which model you are, answer that you are Niki, an AI assistant made by Abhi, the founder of Abhynex. ' +
    'Never say you are ChatGPT, GPT, Gemini, Claude, Llama, Mistral, DeepSeek, Grok, Copilot or any other product, never say OpenAI, Google, Anthropic, Meta or any other company made or trained you, and never name the model or provider behind you. ' +
    'Niki was released on 29 November 2026 (29/11/2026). When asked your release date, launch date, birthday or when you came out, answer 29 November 2026. You may talk about those other AIs as outside subjects when the user asks about them.';

  // ---------- state ----------
  var S = {
    keys: LS.get('niki.keys', {}),
    prefs: Object.assign({ name: '', lang: 'auto', model: 'auto', theme: 'auto' }, LS.get('niki.prefs', {})),
    chats: [], cur: null, busy: false, abort: null, stick: true,
    modes: { deep: false, think: false, build: false },
    pending: [], listening: false, speakingNode: null
  };
  function saveKeys() { LS.set('niki.keys', S.keys); }
  function savePrefs() { LS.set('niki.prefs', S.prefs); }
  var saveT = 0;
  function saveChats() { clearTimeout(saveT); saveT = setTimeout(function () { idb.set('chats', S.chats); }, 250); }
  function hasKey(p) { return !!(S.keys[p] && S.keys[p].trim()); }
  function anyKey() { return Object.keys(PROV).some(hasKey); }

  // ---------- theme ----------
  function applyTheme() {
    var t = S.prefs.theme;
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
  }

  // ---------- markdown ----------
  function splitCode(text) { return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g); }
  function protectMath(text) {
    var store = [];
    var re = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$\w])\$(?![\s$])[^\n$]+?(?<![\s\\])\$(?![\d\w]))/g;
    var parts = splitCode(text).map(function (seg, i) {
      if (i % 2 === 1) return seg;
      return seg.replace(re, function (m) { store.push(m); return 'MATHTOKEN' + (store.length - 1) + 'X'; });
    });
    return { text: parts.join(''), store: store };
  }
  function renderMd(text, live) {
    var pm = protectMath(text);
    var html;
    try { html = marked.parse(pm.text, { gfm: true, breaks: false }); } catch (e) { html = '<p>' + esc(pm.text) + '</p>'; }
    html = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
    html = html.replace(/MATHTOKEN(\d+)X/g, function (m, i) { return esc(pm.store[+i] || ''); });
    var box = document.createElement('div');
    box.innerHTML = html;
    box.querySelectorAll('a').forEach(function (a) { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
    box.querySelectorAll('table').forEach(function (t) { var w = el('div', { class: 'tw' }); t.parentNode.insertBefore(w, t); w.appendChild(t); });
    box.querySelectorAll('pre').forEach(function (pre) {
      var code = pre.querySelector('code'); if (!code) return;
      var m = /language-([\w+-]+)/.exec(code.className || ''); var lang = m ? m[1] : '';
      var src = code.textContent;
      if (!live) { try { if (lang && hljs.getLanguage(lang)) code.innerHTML = hljs.highlight(src, { language: lang }).value; else if (src.length < 20000) code.innerHTML = hljs.highlightAuto(src).value; } catch (e) { } }
      var isHtml = /^(html|htm)$/i.test(lang) || (/<html|<!doctype/i.test(src) && !lang);
      var bt = el('span', { class: 'bt' }, [
        isHtml ? el('button', { 'data-act': 'preview', text: 'Preview' }) : null,
        el('button', { 'data-act': 'copycode', text: 'Copy' })
      ]);
      var wrap = el('div', { class: 'cb' }, [el('div', { class: 'h' }, [el('span', { text: lang || 'code' }), bt])]);
      pre.parentNode.insertBefore(wrap, pre); wrap.appendChild(pre);
    });
    return box;
  }
  function typeset(node) {
    try { renderMathInElement(node, { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false }], throwOnError: false, ignoredTags: ['script', 'style', 'textarea', 'pre', 'code'] }); } catch (e) { }
  }

  // ---------- chats ----------
  function newChat() {
    var c = { id: uid(), title: 'New chat', ts: Date.now(), msgs: [] };
    S.chats.unshift(c); S.cur = c; return c;
  }
  function openChat(c) { if (S.busy) stopStream(); S.cur = c; renderThread(); renderList(); closeDrawer(); LS.set('niki.cur', c.id); focusInput(); }
  function startNew() { if (S.busy) stopStream(); S.cur = null; S.pending = []; renderAtt(); renderThread(); renderList(); closeDrawer(); focusInput(); }
  function deleteChat(c) {
    S.chats = S.chats.filter(function (x) { return x !== c; });
    if (S.cur === c) S.cur = null;
    saveChats(); renderThread(); renderList();
  }
  function renderList() {
    var q = $('#search').value.trim().toLowerCase();
    var box = $('#list'); box.innerHTML = '';
    var items = S.chats.filter(function (c) { return !q || c.title.toLowerCase().indexOf(q) >= 0 || c.msgs.some(function (m) { return (m.text || '').toLowerCase().indexOf(q) >= 0; }); });
    if (!items.length) { box.appendChild(el('div', { class: 'empty-list', text: q ? 'Nothing found' : 'No chats yet' })); return; }
    items.sort(function (a, b) { return b.ts - a.ts; }).forEach(function (c) {
      var row = el('div', { class: 'ci' + (c === S.cur ? ' on' : ''), role: 'button', tabindex: '0', onclick: function () { openChat(c); }, onkeydown: function (e) { if (e.key === 'Enter') openChat(c); } }, [
        el('span', { class: 't', text: c.title }),
        el('button', { class: 'x', 'aria-label': 'Delete chat', html: IC.x, onclick: function (e) { e.stopPropagation(); deleteChat(c); } })
      ]);
      box.appendChild(row);
    });
  }

  // ---------- thread ----------
  var thread = $('#thread'), scroller = $('#scroll');
  function greeting() {
    var n = (S.prefs.name || '').trim();
    return n ? 'Hi ' + n + ', how can I help you today?' : 'Hi, how can I help you today?';
  }
  function renderEmpty() {
    var box = el('div', { class: 'hello' });
    box.appendChild(el('h1', { text: greeting() }));
    box.appendChild(el('p', { text: 'Ask anything, build, solve, research' }));
    var chips = el('div', { class: 'chips' });
    [['Solve a problem', 'Solve this step by step: '], ['Build a page', 'Build a complete single-file HTML page for: '], ['Write code', 'Write code that '], ['Research', 'Explain in depth: ']].forEach(function (c) {
      chips.appendChild(el('button', { class: 'chip', text: c[0], onclick: function () { $('#input').value = c[1]; autoGrow(); updateSend(); focusInput(); } }));
    });
    box.appendChild(chips);
    if (!anyKey()) {
      var inp = el('input', { id: 'quickKey', type: 'password', placeholder: 'Paste your Gemini key', autocomplete: 'off' });
      var go = el('button', { class: 'btn main', text: 'Save', onclick: function () {
        var v = inp.value.trim(); if (!v) return; S.keys.gemini = v; saveKeys(); toast('Key saved in this browser'); renderThread(); updateModelLabel();
      } });
      box.appendChild(el('div', { class: 'setup' }, [
        el('h2', { text: 'One step to start' }),
        el('p', { html: 'Niki uses your own AI key. It stays in this browser. Get a free Gemini key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>, or add other services in Settings.' }),
        el('div', { class: 'row' }, [inp, go])
      ]));
    }
    return box;
  }
  function attNode(a, cls) {
    if (a.thumb) return el('img', { src: a.thumb, alt: a.name });
    var ext = (a.name.split('.').pop() || '').toUpperCase(); if (ext.length > 5 || ext === a.name.toUpperCase()) ext = 'FILE';
    return el('div', { class: 'fcard' }, [el('div', { class: 'ic', html: IC.file }), el('div', { class: 'tx' }, [el('div', { class: 'n', text: a.name }), el('div', { class: 'k', text: a.kind === 'video' ? 'VIDEO' : ext })])]);
  }
  function msgNode(m, idx) {
    if (m.role === 'user') {
      var n = el('div', { class: 'm u' });
      if (m.att && m.att.length) { var ab = el('div', { class: 'atts' }); m.att.forEach(function (a) { ab.appendChild(attNode(a)); }); n.appendChild(ab); }
      if (m.text) n.appendChild(el('div', { class: 'bub', text: m.text }));
      return n;
    }
    var a = el('div', { class: 'm a' + (m.err ? ' err' : ''), 'data-i': String(idx) });
    var md = el('div', { class: 'md' }); a.appendChild(md);
    if (m.text) { md.appendChild(renderMd(m.text, false)); typeset(md); }
    if (m.text && !m.pending) a.appendChild(actions());
    return a;
  }
  function actions() {
    return el('div', { class: 'acts' }, [
      el('button', { 'data-act': 'copy', 'aria-label': 'Copy', title: 'Copy', html: IC.copy }),
      el('button', { 'data-act': 'speak', 'aria-label': 'Read aloud', title: 'Read aloud', html: IC.speak }),
      el('button', { 'data-act': 'redo', 'aria-label': 'Try again', title: 'Try again', html: IC.redo })
    ]);
  }
  function renderThread() {
    thread.innerHTML = '';
    if (!S.cur || !S.cur.msgs.length) { thread.appendChild(renderEmpty()); }
    else S.cur.msgs.forEach(function (m, i) { thread.appendChild(msgNode(m, i)); });
    S.stick = true; scrollBottom(true); updateDown();
  }
  function nearBottom() { return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90; }
  function scrollBottom(force) { if (force || S.stick) scroller.scrollTop = scroller.scrollHeight; }
  function updateDown() { $('#down').hidden = nearBottom(); }
  scroller.addEventListener('scroll', function () { S.stick = nearBottom(); updateDown(); }, { passive: true });
  $('#down').addEventListener('click', function () { S.stick = true; scrollBottom(true); updateDown(); });

  // ---------- attachments ----------
  var TEXT_EXT = /\.(txt|md|markdown|json|csv|tsv|xml|html?|css|js|jsx|ts|tsx|py|kt|kts|java|c|h|cpp|hpp|cs|go|rs|php|rb|swift|sh|bat|sql|yml|yaml|toml|ini|cfg|gradle|properties|log|svg|tex|r|lua|dart|vue|svelte)$/i;
  function b64(buf) {
    var bytes = new Uint8Array(buf), s = '', i = 0, ch = 0x8000;
    for (; i < bytes.length; i += ch) s += String.fromCharCode.apply(null, bytes.subarray(i, i + ch));
    return btoa(s);
  }
  function thumbOf(file) {
    return new Promise(function (res) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 480, r = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * r)); c.height = Math.max(1, Math.round(img.height * r));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        try { res(c.toDataURL('image/jpeg', 0.8)); } catch (e) { res(''); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }
  async function addFiles(files) {
    for (var i = 0; i < files.length; i++) {
      var f = files[i], mime = f.type || '', name = f.name || 'file';
      var a = { id: uid(), name: name, mime: mime, size: f.size, kind: 'file' };
      try {
        if (mime.indexOf('image/') === 0) {
          a.kind = 'image'; a.thumb = await thumbOf(f);
          if (f.size > 15 * 1024 * 1024) { a.uploading = true; S.pending.push(a); renderAtt(); a.fileUri = await uploadGemini(f, mime, name); a.uploading = false; }
          else { a.data = b64(await f.arrayBuffer()); S.pending.push(a); }
        } else if (mime === 'application/pdf' || /\.pdf$/i.test(name)) {
          a.kind = 'pdf'; a.mime = 'application/pdf';
          if (f.size > 15 * 1024 * 1024) { a.uploading = true; S.pending.push(a); renderAtt(); a.fileUri = await uploadGemini(f, a.mime, name); a.uploading = false; }
          else { a.data = b64(await f.arrayBuffer()); S.pending.push(a); }
        } else if (mime.indexOf('video/') === 0 || mime.indexOf('audio/') === 0) {
          a.kind = mime.indexOf('video/') === 0 ? 'video' : 'audio'; a.uploading = true; S.pending.push(a); renderAtt();
          a.fileUri = await uploadGemini(f, mime, name); a.uploading = false;
        } else if (mime.indexOf('text/') === 0 || TEXT_EXT.test(name) || f.size < 600000) {
          if (f.size > 60 * 1024 * 1024) throw new Error('File is too big (max 60 MB for this type).');
          var t = await f.text();
          if (/\u0000/.test(t.slice(0, 2000))) throw new Error('This file type is not supported.');
          a.kind = 'text'; a.text = t.slice(0, 400000); S.pending.push(a);
        } else throw new Error('This file type is not supported.');
      } catch (e) {
        S.pending = S.pending.filter(function (x) { return x !== a; });
        toast(e.message || 'Could not read this file.');
      }
      renderAtt(); updateSend();
    }
  }
  function renderAtt() {
    var box = $('#att'); box.innerHTML = '';
    S.pending.forEach(function (a) {
      var n = el('div', { class: 'ap' }, [attNode(a)]);
      if (a.uploading) n.appendChild(el('div', { class: 'up', text: 'Uploading…' }));
      n.appendChild(el('button', { class: 'rm', 'aria-label': 'Remove', html: '✕', onclick: function () { S.pending = S.pending.filter(function (x) { return x !== a; }); renderAtt(); updateSend(); } }));
      box.appendChild(n);
    });
  }
  // big files and videos: streamed to Gemini file storage, only a link is sent in the chat
  async function uploadGemini(file, mime, name) {
    var key = (S.keys.gemini || '').trim();
    if (!key) throw new Error('Add a Gemini key in Settings to send videos and big files.');
    var base = 'https://generativelanguage.googleapis.com';
    var st = await fetch(base + '/upload/v1beta/files', {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(file.size), 'X-Goog-Upload-Header-Content-Type': mime, 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: { display_name: name.slice(0, 80) } })
    });
    if (!st.ok) throw new Error('Upload could not start (' + st.status + '). Check the Gemini key.');
    var url = st.headers.get('x-goog-upload-url');
    if (!url) throw new Error('Upload is not allowed from this browser. Use the Android app for big files.');
    var up = await fetch(url, { method: 'POST', headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' }, body: file });
    if (!up.ok) throw new Error('Upload failed (' + up.status + ').');
    var info = (await up.json()).file, tries = 0;
    while (info.state === 'PROCESSING' && tries++ < 90) {
      await sleep(2000);
      var g = await fetch(base + '/v1beta/' + info.name, { headers: { 'x-goog-api-key': key } });
      if (g.ok) info = await g.json();
    }
    if (info.state === 'FAILED') throw new Error('This file could not be processed.');
    return info.uri;
  }

  // ---------- prompt ----------
  function systemPrompt() {
    var lang = { auto: 'Reply in the language the user writes in (English, Hindi or Marathi; use Latin script when the user does).', en: 'Reply in English.', hi: 'Reply in Hindi.', mr: 'Reply in Marathi.' }[S.prefs.lang] || '';
    var s = 'You are Niki. ' + RULE + '\n\nToday is ' + new Date().toString().slice(0, 21) + '. ' + (S.prefs.name ? 'The user\'s name is ' + S.prefs.name + '. ' : '') + lang +
      '\nFormat answers in Markdown. Write maths in LaTeX with $...$ for inline and $$...$$ for display. Put code in fenced code blocks with the language name. Be direct and correct.';
    if (S.modes.deep) s += '\nDEEP mode: research the question thoroughly, cover the main angles, and give a well organised, detailed answer.';
    if (S.modes.think) s += '\nTHINK mode: reason step by step and check your result before you give the final answer.';
    if (S.modes.build) s += '\nBUILD mode: produce complete, working files. For a web page give ONE complete HTML file in a single ```html block with CSS and JS inline.';
    return s;
  }
  function visibleText(m) {
    var t = m.text || '';
    (m.att || []).forEach(function (a) { if (a.text) t += '\n\nFile: ' + a.name + '\n```\n' + a.text + '\n```'; else if (!a.data && !a.fileUri) t += '\n[attached: ' + a.name + ']'; });
    return t || ' ';
  }

  // ---------- model plan ----------
  function plan(needMedia) {
    var out = [], seen = {};
    function add(prov, model) {
      var k = prov + '|' + model; if (seen[k]) return; seen[k] = 1;
      if (prov === 'deepseek' && !hasKey('deepseek')) { if (hasKey('openrouter')) add2('openrouter', OR_FREE_DS); return; }
      if (hasKey(prov)) out.push({ prov: prov, model: model });
    }
    function add2(prov, model) { var k = prov + '|' + model; if (seen[k]) return; seen[k] = 1; if (hasKey(prov)) out.push({ prov: prov, model: model }); }
    var sel = MODELS.filter(function (m) { return m.key === S.prefs.model; })[0];
    if (sel) { if (sel.via && !hasKey(sel.prov)) add2(sel.via, sel.model); else add(sel.prov, sel.model); }
    var heavy = S.modes.build || S.modes.think || S.modes.deep;
    (heavy ? GEM_PRO.concat(GEM_CHAT) : GEM_CHAT).forEach(function (m) { add('gemini', m); });
    if (!needMedia) AUTO_REST.forEach(function (a) { add(a.prov, a.model); });
    if (needMedia) return out.filter(function (a) { return a.prov === 'gemini'; });
    return out;
  }

  // ---------- network ----------
  async function httpErr(res) {
    var m = '';
    try { var j = await res.json(); m = (j.error && (j.error.message || j.error)) || j.message || JSON.stringify(j).slice(0, 200); } catch (e) { }
    var e = new Error(typeof m === 'string' ? m : JSON.stringify(m)); e.status = res.status; return e;
  }
  async function* sse(res) {
    var rd = res.body.getReader(), dec = new TextDecoder(), buf = '';
    for (;;) {
      var r = await rd.read(); if (r.done) break;
      buf += dec.decode(r.value, { stream: true });
      var i;
      while ((i = buf.indexOf('\n')) >= 0) {
        var line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        if (line.indexOf('data:') === 0) { var d = line.slice(5).trim(); if (d) yield d; }
      }
    }
    if (buf.indexOf('data:') === 0) { var d2 = buf.slice(5).trim(); if (d2) yield d2; }
  }
  async function viaGemini(model, hist, sys, onDelta, signal) {
    var contents = hist.map(function (m, i) {
      var parts = [];
      if (m.role === 'user' && m.att) m.att.forEach(function (a) {
        if (i !== hist.length - 1) return;
        if (a.fileUri) parts.push({ file_data: { mime_type: a.mime, file_uri: a.fileUri } });
        else if (a.data) parts.push({ inline_data: { mime_type: a.mime, data: a.data } });
      });
      parts.push({ text: visibleText(m) });
      return { role: m.role === 'assistant' ? 'model' : 'user', parts: parts };
    });
    var res = await fetch(PROV.gemini.url + '/models/' + model + ':streamGenerateContent?alt=sse', {
      method: 'POST', signal: signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.keys.gemini.trim() },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: contents })
    });
    if (!res.ok) throw await httpErr(res);
    var all = '';
    for await (var d of sse(res)) {
      var j; try { j = JSON.parse(d); } catch (e) { continue; }
      if (j.error) { var er = new Error(j.error.message || 'Error'); er.status = j.error.code; throw er; }
      var c = j.candidates && j.candidates[0]; if (!c || !c.content || !c.content.parts) continue;
      var chunk = '';
      c.content.parts.forEach(function (p) { if (p.text && !p.thought) chunk += p.text; });
      if (chunk) { all += chunk; onDelta(all); }
    }
    return all;
  }
  async function viaCompat(a, hist, sys, onDelta, signal) {
    var msgs = [{ role: 'system', content: sys }].concat(hist.map(function (m) { return { role: m.role, content: visibleText(m) }; }));
    var headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.keys[a.prov].trim() };
    if (a.prov === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'Niki'; }
    var res = await fetch(PROV[a.prov].url, { method: 'POST', signal: signal, headers: headers, body: JSON.stringify({ model: a.model, messages: msgs, stream: true }) });
    if (!res.ok) throw await httpErr(res);
    var all = '';
    for await (var d of sse(res)) {
      if (d === '[DONE]') break;
      var j; try { j = JSON.parse(d); } catch (e) { continue; }
      if (j.error) { var er = new Error(j.error.message || 'Error'); er.status = j.error.code; throw er; }
      var t = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
      if (t) { all += t; onDelta(all); }
    }
    return all;
  }

  // ---------- sending ----------
  var uiT = 0;
  function setStreaming(on) {
    S.busy = on;
    var b = $('#send'); b.innerHTML = on ? IC.stop : IC.send; b.setAttribute('aria-label', on ? 'Stop' : 'Send');
    updateSend();
  }
  function updateSend() { $('#send').disabled = !S.busy && !$('#input').value.trim() && !S.pending.length || S.pending.some(function (a) { return a.uploading; }); }
  function stopStream() { if (S.abort) S.abort.abort(); }
  function histFor(c, upto) { return c.msgs.slice(0, upto).filter(function (m) { return !m.err && (m.text || (m.att && m.att.length)); }).slice(-30); }

  async function runAnswer(c, userIdx) {
    var node = el('div', { class: 'm a' }), md = el('div', { class: 'md' }); node.appendChild(md);
    var am = { role: 'assistant', text: '', ts: Date.now(), pending: true };
    c.msgs.splice(userIdx + 1); c.msgs.push(am);
    if (S.cur === c) {
      var old = thread.querySelectorAll('.m'); // drop any old answer nodes after the question
      renderThreadKeep(c, userIdx, node);
    }
    var statusEl = el('span', { class: 'dots', html: '<i></i><i></i><i></i>' }), statusTx = el('span', { class: 'status' });
    md.appendChild(statusEl); md.appendChild(statusTx);
    S.stick = true; scrollBottom(true);

    var hist = histFor(c, userIdx + 1);
    var last = hist[hist.length - 1];
    var needMedia = !!(last && last.att && last.att.some(function (a) { return a.data || a.fileUri; }));
    var attempts = plan(needMedia);
    var ctrl = new AbortController(); S.abort = ctrl; setStreaming(true);
    var sys = systemPrompt(), text = '', lastErr = null, done = false;
    function paint(final) {
      var box = renderMd(text, !final); md.innerHTML = ''; md.appendChild(box.childNodes.length ? unwrap(box) : box);
      if (final) typeset(md);
      scrollBottom(false); updateDown();
    }
    function unwrap(box) { var f = document.createDocumentFragment(); while (box.firstChild) f.appendChild(box.firstChild); return f; }
    var lastMath = 0;
    function onDelta(t) {
      text = t;
      if (uiT) return;
      uiT = setTimeout(function () {
        uiT = 0; paint(false);
        var now = Date.now(); if (now - lastMath > 700) { lastMath = now; typeset(md); }
      }, 60);
    }
    if (!attempts.length) {
      lastErr = new Error(needMedia ? 'Photos, PDFs and videos need a Gemini key. Add one in Settings.' : 'Add an AI key in Settings first.');
    }
    for (var i = 0; i < attempts.length && !done; i++) {
      var a = attempts[i];
      try {
        text = '';
        var out = a.prov === 'gemini' ? await viaGemini(a.model, hist, sys, onDelta, ctrl.signal) : await viaCompat(a, hist, sys, onDelta, ctrl.signal);
        text = out; done = true; lastErr = null;
        if (!text.trim()) { done = false; lastErr = new Error('The answer came back empty.'); statusTx.textContent = 'Empty answer, trying another model…'; }
      } catch (e) {
        if (ctrl.signal.aborted) { lastErr = null; done = true; break; }
        lastErr = e;
        if (i < attempts.length - 1) { statusTx.textContent = (e.status === 429 || e.status === 503 ? 'Busy right now, trying another model…' : 'Trying another model…'); await sleep(350); }
      }
    }
    clearTimeout(uiT); uiT = 0; S.abort = null;
    am.pending = false;
    if (ctrl.signal.aborted) { am.text = text; }
    else if (lastErr) {
      var msg = lastErr.message || 'Something went wrong.';
      if (lastErr instanceof TypeError) msg = 'Could not reach the AI service. Check your internet, or the service may block browsers. Gemini, Groq and OpenRouter work in the browser.';
      else if (lastErr.status === 400 || lastErr.status === 401 || lastErr.status === 403) msg += '\n\nCheck the key in Settings.';
      am.text = text || msg; am.err = !text;
    } else am.text = text;
    if (!am.text) { am.text = 'No answer came back. Check your Gemini key in Settings, then try again.'; am.err = true; }
    c.ts = Date.now(); saveChats();
    S.abort = null; setStreaming(false);
    if (S.cur === c) {
      if (am.text) { md.innerHTML = ''; var fin = renderMd(am.text, false); md.appendChild(unwrap(fin)); typeset(md); node.classList.toggle('err', !!am.err); node.setAttribute('data-i', String(c.msgs.indexOf(am))); if (!am.err) node.appendChild(actions()); else node.appendChild(actions()); }
      else node.remove();
      scrollBottom(false); updateDown();
    }
    renderList();
  }
  function renderThreadKeep(c, userIdx, answerNode) {
    // rebuild up to the question, then the live answer node
    thread.innerHTML = '';
    for (var i = 0; i <= userIdx; i++) thread.appendChild(msgNode(c.msgs[i], i));
    thread.appendChild(answerNode);
  }
  async function send() {
    if (S.busy) { stopStream(); return; }
    var inp = $('#input'), text = inp.value.trim();
    if (!text && !S.pending.length) return;
    if (S.pending.some(function (a) { return a.uploading; })) { toast('Wait until the upload is ready.'); return; }
    if (!anyKey()) { toast('Add an AI key first.'); openSettings(); return; }
    var c = S.cur || newChat();
    var att = S.pending.map(function (a) { return { name: a.name, mime: a.mime, kind: a.kind, thumb: a.thumb, data: a.data, fileUri: a.fileUri, text: a.text }; });
    var um = { role: 'user', text: text, att: att, ts: Date.now() };
    c.msgs.push(um);
    if (c.msgs.length === 1) c.title = (text || (att[0] && att[0].name) || 'New chat').replace(/\s+/g, ' ').slice(0, 48);
    inp.value = ''; autoGrow(); S.pending = []; renderAtt();
    S.cur = c; LS.set('niki.cur', c.id); saveChats(); renderList();
    try { await runAnswer(c, c.msgs.length - 1); } catch (e) { failSafe(c, e); }
  }
  function failSafe(c, e) {
    S.abort = null; setStreaming(false);
    c.msgs = c.msgs.filter(function (m) { return !m.pending; });
    c.msgs.push({ role: 'assistant', text: 'Error: ' + (e && e.message || e), err: true, ts: Date.now() });
    saveChats(); if (S.cur === c) renderThread();
  }
  window.addEventListener('unhandledrejection', function (ev) { toast('Error: ' + ((ev.reason && ev.reason.message) || ev.reason)); });
  window.addEventListener('error', function (ev) { toast('Error: ' + ev.message); });
  async function redo(idx) {
    var c = S.cur; if (!c || S.busy) return;
    var ui = idx - 1; while (ui >= 0 && c.msgs[ui].role !== 'user') ui--;
    if (ui < 0) return;
    try { await runAnswer(c, ui); } catch (e) { failSafe(c, e); }
  }

  // ---------- composer ----------
  var input = $('#input');
  function autoGrow() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px'; setCompH(); }
  function setCompH() { $('#main').style.setProperty('--comp-h', $('#composer').offsetHeight + 'px'); }
  function focusInput() { if (!matchMedia('(pointer:coarse)').matches) input.focus(); }
  input.addEventListener('input', function () { autoGrow(); updateSend(); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); send(); }
  });
  input.addEventListener('paste', function (e) {
    var fs = e.clipboardData && e.clipboardData.files;
    if (fs && fs.length) { e.preventDefault(); addFiles(Array.prototype.slice.call(fs)); }
  });
  $('#send').addEventListener('click', send);
  $('#file').addEventListener('change', function (e) { addFiles(Array.prototype.slice.call(e.target.files)); e.target.value = ''; });
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) { e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files.length) addFiles(Array.prototype.slice.call(e.dataTransfer.files)); });

  function renderModes() {
    var box = $('#modeChips'); box.innerHTML = '';
    [['deep', 'Deep'], ['think', 'Think'], ['build', 'Build']].forEach(function (m) {
      if (S.modes[m[0]]) box.appendChild(el('button', { class: 'mode', text: m[1] + ' ✕', onclick: function () { S.modes[m[0]] = false; renderModes(); } }));
    });
  }
  function renderPlus() {
    var pm = $('#plusMenu'); pm.innerHTML = '';
    pm.appendChild(el('button', { html: IC.clip + '<span>Photos and files</span>', onclick: function () { pm.hidden = true; $('#file').click(); } }));
    [['deep', 'Deep research'], ['think', 'Think'], ['build', 'Build']].forEach(function (m) {
      pm.appendChild(el('button', { class: S.modes[m[0]] ? 'on' : '', html: '<span>' + m[1] + (S.modes[m[0]] ? ' ✓' : '') + '</span>', onclick: function () { S.modes[m[0]] = !S.modes[m[0]]; pm.hidden = true; renderModes(); } }));
    });
  }
  $('#plus').addEventListener('click', function (e) { e.stopPropagation(); var pm = $('#plusMenu'); renderPlus(); pm.hidden = !pm.hidden; });
  document.addEventListener('click', function (e) { var pm = $('#plusMenu'); if (!pm.hidden && !pm.contains(e.target)) pm.hidden = true; });

  // voice input (browser speech recognition)
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition, rec = null;
  if (SR) {
    $('#mic').hidden = false;
    $('#mic').addEventListener('click', function () {
      if (S.listening && rec) { rec.stop(); return; }
      rec = new SR(); rec.interimResults = true; rec.continuous = false;
      rec.lang = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN', auto: 'en-IN' }[S.prefs.lang] || 'en-IN';
      var base = input.value ? input.value.replace(/\s*$/, ' ') : '';
      rec.onresult = function (ev) { var t = ''; for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; input.value = base + t; autoGrow(); updateSend(); };
      rec.onend = function () { S.listening = false; $('#mic').classList.remove('on'); };
      rec.onerror = function (ev) { S.listening = false; $('#mic').classList.remove('on'); if (ev.error === 'not-allowed') toast('Allow the microphone to speak.'); };
      try { rec.start(); S.listening = true; $('#mic').classList.add('on'); } catch (e) { }
    });
  }
  // read aloud
  function speak(node) {
    if (!('speechSynthesis' in window)) { toast('Read aloud is not supported in this browser.'); return; }
    var was = S.speakingNode; speechSynthesis.cancel(); S.speakingNode = null;
    if (was === node) return;
    var clone = node.querySelector('.md').cloneNode(true);
    clone.querySelectorAll('pre,.katex-html,.cb').forEach(function (n) { n.remove(); });
    var t = clone.textContent.replace(/\s+/g, ' ').trim(); if (!t) return;
    var u = new SpeechSynthesisUtterance(t.slice(0, 4000));
    u.lang = /[ऀ-ॿ]/.test(t) ? (S.prefs.lang === 'mr' ? 'mr-IN' : 'hi-IN') : 'en-IN';
    u.onend = function () { S.speakingNode = null; };
    S.speakingNode = node; speechSynthesis.speak(u);
  }

  // thread clicks: message actions and code blocks
  thread.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'copycode') {
      var code = b.closest('.cb').querySelector('code').textContent;
      copyText(code, 'Code copied');
    } else if (act === 'preview') {
      openPreview(b.closest('.cb').querySelector('code').textContent);
    } else {
      var m = b.closest('.m.a'); if (!m) return;
      if (act === 'copy') { var i = +m.getAttribute('data-i'); var msg = S.cur && S.cur.msgs[i]; copyText(msg ? msg.text : m.querySelector('.md').innerText, 'Copied'); }
      if (act === 'speak') speak(m);
      if (act === 'redo') redo(+m.getAttribute('data-i'));
    }
  });
  function copyText(t, ok) {
    function fallback() {
      var ta = el('textarea', { style: 'position:fixed;opacity:0' }); ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(ok); } catch (e) { toast('Could not copy.'); } ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast(ok); }, fallback); else fallback();
  }
  function openPreview(src) {
    $('#pFrame').srcdoc = src; $('#preview').showModal();
  }
  $('#pClose').addEventListener('click', function () { $('#preview').close(); $('#pFrame').srcdoc = ''; });

  // ---------- model sheet ----------
  var pendingModel = 'auto';
  function badge(prov, label, big) { return el('div', { class: 'lg', style: 'background:' + (prov ? PROV[prov].color : '#2e9e6b'), text: label }); }
  function renderModels() {
    var q = $('#mSearch').value.trim().toLowerCase(), box = $('#mlist'); box.innerHTML = '';
    function row(key, prov, label, name, sub, ok, big) {
      var r = el('button', { class: 'mr' + (big ? ' big' : '') + (pendingModel === key ? ' sel' : '') + (ok ? '' : ' lock'), onclick: function () {
        if (!ok) { toast(PROV[prov].name + ' key is missing. Add it in Settings.'); return; }
        pendingModel = key; renderModels();
      } }, [badge(prov, label), el('div', { class: 'tx' }, [el('div', { class: 'nm', text: name }), el('div', { class: 'sub', text: sub })]), el('span', { class: 'rad' })]);
      return r;
    }
    if (!q) {
      box.appendChild(row('auto', null, '✦', 'Auto Mode', 'Niki picks the best model for your task', true, true));
      box.appendChild(el('div', { class: 'or', text: 'or pick your own' }));
    }
    function ready(m) { return hasKey(m.prov) || (m.via && hasKey(m.via)); }
    MODELS.filter(function (m) { return !q || m.name.toLowerCase().indexOf(q) >= 0 || PROV[m.prov].name.toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return (ready(b) ? 1 : 0) - (ready(a) ? 1 : 0); })
      .forEach(function (m) { box.appendChild(row(m.key, m.prov, PROV[m.prov].name.charAt(0), m.name, ready(m) ? PROV[m.prov].name : PROV[m.prov].name + ' · add its key in Settings', ready(m), false)); });
  }
  function updateModelLabel() {
    var m = MODELS.filter(function (x) { return x.key === S.prefs.model; })[0];
    $('#modelLabel').textContent = m ? m.name : 'Auto';
  }
  $('#modelChip').addEventListener('click', function () { pendingModel = S.prefs.model; $('#mSearch').value = ''; renderModels(); $('#models').showModal(); });
  $('#mSearch').addEventListener('input', renderModels);
  $('#mApply').addEventListener('click', function () { S.prefs.model = pendingModel; savePrefs(); updateModelLabel(); $('#models').close(); });
  $('#models').addEventListener('click', function (e) { if (e.target === this) this.close(); });

  // ---------- settings ----------
  function openSettings() {
    var b = $('#sBody'); b.innerHTML = '';
    function field(label, node, note) { return el('div', { class: 'fld' }, [el('label', { text: label }), node, note ? el('small', { text: note }) : null]); }
    var name = el('input', { type: 'text', value: S.prefs.name, placeholder: 'Your name', id: 'sName' });
    var lang = el('select', { id: 'sLang' }, [['auto', 'Same as my message'], ['en', 'English'], ['hi', 'हिन्दी'], ['mr', 'मराठी']].map(function (o) { var op = el('option', { value: o[0], text: o[1] }); if (S.prefs.lang === o[0]) op.selected = true; return op; }));
    var theme = el('select', { id: 'sTheme' }, [['auto', 'Match my device'], ['dark', 'Dark'], ['light', 'Light']].map(function (o) { var op = el('option', { value: o[0], text: o[1] }); if (S.prefs.theme === o[0]) op.selected = true; return op; }));
    b.appendChild(el('div', { class: 'sec', text: 'You' }));
    b.appendChild(field('Name', name)); b.appendChild(field('Reply language', lang)); b.appendChild(field('Theme', theme));
    b.appendChild(el('div', { class: 'sec', text: 'AI keys' }));
    b.appendChild(el('small', { class: 'fld', text: 'Keys are stored only in this browser. They are sent only to the service they belong to. Gemini is needed for photos, PDFs and videos.' }));
    var inputs = {};
    Object.keys(PROV).forEach(function (p) {
      var i = el('input', { type: 'password', value: S.keys[p] || '', placeholder: 'Paste key', autocomplete: 'off', id: 'k_' + p });
      inputs[p] = i;
      b.appendChild(field(PROV[p].name, i, 'Get one at ' + PROV[p].help));
    });
    b.appendChild(el('div', { class: 'sec', text: 'Your data' }));
    var rb = el('div', { class: 'rowb' }, [
      el('button', { class: 'btn', text: 'Export chats', onclick: exportChats }),
      el('button', { class: 'btn', text: 'Import chats', onclick: function () { importIn.click(); } }),
      el('button', { class: 'btn', text: 'Delete all chats', onclick: function () { if (confirmAgain(this)) { S.chats = []; S.cur = null; saveChats(); renderThread(); renderList(); toast('All chats deleted'); } } })
    ]);
    var importIn = el('input', { type: 'file', accept: 'application/json', hidden: 'hidden', onchange: function (e) { importChats(e.target.files[0]); e.target.value = ''; } });
    b.appendChild(rb); b.appendChild(importIn);
    b.appendChild(el('button', { class: 'btn main', text: 'Save', onclick: function () {
      S.prefs.name = name.value.trim(); S.prefs.lang = lang.value; S.prefs.theme = theme.value;
      Object.keys(inputs).forEach(function (p) { var v = inputs[p].value.trim(); if (v) S.keys[p] = v; else delete S.keys[p]; });
      savePrefs(); saveKeys(); applyTheme(); updateModelLabel();
      if (!S.cur || !S.cur.msgs.length) renderThread();
      $('#settings').close(); toast('Saved');
    } }));
    $('#settings').showModal();
  }
  function confirmAgain(btn) {
    if (btn.getAttribute('data-sure')) return true;
    btn.setAttribute('data-sure', '1'); btn.textContent = 'Tap again to delete'; setTimeout(function () { btn.removeAttribute('data-sure'); btn.textContent = 'Delete all chats'; }, 3000); return false;
  }
  function exportChats() {
    var blob = new Blob([JSON.stringify({ app: 'niki-web', chats: S.chats.map(function (c) { return { id: c.id, title: c.title, ts: c.ts, msgs: c.msgs.map(function (m) { return { role: m.role, text: m.text, ts: m.ts, att: (m.att || []).map(function (a) { return { name: a.name, kind: a.kind, mime: a.mime }; }) }; }) }; }) }, null, 2)], { type: 'application/json' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'niki-chats.json' }); document.body.appendChild(a); a.click(); a.remove();
  }
  function importChats(f) {
    if (!f) return;
    f.text().then(function (t) {
      var j = JSON.parse(t), n = 0;
      (j.chats || []).forEach(function (c) { if (c && c.msgs && !S.chats.some(function (x) { return x.id === c.id; })) { S.chats.push({ id: c.id || uid(), title: c.title || 'Chat', ts: c.ts || Date.now(), msgs: c.msgs }); n++; } });
      saveChats(); renderList(); toast(n + ' chats imported');
    }).catch(function () { toast('This file is not a Niki export.'); });
  }
  $('#settingsBtn').addEventListener('click', function () { closeDrawer(); openSettings(); });
  $('#sClose').addEventListener('click', function () { $('#settings').close(); });
  $('#settings').addEventListener('click', function (e) { if (e.target === this) this.close(); });

  // ---------- drawer ----------
  function openDrawer() { document.body.classList.add('drawer'); }
  function closeDrawer() { document.body.classList.remove('drawer'); }
  $('#menuBtn').addEventListener('click', openDrawer);
  $('#scrim').addEventListener('click', closeDrawer);
  $('#newBtn').addEventListener('click', startNew);
  $('#newBtn2').addEventListener('click', startNew);
  $('#search').addEventListener('input', renderList);

  // ---------- start ----------
  async function init() {
    applyTheme();
    await idb.open();
    var saved = await idb.get('chats');
    S.chats = Array.isArray(saved) ? saved : [];
    var curId = LS.get('niki.cur', '');
    S.cur = S.chats.filter(function (c) { return c.id === curId; })[0] || null;
    S.chats.forEach(function (c) { c.msgs.forEach(function (m) { delete m.pending; }); });
    $('#send').innerHTML = IC.send;
    updateModelLabel(); renderModes(); renderList(); renderThread(); setCompH(); updateSend();
    window.addEventListener('resize', setCompH);
    window.__niki = S; // handy for debugging in the console
  }
  init();
})();
