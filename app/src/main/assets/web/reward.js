/* ==========================================================================
   reward.js — 「我的 → 赞赏与名单」页面交互
   - 打开时展示赞赏码，向下滚动可见公开赞赏名单（数据见 reward-supporters.js）
   - 支持保存赞赏码到相册（原生桥 saveRewardQr），浏览器预览时回退为下载
   ========================================================================== */
const RewardUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeText === 'function'
    ? escapeText(value)
    : String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));
  const LIMITS = { name: 24, note: 80, date: 10, amount: 12, avatar: 120 };
  const AVATAR_PATH = /^reward\/avatar-[A-Za-z0-9._-]+\.(png|jpe?g|webp)$/i;
  let returnFocus = null;

  const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);

  function supporters() {
    const raw = Array.isArray(window.QIZHANG_REWARD_SUPPORTERS) ? window.QIZHANG_REWARD_SUPPORTERS : [];
    const seen = new Set();
    const list = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const name = clean(item.name, LIMITS.name);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      list.push({
        name,
        note: clean(item.note, LIMITS.note),
        date: clean(item.date, LIMITS.date),
        amount: clean(item.amount, LIMITS.amount),
        avatar: AVATAR_PATH.test(String(item.avatar || '').trim()) ? String(item.avatar).trim() : ''
      });
    }
    return list;
  }

  function render() {
    const list = supporters();
    const count = $('reward-count');
    if (count) count.textContent = `${list.length} 位`;
    const box = $('reward-list');
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<div class="reward-empty"><span class="reward-empty-icon" aria-hidden="true"><i class="fa-solid fa-heart"></i></span><b>还没有公开的赞赏名单</b><p>感谢每一份默默的支持，第一位支持的群友会出现在这里。</p></div>';
      return;
    }
    box.innerHTML = list.map(item => {
      const meta = [item.date, item.amount ? `赞赏 ${item.amount}` : ''].filter(Boolean);
      const avatar = item.avatar
        ? `<span class="reward-avatar has-photo" aria-hidden="true"><img alt="" decoding="async" loading="lazy" src="${esc(item.avatar)}"/></span>`
        : `<span class="reward-avatar" aria-hidden="true">${esc(Array.from(item.name)[0] || '心')}</span>`;
      return `<div class="reward-supporter">
        ${avatar}
        <div class="reward-supporter-body">
          <b>${esc(item.name)}</b>
          ${item.note ? `<p>${esc(item.note)}</p>` : ''}
          ${meta.length ? `<small>${esc(meta.join(' · '))}</small>` : ''}
        </div>
        <i class="fa-solid fa-heart reward-supporter-heart" aria-hidden="true"></i>
      </div>`;
    }).join('');
  }

  function open() {
    const page = $('reward-page');
    if (!page) return;
    if (typeof closeSheet === 'function') closeSheet(false);
    returnFocus = document.activeElement;
    render();
    page.hidden = false;
    const scroll = $('reward-scroll');
    if (scroll) scroll.scrollTop = 0;
    const back = $('reward-back');
    if (back) back.focus({ preventScroll: true });
    if (typeof remember === 'function') remember();
  }

  function close() {
    const page = $('reward-page');
    if (!page || page.hidden) return;
    page.hidden = true;
    const back = $('reward-back');
    if (back) back.blur();
    if (returnFocus && typeof returnFocus.focus === 'function') returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    if (typeof remember === 'function') remember();
  }

  function isOpen() {
    const page = $('reward-page');
    return !!page && !page.hidden;
  }

  function saveQr() {
    const button = $('reward-save');
    if (button && button.disabled) return;
    try {
      const bridge = window.LedgerNative;
      if (bridge && bridge.saveRewardQr) {
        if (button) button.disabled = true;
        const result = JSON.parse(bridge.saveRewardQr());
        if (typeof notify === 'function') notify(result.ok ? (result.message || '赞赏码已保存到相册') : (result.error || '保存失败，请重试'));
      } else {
        const link = document.createElement('a');
        link.href = 'reward/reward-qr.png';
        link.download = '柒账-赞赏码.png';
        document.body.appendChild(link);
        link.click();
        link.remove();
        if (typeof notify === 'function') notify('已开始下载赞赏码');
      }
    } catch (_) {
      if (typeof notify === 'function') notify('保存失败，请重试');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function bind() {
    const back = $('reward-back');
    if (back) back.onclick = close;
    const save = $('reward-save');
    if (save) save.onclick = saveQr;
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && isOpen()) {
        event.preventDefault();
        close();
      }
    });
  }

  bind();
  return { open, close, isOpen, render, supporters, saveQr };
})();
window.RewardUI = RewardUI;
