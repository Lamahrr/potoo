const bar = document.createElement('div');
bar.textContent = TEXT.s;
bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:16px;text-align:center;font:800 20px Noto Sans,sans-serif;color:#fff;background:linear-gradient(90deg,#ff0080,#ff8c00,#ff0080);background-size:200% 100%;animation:b 1.2s linear infinite;z-index:8';
const st = document.createElement('style'); st.textContent = '@keyframes b{to{background-position:200% 0}}';
document.head.append(st); document.body.append(bar);
