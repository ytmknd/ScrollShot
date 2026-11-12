for (const el of document.querySelectorAll('[data-i18n]')) {
  el.textContent = chrome.i18n.getMessage(el.dataset.i18n);
}
document.documentElement.lang = chrome.i18n.getUILanguage();

const btn = document.getElementById('go');
const status = document.getElementById('status');

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'progress') status.textContent = msg.text;
});

btn.addEventListener('click', async () => {
  btn.disabled = true;
  status.textContent = chrome.i18n.getMessage('statusStarting');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const res = await chrome.runtime.sendMessage({ type: 'capture', tabId: tab.id });
  status.textContent = res.ok
    ? chrome.i18n.getMessage('statusSaved', res.filename)
    : chrome.i18n.getMessage('statusError', res.error);
  btn.disabled = false;
});
