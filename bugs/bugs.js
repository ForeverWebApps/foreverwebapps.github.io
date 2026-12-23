// Public known issues board: lists approved issues, runs the "Is it fixed?" poll, and sends bug reports
// to the pending queue. Talks to the API in ../bugs-api (see config.js).
(function () {
  'use strict';
  var API = window.BUGS_CONFIG.api.replace(/\/$/, '');

  var GAMES = { s1f: 'Sonic 1 Forever', s2a: 'Sonic 2 Absolute', both: 'Both games' };
  var STATUSES = [
    ['open', 'Open'],
    ['investigating', 'Investigating'],
    ['fix-testing', 'Fix testing'],
    ['fixed', 'Fixed'],
    ['wontfix', "Won't fix"],
  ];
  var STATUS_LABEL = {};
  STATUSES.forEach(function (s) { STATUS_LABEL[s[0]] = s[1]; });
  var SOURCE_LABEL = { github: 'GitHub Issues', reddit: 'Reddit', site: 'Site' };

  var issues = [];
  var filter = { game: 'all', status: 'all' };

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  // A random ID kept on this device, so each device gets one vote per issue (and can change it)
  function deviceId() {
    var id = null;
    try { id = localStorage.getItem('bugsDevice'); } catch (e) {}
    if (!id) {
      var bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      id = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      try { localStorage.setItem('bugsDevice', id); } catch (e) {}
    }
    return id;
  }
  var myVotes = {};
  try { myVotes = JSON.parse(localStorage.getItem('bugsVotes') || '{}') || {}; } catch (e) {}
  function saveVotes() { try { localStorage.setItem('bugsVotes', JSON.stringify(myVotes)); } catch (e) {} }

  function api(path, body) {
    return fetch(API + path, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : {}).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
    });
  }

  function reporterText(r) {
    var name = (r.name || '').trim();
    if (r.source === 'github' && name) return '@' + name;
    if (r.source === 'reddit' && name) return 'u/' + name;
    return name || (r.source === 'site' ? 'Anonymous' : 'someone');
  }

  function reportersLine(list) {
    if (!list || !list.length) return null;
    var span = el('span', { class: 'reporters' }, ['Reported by ']);
    list.forEach(function (r, i) {
      if (i) span.appendChild(document.createTextNode(i === list.length - 1 ? ' and ' : ', '));
      var who = reporterText(r);
      var name = r.url ? el('a', { href: r.url, rel: 'nofollow noopener', target: '_blank', text: who }) : el('strong', { text: who });
      span.appendChild(name);
      span.appendChild(document.createTextNode(' via ' + (SOURCE_LABEL[r.source] || 'Site')));
    });
    return span;
  }

  function pollEl(issue) {
    var wrap = el('div', { class: 'poll' }, [el('span', { text: 'Is it fixed for you?' })]);
    function button(kind, label) {
      var count = el('span', { class: 'count', text: String(issue.votes[kind] || 0) });
      var b = el('button', { type: 'button', class: 'vote ' + kind, 'aria-pressed': String(myVotes[issue.id] === kind) }, [label, count]);
      b.addEventListener('click', function () {
        var next = myVotes[issue.id] === kind ? null : kind; // tap again to take the vote back
        wrap.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
        api('/api/vote', { issueId: issue.id, vote: next, device: deviceId() }).then(function (data) {
          issue.votes = data.votes;
          if (next) myVotes[issue.id] = next; else delete myVotes[issue.id];
          saveVotes();
          wrap.replaceWith(pollEl(issue));
        }).catch(function (err) {
          wrap.querySelectorAll('button').forEach(function (x) { x.disabled = false; });
          alert('Your vote could not be saved: ' + err.message);
        });
      });
      return b;
    }
    wrap.appendChild(button('fixed', '👍 Fixed for me'));
    wrap.appendChild(button('broken', '👎 Still broken'));
    return wrap;
  }

  function issueEl(issue) {
    var badges = el('div', { class: 'badges' }, [
      el('span', { class: 'badge', text: GAMES[issue.game] || issue.game }),
      el('span', { class: 'badge status-' + issue.status, text: STATUS_LABEL[issue.status] || issue.status }),
      issue.fixedIn ? el('span', { class: 'badge', text: (issue.status === 'fixed' || issue.status === 'fix-testing' ? 'Fixed in ' : 'Version ') + issue.fixedIn }) : null,
    ]);
    var card = el('article', { class: 'card issue', id: 'issue-' + issue.id }, [
      el('div', { class: 'issue-head' }, [el('h4', { text: issue.title }), badges]),
      issue.summary ? el('p', { text: issue.summary }) : null,
    ]);
    if (issue.device || issue.steps) {
      var dl = el('dl');
      if (issue.device) { dl.appendChild(el('dt', { text: 'Device' })); dl.appendChild(el('dd', { text: issue.device })); }
      if (issue.steps) { dl.appendChild(el('dt', { text: 'Steps' })); dl.appendChild(el('dd', { text: issue.steps })); }
      card.appendChild(el('details', null, [el('summary', { text: 'Details' }), dl]));
    }
    var meta = el('div', { class: 'meta' }, [reportersLine(issue.reporters)]);
    if (/^https:\/\/github\.com\//.test(issue.sourceUrl || '')) {
      meta.appendChild(el('a', { href: issue.sourceUrl, rel: 'noopener', target: '_blank', text: 'View on GitHub' }));
    }
    card.appendChild(meta);
    if (issue.poll) card.appendChild(pollEl(issue));
    return card;
  }

  function chip(label, value, current, count, onPick) {
    var b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(value === current) }, [label]);
    if (count != null) b.appendChild(el('span', { class: 'n', text: String(count) }));
    b.addEventListener('click', function () { onPick(value); });
    return b;
  }

  function matchesGame(issue, game) { return game === 'all' || issue.game === game || issue.game === 'both'; }

  function render() {
    var gf = $('gameFilter'), sf = $('statusFilter');
    gf.innerHTML = ''; sf.innerHTML = '';
    [['all', 'All games'], ['s1f', GAMES.s1f], ['s2a', GAMES.s2a]].forEach(function (g) {
      gf.appendChild(chip(g[1], g[0], filter.game, null, function (v) { filter.game = v; render(); }));
    });
    var inGame = issues.filter(function (i) { return matchesGame(i, filter.game); });
    sf.appendChild(chip('Any status', 'all', filter.status, inGame.length, function (v) { filter.status = v; render(); }));
    STATUSES.forEach(function (s) {
      var n = inGame.filter(function (i) { return i.status === s[0]; }).length;
      if (n || filter.status === s[0]) sf.appendChild(chip(s[1], s[0], filter.status, n, function (v) { filter.status = v; render(); }));
    });

    var board = $('board');
    board.innerHTML = '';
    var shown = inGame.filter(function (i) { return filter.status === 'all' || i.status === filter.status; });
    if (!shown.length) {
      board.appendChild(el('p', { class: 'empty', text: issues.length ? 'No issues match these filters.' : 'No known issues listed yet.' }));
      return;
    }
    STATUSES.forEach(function (s) {
      var group = shown.filter(function (i) { return i.status === s[0]; });
      if (!group.length) return;
      var list = el('div', { class: 'issues' });
      group.forEach(function (i) { list.appendChild(issueEl(i)); });
      board.appendChild(el('div', { class: 'group' }, [
        el('h3', null, [el('span', { class: 'badge status-' + s[0], text: s[1] }), el('span', { class: 'muted small', text: group.length + (group.length === 1 ? ' issue' : ' issues') })]),
        list,
      ]));
    });
  }

  function load() {
    api('/api/issues').then(function (data) {
      issues = data.issues || [];
      render();
      if (location.hash && /^#issue-\d+$/.test(location.hash)) {
        var t = document.querySelector(location.hash);
        if (t) t.scrollIntoView();
      }
    }).catch(function (err) {
      $('board').innerHTML = '';
      $('board').appendChild(el('p', { class: 'error-box', text: 'The issue list could not be loaded (' + err.message + '). Please try again later.' }));
    });
  }

  // Bug report form
  var turnstileId = null;
  function setupTurnstile() {
    var key = window.BUGS_CONFIG.turnstileSiteKey;
    if (!key) return;
    window.onTurnstileLoad = function () {
      turnstileId = window.turnstile.render('#turnstile', { sitekey: key });
    };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit';
    s.async = true;
    document.head.appendChild(s);
  }

  $('reportForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target, status = $('formStatus');
    var desc = form.description.value.trim();
    if (desc.length < 10) {
      status.className = 'form-status bad';
      status.textContent = 'Please describe the problem (at least a sentence).';
      form.description.focus();
      return;
    }
    var token = turnstileId != null && window.turnstile ? window.turnstile.getResponse(turnstileId) : '';
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    status.className = 'form-status';
    status.textContent = 'Sending…';
    api('/api/submit', {
      game: form.game.value, description: desc, device: form.device.value, steps: form.steps.value,
      name: form.name.value, website: form.website.value, turnstileToken: token,
    }).then(function () {
      form.reset();
      status.className = 'form-status ok';
      status.textContent = 'Thanks! Your report was sent. It will appear above once it has been reviewed.';
    }).catch(function (err) {
      status.className = 'form-status bad';
      status.textContent = 'The report could not be sent: ' + err.message;
    }).then(function () {
      btn.disabled = false;
      if (turnstileId != null && window.turnstile) window.turnstile.reset(turnstileId);
    });
  });

  setupTurnstile();
  load();
})();
