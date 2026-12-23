// Admin page for the known issues board: approve, edit, reject or merge pending reports, add issues
// (e.g. from Reddit), and pull new GitHub issues. The admin key is the ADMIN_KEY secret on the Worker;
// it's kept in this browser only, after the first unlock.
(function () {
  'use strict';
  var API = window.BUGS_CONFIG.api.replace(/\/$/, '');
  var GAMES = [['s1f', 'Sonic 1 Forever'], ['s2a', 'Sonic 2 Absolute'], ['both', 'Both games']];
  var STATUSES = [['open', 'Open'], ['investigating', 'Investigating'], ['fix-testing', 'Fix testing'], ['fixed', 'Fixed'], ['wontfix', "Won't fix"]];
  var SOURCES = [['github', 'GitHub Issues'], ['reddit', 'Reddit'], ['site', 'Site']];
  var STATE_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', merged: 'Merged' };

  var key = '';
  try { key = localStorage.getItem('bugsAdminKey') || ''; } catch (e) {}
  var issues = [];
  var show = 'pending';

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else if (k === 'value') e.value = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  function api(method, path, body) {
    return fetch(API + path, {
      method: method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.status === 401) lock('That admin key is not right.');
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
    });
  }

  function status(text, ok) {
    var s = $('adminStatus');
    s.className = 'form-status' + (ok === false ? ' bad' : ok ? ' ok' : '');
    s.textContent = text || '';
  }

  function lock(message) {
    key = '';
    try { localStorage.removeItem('bugsAdminKey'); } catch (e) {}
    $('admin').hidden = true;
    $('login').hidden = false;
    $('loginStatus').textContent = message || '';
  }

  function field(label, input) {
    var id = 'f' + Math.random().toString(36).slice(2);
    input.id = id;
    return el('div', { class: 'field' }, [el('label', { for: id, text: label }), input]);
  }
  function select(options, value) {
    var s = el('select');
    options.forEach(function (o) { s.appendChild(el('option', { value: o[0], text: o[1] })); });
    s.value = value;
    return s;
  }

  function reportersEditor(list) {
    var box = el('div', { class: 'field' }, [el('label', { text: 'Reported by' })]);
    var rows = el('div', { class: 'form', style: 'gap:8px' });
    function addRow(r) {
      var src = select(SOURCES, r.source || 'reddit');
      var name = el('input', { value: r.name || '', placeholder: 'username (no @ or u/)', maxlength: '60' });
      var rm = el('button', { type: 'button', 'aria-label': 'Remove reporter', text: '✕' });
      var row = el('div', { class: 'reporter-row' }, [src, name, rm]);
      row._get = function () { return { source: src.value, name: name.value.trim(), url: src.value === r.source && name.value.trim() === (r.name || '') ? (r.url || '') : (src.value === 'github' && name.value.trim() ? 'https://github.com/' + encodeURIComponent(name.value.trim()) : src.value === 'reddit' && name.value.trim() ? 'https://www.reddit.com/user/' + encodeURIComponent(name.value.trim()) : '') }; };
      rm.addEventListener('click', function () { row.remove(); });
      rows.appendChild(row);
    }
    (list.length ? list : [{ source: 'reddit', name: '' }]).forEach(addRow);
    var add = el('button', { type: 'button', class: 'small-btn', text: '+ Add reporter' });
    add.addEventListener('click', function () { addRow({ source: 'reddit', name: '' }); });
    box.appendChild(rows);
    box.appendChild(add);
    box._get = function () {
      return Array.prototype.map.call(rows.children, function (r) { return r._get(); })
        .filter(function (r) { return r.name || r.source !== 'site'; });
    };
    return box;
  }

  // One editable card per issue (also used, empty, for "Add an issue")
  function editor(issue, isNew) {
    var title = el('input', { value: issue.title || '', maxlength: '160', required: '' });
    var summary = el('textarea', { maxlength: '4000' }); summary.value = issue.summary || '';
    var game = select(GAMES, issue.game || 'both');
    var stat = select(STATUSES, issue.status || 'open');
    var fixedIn = el('input', { value: issue.fixedIn || '', maxlength: '20', placeholder: 'e.g. 1.0.28' });
    var device = el('input', { value: issue.device || '', maxlength: '200' });
    var steps = el('textarea', { maxlength: '4000' }); steps.value = issue.steps || '';
    var note = el('textarea', { maxlength: '2000', placeholder: 'Only visible here' }); note.value = issue.adminNote || '';
    var reporters = reportersEditor(issue.reporters || []);

    function values() {
      return {
        title: title.value, summary: summary.value, game: game.value, status: stat.value, fixedIn: fixedIn.value,
        device: device.value, steps: steps.value, adminNote: note.value, reporters: reporters._get(),
      };
    }
    function save(extra, message) {
      var body = values();
      Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
      var req = isNew ? api('POST', '/api/admin/issues', body) : api('PATCH', '/api/admin/issues/' + issue.id, body);
      return req.then(function () { status(message, true); return load(); }).catch(function (err) { status(err.message, false); });
    }

    var head = el('div', { class: 'issue-head' }, [
      el('h4', { text: isNew ? 'New issue' : '#' + issue.id + ' ' + issue.title }),
      isNew ? null : el('div', { class: 'badges' }, [
        el('span', { class: 'badge' + (issue.state === 'pending' ? ' warn' : issue.state === 'approved' ? ' ok' : ''), text: STATE_LABEL[issue.state] }),
        issue.poll ? el('span', { class: 'badge', text: '👍 ' + issue.votes.fixed + '  👎 ' + issue.votes.broken }) : null,
      ]),
    ]);
    var ref = isNew ? null : el('p', { class: 'ref' }, [
      issue.sourceRef ? issue.sourceRef.replace(/^github:/, '') + ' · ' : '',
      'Received ' + (issue.createdAt || '').slice(0, 10),
      issue.mergedInto ? ' · merged into #' + issue.mergedInto : '',
      issue.sourceUrl ? el('span', null, [' · ', el('a', { href: issue.sourceUrl, target: '_blank', rel: 'noopener', text: 'Open source' })]) : null,
    ]);

    var buttons = el('div', { class: 'buttons' });
    function btn(label, cls, fn) {
      var b = el('button', { type: 'button', class: 'btn ' + cls, text: label });
      b.addEventListener('click', fn);
      buttons.appendChild(b);
    }
    if (isNew) {
      btn('Add and approve', 'primary', function () { save({ state: 'approved' }, 'Added.'); });
      btn('Add as pending', 'secondary', function () { save({ state: 'pending' }, 'Added to the pending queue.'); });
      btn('Cancel', 'secondary', function () { $('addHolder').innerHTML = ''; });
    } else {
      if (issue.state !== 'approved') btn('Approve', 'primary', function () { save({ state: 'approved' }, 'Approved: #' + issue.id + ' is now public.'); });
      btn('Save changes', issue.state === 'approved' ? 'primary' : 'secondary', function () { save({}, 'Saved #' + issue.id + '.'); });
      if (issue.state === 'approved') btn('Hide (back to pending)', 'secondary', function () { save({ state: 'pending' }, '#' + issue.id + ' is hidden again.'); });
      if (issue.state !== 'rejected') btn('Reject', 'danger', function () {
        if (confirm('Reject #' + issue.id + '? It stays hidden (you can bring it back from Rejected).')) save({ state: 'rejected' }, 'Rejected #' + issue.id + '.');
      });
      if (issue.state !== 'merged') btn('Merge into…', 'secondary', function () {
        var target = prompt('Merge #' + issue.id + ' into which issue number? Its reporters are added to that issue.');
        if (!target) return;
        api('PATCH', '/api/admin/issues/' + issue.id, { mergeInto: Number(target) })
          .then(function () { status('Merged #' + issue.id + ' into #' + target + '.', true); return load(); })
          .catch(function (err) { status(err.message, false); });
      });
    }

    return el('article', { class: 'card issue admin-issue state-' + (issue.state || 'new') }, [
      head, ref,
      field('Title', title),
      field('Summary (public)', summary),
      el('div', { class: 'row2' }, [field('Game', game), field('Status', stat), field('Fixed in version', fixedIn)]),
      field('Device / iOS notes (public)', device),
      field('Steps to reproduce (public)', steps),
      reporters,
      field('Private note', note),
      buttons,
    ]);
  }

  function render() {
    var counts = { pending: 0, approved: 0, rejected: 0, merged: 0 };
    issues.forEach(function (i) { counts[i.state]++; });
    var sf = $('stateFilter');
    sf.innerHTML = '';
    ['pending', 'approved', 'rejected', 'merged'].forEach(function (s) {
      var b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(show === s) }, [STATE_LABEL[s], el('span', { class: 'n', text: String(counts[s]) })]);
      b.addEventListener('click', function () { show = s; render(); });
      sf.appendChild(b);
    });
    var list = $('list');
    list.innerHTML = '';
    var shown = issues.filter(function (i) { return i.state === show; });
    if (!shown.length) list.appendChild(el('p', { class: 'empty', text: 'Nothing here.' }));
    shown.forEach(function (i) { list.appendChild(editor(i, false)); });
  }

  function load() {
    return api('GET', '/api/admin/issues').then(function (data) {
      issues = data.issues || [];
      $('login').hidden = true;
      $('admin').hidden = false;
      render();
    });
  }

  $('login').addEventListener('submit', function (e) {
    e.preventDefault();
    key = $('key').value.trim();
    $('loginStatus').textContent = 'Checking…';
    load().then(function () {
      try { localStorage.setItem('bugsAdminKey', key); } catch (err) {}
      $('key').value = '';
      $('loginStatus').textContent = '';
    }).catch(function (err) { $('loginStatus').textContent = err.message; });
  });
  $('logout').addEventListener('click', function () { lock(''); });
  $('sync').addEventListener('click', function () {
    status('Checking GitHub…');
    api('POST', '/api/admin/sync').then(function (r) {
      status(r.added ? r.added + ' new GitHub issue' + (r.added === 1 ? '' : 's') + ' added to Pending.' : 'No new GitHub issues.' + (r.errors.length ? ' (' + r.errors.join('; ') + ')' : ''), true);
      return load();
    }).catch(function (err) { status(err.message, false); });
  });
  $('addBtn').addEventListener('click', function () {
    var holder = $('addHolder');
    holder.innerHTML = '';
    holder.appendChild(editor({ reporters: [{ source: 'reddit', name: '' }] }, true));
    holder.scrollIntoView({ behavior: 'smooth' });
  });

  if (key) load().catch(function (err) { lock(err.message); });
  else lock('');
})();
