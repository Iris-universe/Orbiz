const webview = document.getElementById('webview');
const urlBar = document.getElementById('url-bar');
const backBtn = document.getElementById('back-btn');
const fwdBtn = document.getElementById('fwd-btn');
const goBtn = document.getElementById('go-btn');
const closeBtn = document.getElementById('close-btn');
const opacitySlider = document.getElementById('opacity-slider');

function navigate(url) {
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(url.split('/')[0])) {
      url = 'https://' + url;
    } else {
      url = 'https://www.google.com/search?q=' + encodeURIComponent(url);
    }
  }
  webview.src = url;
  urlBar.value = url;
}

urlBar.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    navigate(urlBar.value.trim());
    urlBar.blur();
  }
  if (e.key === 'Escape') urlBar.blur();
});

goBtn.addEventListener('click', () => navigate(urlBar.value.trim()));
backBtn.addEventListener('click', () => webview.goBack());
fwdBtn.addEventListener('click', () => webview.goForward());
overlay.getOpacity().then((v) => { if (v != null) opacitySlider.value = Math.round(v * 100); });
closeBtn.addEventListener('click', () => overlay.hide());
opacitySlider.addEventListener('input', () => {
  overlay.setOpacity(parseInt(opacitySlider.value, 10) / 100);
});

webview.addEventListener('did-navigate', (e) => {
  urlBar.value = e.url;
  updateNav();
});
webview.addEventListener('did-navigate-in-page', (e) => {
  if (e.isMainFrame) {
    urlBar.value = e.url;
    updateNav();
  }
});
webview.addEventListener('page-title-updated', (e) => {
  document.title = e.title || 'Iris Mini';
});

function updateNav() {
  backBtn.disabled = !webview.canGoBack();
  fwdBtn.disabled = !webview.canGoForward();
}

// receive URLs from IrisBrowser
browserOverlay.onNavigate((url) => navigate(url));

overlay.onShown(async () => {
  const pending = await browserOverlay.getPending();
  if (pending) navigate(pending);
  urlBar.focus();
});
