// Show the Apps Script page (the page's <link rel="canonical">) inside this one, so the address bar keeps the
// short link. Where that can't work, go on to the Apps Script address, keeping whatever followed the short one.
(function () {
  var target = document.querySelector('link[rel="canonical"]').href;
  function leave() { location.replace(target + location.search + location.hash); }

  // Safari (and every iPhone and iPad browser) and Firefox keep the Google sign-in out of frames.
  // A copy of this page inside someone else's frame also just moves on.
  if (window !== window.top || /Apple/.test(navigator.vendor) || /Firefox\//.test(navigator.userAgent)) {
    leave();
    return;
  }

  var frame = document.createElement('iframe');
  frame.title = document.title;
  frame.src = target + (location.search ? location.search + '&' : '?') + 'embed=1';

  // No word from the page (Google's own sign-in refuses frames, or cookies are blocked): open it on its own.
  var timer = setTimeout(leave, 15000);
  window.addEventListener('message', function (e) {
    if (!/^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/.test(e.origin)) return;
    if (!e.data || e.data.from !== 'cse-page') return;
    clearTimeout(timer);
    if (e.data.state !== 'ready') { leave(); return; }
    e.source.postMessage({ from: 'cse-short-link' }, e.origin);
    document.documentElement.classList.add('framed');
  });
  document.body.appendChild(frame);
})();
