setTimeout(() => {
  const o = document.createElement('div');
  o.style.cssText = 'position:fixed;inset:0;background:rgb(0 0 0/.55);display:grid;place-items:center;z-index:9;font-family:Noto Sans,sans-serif';
  o.innerHTML = `<div style="width:420px;padding:28px;border-radius:16px;background:linear-gradient(135deg,#fff,#ffe8f0);text-align:center;box-shadow:0 20px 60px rgb(0 0 0/.4)">
    <div style="font-size:54px">🎁</div><div style="font:800 26px Noto Sans,sans-serif;color:#d1004f">${TEXT.h}</div>
    <p style="font-size:16px">${TEXT.p} <b id="cd">10</b> s</p>
    <div style="padding:12px;border-radius:10px;background:#d1004f;color:#fff;font-weight:800;font-size:18px">${TEXT.b}</div></div>`;
  document.body.append(o);
  let n = 10; setInterval(() => { if (n > 1) document.getElementById('cd').textContent = --n; }, 1000);
}, 700);
