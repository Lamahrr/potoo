// Which tab the extension sees, and how many clicks reach the panel.
let clicks = 0;
addEventListener('mousedown', () => clicks++);
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => { document.getElementById('tab').textContent = tab?.title ?? ''; });
