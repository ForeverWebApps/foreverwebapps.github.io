// Where the known issues API (bugs-api/, a Cloudflare Worker) lives, and the optional
// Cloudflare Turnstile site key for the bug form's spam check (leave empty to skip it).
window.BUGS_CONFIG = {
  api: 'https://foreverwebapps-bugs.foreverwebapps-bugs.workers.dev',
  turnstileSiteKey: '',
};
// Local testing: bugs/?api=http://localhost:8787 points the page at `wrangler dev`
(function () {
  var p = new URLSearchParams(location.search).get('api');
  if (p && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(p) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    window.BUGS_CONFIG.api = p;
  }
})();
