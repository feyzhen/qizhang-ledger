/* ==========================================================================
   category-tree.js — 两级分类（主分类 / 子分类）与分类管理
   参考 costnote 随手记账：分类管理页、图标库搜索、子类就地增删、分类增改删。
   数据保存在 WebView localStorage（键：qizhang.categoryTree.v2），离线可用。
   ========================================================================== */

const CategoryTree = (() => {
  const KEY = 'qizhang.categoryTree.v2';

  // 图标库：id 为 Font Awesome 6 Solid 图标名，kw 为中文检索词
  const ICONS = [
    ['utensils', '餐饮 吃饭 美食 刀叉 正餐'],
    ['bowl-food', '面条 米饭 汤 食堂 早餐'],
    ['burger', '汉堡 快餐 西式'],
    ['pizza-slice', '披萨 西餐'],
    ['apple-whole', '水果 苹果 生鲜'],
    ['carrot', '蔬菜 买菜 生鲜'],
    ['cake-candles', '蛋糕 甜点 生日 烘焙'],
    ['mug-hot', '咖啡 热饮 茶 奶茶'],
    ['mug-saucer', '咖啡 茶饮 下午茶'],
    ['bottle-water', '水 饮料 饮用水'],
    ['martini-glass-citrus', '酒 饮品 聚会'],
    ['champagne-glasses', '庆祝 酒会 喜酒'],
    ['beer', '啤酒 夜宵 酒'],
    ['basket-shopping', '日用 超市 买菜 百货'],
    ['cart-shopping', '购物 网购 超市'],
    ['bag-shopping', '购物 服饰 包 网购'],
    ['store', '商店 便利店 商户'],
    ['shirt', '服饰 衣服 穿搭 鞋帽'],
    ['shoe-prints', '鞋 运动鞋 步行'],
    ['gem', '饰品 珠宝 美妆'],
    ['ring', '戒指 首饰 结婚'],
    ['baby', '母婴 宝宝 育儿 奶粉'],
    ['child', '孩子 亲子 儿童'],
    ['paw', '宠物 猫 狗'],
    ['dog', '宠物 dog 狗'],
    ['cat', '宠物 猫'],
    ['bus', '公交 地铁 巴士 出行'],
    ['taxi', '打车 出租 网约车'],
    ['car', '汽车 加油 养车 自驾'],
    ['motorcycle', '摩托 电动车 骑车'],
    ['subway', '地铁 通勤'],
    ['train', '火车 高铁 差旅'],
    ['plane', '机票 飞机 旅行'],
    ['ship', '轮渡 船 旅行'],
    ['gas-pump', '加油 油费 能源'],
    ['square-parking', '停车 泊车'],
    ['road', '过路费 高速 路桥'],
    ['house', '居住 房租 房贷 住房'],
    ['building', '物业 写字楼 房贷'],
    ['bed', '住宿 酒店 民宿 房租'],
    ['bolt', '水电 电费 燃气 生活缴费'],
    ['fire', '燃气 取暖 能源'],
    ['droplet', '水费 用水 饮水'],
    ['wifi', '宽带 网络 网费'],
    ['sim-card', '话费 流量 通讯'],
    ['phone', '通讯 电话 手机'],
    ['envelope', '邮费 邮件 快递'],
    ['book', '书籍 学习 阅读 教材'],
    ['graduation-cap', '教育 学费 培训 考试'],
    ['pen', '文具 学习 办公'],
    ['palette', '美术 兴趣 爱好 画画'],
    ['music', '音乐 演出 娱乐'],
    ['headphones', '耳机 数码 娱乐'],
    ['film', '电影 观影 娱乐'],
    ['gamepad', '游戏 娱乐 手柄'],
    ['tv', '视频 会员 影音'],
    ['camera', '摄影 相机 数码'],
    ['ticket', '门票 演出 电影 旅行'],
    ['dumbbell', '运动 健身 球类'],
    ['heart-pulse', '医疗 体检 健康'],
    ['pills', '药品 买药 医疗'],
    ['hospital', '医院 看病 门诊'],
    ['tooth', '牙科 洗牙 口腔'],
    ['glasses', '眼镜 视力 配镜'],
    ['umbrella', '雨具 日用 保险'],
    ['suitcase', '旅行 出差 行李'],
    ['map-location-dot', '旅行 旅游 景点 出行'],
    ['compass', '探索 旅行 兴趣'],
    ['briefcase', '工资 工作 职场 收入'],
    ['laptop', '兼职 电脑 数码 副业'],
    ['code', '软件 订阅 数码 开发'],
    ['chart-line', '理财 收益 基金 股票 投资'],
    ['chart-pie', '分红 理财 统计'],
    ['wallet', '钱包 工资 收入 零钱'],
    ['piggy-bank', '存钱 储蓄 理财 收入'],
    ['coins', '零钱 补贴 报销 收入'],
    ['money-bill', '现金 收入 生活费'],
    ['credit-card', '信用卡 还款 银行卡'],
    ['receipt', '报销 票据 发票 收入'],
    ['file-invoice', '报销 账单 发票'],
    ['rotate-left', '退款 退货 返还'],
    ['wrench', '维修 维修费 家政'],
    ['hammer', '装修 维修 五金'],
    ['scissors', '理发 美发 剪发'],
    ['broom', '清洁 家政 打扫'],
    ['spray-can', '清洁 洗护 日用'],
    ['soap', '洗护 日用 护肤'],
    ['gift', '礼物 人情 红包 送礼'],
    ['hand-holding-heart', '人情 孝敬 捐赠'],
    ['hand-holding-dollar', '红包 礼金 赡养'],
    ['sack-dollar', '奖金 红包 收入'],
    ['money-bill-transfer', '转账 汇款 还款'],
    ['arrows-rotate', '订阅 续费 循环'],
    ['leaf', '健康 绿色 园艺'],
    ['sun', '户外 旅游 防晒'],
    ['person-walking', '出行 步行 通勤'],
    ['mask-face', '美妆 护肤 美容'],
    ['hand-sparkles', '美容 美甲 护肤'],
    ['ellipsis', '其他 更多 杂项'],
    ['tag', '自定义 其他 标签']
  ].map(([id, kw]) => ({ id, kw }));

  const ICON_IDS = new Set(ICONS.map(i => i.id));

  // 与插件默认分类对齐的两级目录（子类每类不超过 5 个，正好一行）
  const DEFAULTS = {
    expense: [
      { name: '餐饮', icon: 'utensils', subs: ['三餐', '外卖', '零食', '饮料', '夜宵'] },
      { name: '交通', icon: 'bus', subs: ['公交地铁', '打车', '加油', '停车', '火车'] },
      { name: '购物', icon: 'bag-shopping', subs: ['百货', '服饰', '数码', '美妆', '母婴'] },
      { name: '娱乐', icon: 'gamepad', subs: ['电影', '游戏', '聚会', '会员', '演出'] },
      { name: '居住', icon: 'house', subs: ['房租房贷', '水电燃气', '物业', '家居', '维修'] },
      { name: '医疗', icon: 'plus', subs: ['门诊', '药品', '体检', '牙科', '保健'] },
      { name: '教育', icon: 'graduation-cap', subs: ['书籍', '课程', '培训', '考试', '文具'] },
      { name: '服饰', icon: 'shirt', subs: ['上衣', '鞋帽', '配饰', '箱包'] },
      { name: '日用', icon: 'basket-shopping', subs: ['纸品', '洗护', '清洁', '收纳', '厨房'] },
      { name: '通讯', icon: 'phone', subs: ['话费', '流量', '宽带', '快递'] },
      { name: '人情', icon: 'gift', subs: ['红包礼金', '礼物', '请客', '孝敬'] },
      { name: '其他', icon: 'ellipsis', subs: [] }
    ],
    income: [
      { name: '工资', icon: 'briefcase', subs: ['月薪', '加班费', '补贴'] },
      { name: '奖金', icon: 'trophy', subs: ['年终奖', '绩效', '提成'] },
      { name: '礼物', icon: 'gift', subs: ['红包', '礼金'] },
      { name: '退款', icon: 'rotate-left', subs: ['消费退款', '退货'] },
      { name: '理财收益', icon: 'chart-line', subs: ['利息', '基金', '股票', '分红'] },
      { name: '报销入账', icon: 'file-invoice', subs: ['差旅', '办公', '医疗'] },
      { name: '兼职外快', icon: 'laptop', subs: ['家教', '实习', '接单'] },
      { name: '其他收入', icon: 'ellipsis', subs: [] }
    ]
  };

  let data = null;

  const clone = value => JSON.parse(JSON.stringify(value));

  function normalize(tree) {
    const out = { expense: [], income: [] };
    for (const type of ['expense', 'income']) {
      const list = tree && Array.isArray(tree[type]) ? tree[type] : DEFAULTS[type];
      for (const item of list) {
        if (!item || typeof item.name !== 'string') continue;
        const name = item.name.trim().slice(0, 10);
        if (!name || out[type].some(c => c.name === name)) continue;
        const icon = ICON_IDS.has(item.icon) ? item.icon : 'tag';
        const subs = [];
        for (const raw of (Array.isArray(item.subs) ? item.subs : [])) {
          const sub = String(raw == null ? '' : raw).trim().slice(0, 12);
          if (sub && !subs.includes(sub) && subs.length < 40) subs.push(sub);
        }
        out[type].push({ name, icon, subs });
      }
      if (!out[type].length) out[type] = clone(DEFAULTS[type]);
    }
    return out;
  }

  function load() {
    if (data) return data;
    let stored = null;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) stored = JSON.parse(raw);
    } catch (_) { stored = null; }
    data = normalize(stored || DEFAULTS);
    if (!stored) persist(); else syncNative();
    return data;
  }

  // 同步一份给原生端：支付成功后的悬浮确认卡片用同一套两级分类
  function syncNative() {
    try {
      const bridge = window.LedgerNative;
      if (bridge && bridge.saveCategoryTree && data) bridge.saveCategoryTree(JSON.stringify(data));
    } catch (_) { /* 原生侧不可用时忽略 */ }
  }

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { /* 存储不可用时仅保留本次会话 */ }
    syncNative();
  }

  const typeOf = type => (type === 'income' ? 'income' : 'expense');

  function list(type) { return load()[typeOf(type)]; }
  function find(type, name) { return list(type).find(c => c.name === name) || null; }

  // 把柒账原生的自定义分类并入目录
  function mergeNative(custom) {
    if (!custom) return;
    const d = load();
    let changed = false;
    for (const type of ['expense', 'income']) {
      for (const raw of (custom[type] || [])) {
        const name = String(raw || '').trim().slice(0, 10);
        if (!name || d[type].some(c => c.name === name)) continue;
        d[type].push({ name, icon: 'tag', subs: [] });
        changed = true;
      }
    }
    if (changed) persist();
  }

  function addCategory(type, name, icon) {
    const t = typeOf(type);
    name = String(name || '').trim();
    if (!name) return { ok: false, error: '请输入分类名称' };
    if (name.length > 10) return { ok: false, error: '分类名称最多 10 个字' };
    const d = load();
    if (d[t].some(c => c.name === name)) return { ok: false, error: '分类已存在' };
    d[t].push({ name, icon: ICON_IDS.has(icon) ? icon : 'tag', subs: [] });
    persist();
    return { ok: true, name };
  }

  function updateCategory(type, oldName, patch) {
    const d = load();
    const t = typeOf(type);
    const cat = d[t].find(c => c.name === oldName);
    if (!cat) return { ok: false, error: '分类不存在' };
    const name = String((patch && patch.name) != null ? patch.name : cat.name).trim();
    if (!name) return { ok: false, error: '请输入分类名称' };
    if (name.length > 10) return { ok: false, error: '分类名称最多 10 个字' };
    if (name !== oldName && d[t].some(c => c.name === name)) return { ok: false, error: '分类已存在' };
    cat.name = name;
    if (patch && ICON_IDS.has(patch.icon)) cat.icon = patch.icon;
    persist();
    return { ok: true, name };
  }

  function deleteCategory(type, name) {
    const d = load();
    const t = typeOf(type);
    const index = d[t].findIndex(c => c.name === name);
    if (index < 0) return { ok: false, error: '分类不存在' };
    if (d[t].length <= 1) return { ok: false, error: '至少保留一个分类' };
    d[t].splice(index, 1);
    persist();
    return { ok: true };
  }

  function addSub(type, category, rawSub) {
    const d = load();
    const t = typeOf(type);
    const cat = d[t].find(c => c.name === category);
    if (!cat) return { ok: false, error: '分类不存在' };
    const sub = String(rawSub || '').trim();
    if (!sub) return { ok: false, error: '请输入子类名称' };
    if (sub.length > 12) return { ok: false, error: '子类名称最多 12 个字' };
    if (cat.subs.includes(sub)) return { ok: false, error: '已经有这个子类' };
    if (cat.subs.length >= 40) return { ok: false, error: '子类数量已达上限' };
    cat.subs.push(sub);
    persist();
    return { ok: true, sub };
  }

  function removeSub(type, category, sub) {
    const d = load();
    const t = typeOf(type);
    const cat = d[t].find(c => c.name === category);
    if (!cat) return { ok: false, error: '分类不存在' };
    const index = cat.subs.indexOf(sub);
    if (index < 0) return { ok: false, error: '子类不存在' };
    cat.subs.splice(index, 1);
    persist();
    return { ok: true };
  }

  // 账本与统计里用「主分类 / 子类」的组合名保存，这里取回主分类对应图标
  function iconFor(value) {
    const main = String(value || '').trim().split(/\s*[/／·]\s*/)[0];
    if (!main) return '';
    const d = load();
    for (const type of ['expense', 'income']) {
      const cat = d[type].find(c => c.name === main);
      if (cat) return cat.icon;
    }
    return '';
  }

  return { load, list, find, mergeNative, addCategory, updateCategory, deleteCategory, addSub, removeSub, iconFor, persist, ICONS };
})();

/* --------------------------------------------------------------------------
   分类管理界面（覆盖在 #manual 内部，样式见 theme-klein.css 第 3 节）
   -------------------------------------------------------------------------- */
const CategoryUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeText === 'function' ? escapeText(value) : String(value == null ? '' : value));
  let type = 'expense';
  let collapsed = new Set();
  let editor = null;
  let menu = null;
  let standalone = false;
  let standaloneClose = null;

  const root = () => $('category-manager');

  function refreshManual() {
    try {
      if (typeof drawCategories === 'function') drawCategories();
      if (typeof remember === 'function') remember();
    } catch (_) { /* ignore */ }
  }

  function open(startType, options) {
    type = startType === 'income' ? 'income' : 'expense';
    collapsed = new Set();
    standalone = !!(options && options.fromSettings);
    standaloneClose = options && typeof options.onClose === 'function' ? options.onClose : null;
    closeOverlays();
    updateSeg();
    render();
    root().hidden = false;
  }

  function close() {
    closeOverlays();
    root().hidden = true;
    if (standalone) {
      standalone = false;
      const callback = standaloneClose;
      standaloneClose = null;
      if (callback) callback();
    }
  }

  function updateSeg() {
    document.querySelectorAll('#cm-type button').forEach(button => {
      const active = button.dataset.cmType === type;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function render() {
    updateSeg();
    const list = CategoryTree.list(type);
    const box = $('cm-list');
    if (!list.length) {
      box.innerHTML = '<div class="cm-empty">还没有分类，点右上角 ＋ 新建一个</div>';
      return;
    }
    box.innerHTML = list.map(cat => {
      const subs = cat.subs || [];
      const open = !collapsed.has(cat.name);
      const chips = subs.length
        ? subs.map(sub => `<span class="cm-chip"><span>${esc(sub)}</span><button aria-label="删除子类 ${esc(sub)}" data-cm-cat="${esc(cat.name)}" data-cm-delsub="${esc(sub)}" type="button"><i aria-hidden="true" class="fa-solid fa-xmark"></i></button></span>`).join('')
        : '<span class="cm-chip-empty">还没有子类</span>';
      return `<div class="cm-group${open ? '' : ' collapsed'}" data-cm-group="${esc(cat.name)}">
        <div class="cm-row" data-cm-toggle="${esc(cat.name)}" role="button" tabindex="0" aria-expanded="${open}">
          <span class="cm-dot ${type}"><i aria-hidden="true" class="fa-solid fa-${cat.icon}"></i></span>
          <span class="cm-name">${esc(cat.name)}</span>
          <span class="cm-count">${subs.length} 个子类</span>
          <button aria-label="管理 ${esc(cat.name)}" class="cm-more" data-cm-menu="${esc(cat.name)}" type="button"><i aria-hidden="true" class="fa-solid fa-ellipsis"></i></button>
        </div>
        <div class="cm-subs">
          <div class="cm-chips">${chips}</div>
          <div class="cm-addsub">
            <input aria-label="添加到 ${esc(cat.name)} 的子类名称" maxlength="12" placeholder="添加子类，如「早餐」" type="text"/>
            <button data-cm-addsub="${esc(cat.name)}" type="button">添加</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  function closeOverlays() {
    const modal = $('cm-modal');
    if (modal) modal.remove();
    const editorBox = $('cm-editor');
    if (editorBox) editorBox.remove();
    menu = null;
    editor = null;
  }

  function toast(text) {
    if (typeof notify === 'function') notify(text);
  }

  // 更多操作菜单
  function openMenu(name) {
    const old = $('cm-modal');
    if (old) old.remove();
    menu = name;
    const wrap = document.createElement('div');
    wrap.id = 'cm-modal';
    wrap.className = 'cm-modal';
    wrap.innerHTML = `<div class="cm-scrim"></div>
      <div aria-label="${esc(name)} 操作" class="cm-menu" role="dialog">
        <div class="cm-menu-title">${esc(name)}</div>
        <button class="cm-menu-item" data-cm-act="edit" type="button">编辑分类</button>
        <button class="cm-menu-item danger" data-cm-act="delete" type="button">删除分类</button>
        <button class="cm-menu-item cancel" data-cm-act="cancel" type="button">取消</button>
      </div>`;
    root().appendChild(wrap);
    wrap.querySelector('.cm-scrim').onclick = closeMenu;
    wrap.querySelectorAll('[data-cm-act]').forEach(button => {
      button.onclick = () => {
        const action = button.dataset.cmAct;
        closeMenu();
        if (action === 'edit') openEditor(name);
        else if (action === 'delete') openDelete(name);
      };
    });
  }

  function closeMenu() {
    const modal = $('cm-modal');
    if (modal) modal.remove();
    menu = null;
  }

  // 删除确认框（插件同款居中弹窗）
  function openDelete(name) {
    const old = $('cm-modal');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'cm-modal';
    wrap.className = 'cm-modal';
    wrap.innerHTML = `<div class="cm-scrim"></div>
      <div aria-label="删除分类" class="cm-dialog" role="dialog">
        <b class="cm-dialog-title">删除分类</b>
        <p class="cm-dialog-text">确定删除「${esc(name)}」？已有账单不会受影响，仅从分类列表中移除。</p>
        <div class="cm-dialog-actions">
          <button data-cm-confirm="cancel" type="button">取消</button>
          <button class="danger" data-cm-confirm="delete" type="button">删除</button>
        </div>
      </div>`;
    root().appendChild(wrap);
    wrap.querySelector('.cm-scrim').onclick = closeMenu;
    wrap.querySelector('.cm-dialog').querySelectorAll('[data-cm-confirm]').forEach(button => {
      button.onclick = () => {
        if (button.dataset.cmConfirm === 'delete') {
          const result = CategoryTree.deleteCategory(type, name);
          if (!result.ok) { toast(result.error || '删除失败'); return; }
          toast('已删除');
          if (typeof manualCategory !== 'undefined' && manualType === type && manualCategory === name) {
            manualCategory = '';
            manualSub = '';
          }
          closeMenu();
          render();
          refreshManual();
        } else closeMenu();
      };
    });
  }

  // 图标渲染
  function renderIcons(query) {
    const box = $('ce-icon-grid');
    if (!box || !editor) return;
    const q = String(query || '').trim().toLowerCase();
    const items = CategoryTree.ICONS.filter(icon => !q || icon.id.includes(q) || icon.kw.toLowerCase().includes(q));
    const hint = $('ce-icon-hint');
    if (hint) hint.textContent = q ? `找到 ${items.length} 个图标` : `从图标库选择 · 共 ${items.length} 个图标`;
    if (!items.length) {
      box.innerHTML = '<div class="cm-icon-empty">没有匹配的图标</div>';
      return;
    }
    box.innerHTML = items.map(icon => `<button aria-label="${esc(icon.kw)}" class="cm-icon-opt${icon.id === editor.icon ? ' on' : ''}" data-cm-icon="${icon.id}" title="${esc(icon.kw)}" type="button"><i aria-hidden="true" class="fa-solid fa-${icon.id}"></i></button>`).join('');
    box.querySelectorAll('[data-cm-icon]').forEach(button => {
      button.onclick = () => {
        editor.icon = button.dataset.cmIcon;
        const input = $('ce-icon-search');
        renderIcons(input ? input.value : '');
      };
    });
  }

  // 新建 / 编辑分类面板
  function openEditor(name) {
    const old = $('cm-editor');
    if (old) old.remove();
    const cat = name ? CategoryTree.find(type, name) : null;
    if (name && !cat) { toast('分类不存在'); return; }
    editor = { original: cat ? cat.name : null, icon: cat ? cat.icon : 'tag' };
    const wrap = document.createElement('div');
    wrap.id = 'cm-editor';
    wrap.className = 'cm-editor';
    wrap.innerHTML = `<div class="cm-scrim"></div>
      <div aria-label="${cat ? '编辑分类' : '新建分类'}" class="cm-editor-panel" role="dialog">
        <div class="cm-editor-head">
          <button id="ce-cancel" type="button">取消</button>
          <b>${cat ? '编辑分类' : '新建分类'}</b>
          <button class="primary" id="ce-save" type="button">保存</button>
        </div>
        <label class="cm-field" for="ce-name"><span>分类名称</span>
          <input autocomplete="off" id="ce-name" maxlength="10" placeholder="${cat ? '分类名称' : '如：咖啡'}" type="text" value="${cat ? esc(cat.name) : ''}"/>
        </label>
        <div class="cm-icon-head"><span>选择图标</span><small>${type === 'income' ? '收入分类' : '支出分类'}</small></div>
        <label class="cm-search" for="ce-icon-search"><i aria-hidden="true" class="fa-solid fa-magnifying-glass"></i>
          <input autocomplete="off" id="ce-icon-search" maxlength="20" placeholder="搜索图标，如「咖啡」" type="search"/>
        </label>
        <div class="cm-icon-grid" id="ce-icon-grid"></div>
        <div class="cm-editor-hint" id="ce-icon-hint"></div>
      </div>`;
    root().appendChild(wrap);
    wrap.querySelector('.cm-scrim').onclick = closeOverlays;
    $('ce-cancel').onclick = closeOverlays;
    $('ce-icon-search').oninput = event => renderIcons(event.target.value);
    $('ce-save').onclick = saveEditor;
    $('ce-name').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); saveEditor(); } });
    renderIcons('');
  }

  function saveEditor() {
    if (!editor) return;
    const nameInput = $('ce-name');
    const name = nameInput ? nameInput.value.trim() : '';
    const result = editor.original
      ? CategoryTree.updateCategory(type, editor.original, { name, icon: editor.icon })
      : CategoryTree.addCategory(type, name, editor.icon);
    if (!result.ok) { toast(result.error || '保存失败'); if (nameInput) nameInput.focus(); return; }
    const savedName = result.name;
    if (typeof manualCategory !== 'undefined') {
      if (editor.original && manualType === type && manualCategory === editor.original) {
        manualCategory = savedName;
      }
    }
    const wasNew = !editor.original;
    closeOverlays();
    render();
    refreshManual();
    toast(wasNew ? '已添加' : '已保存');
  }

  function bind() {
    const back = $('cm-back');
    if (!back) return;
    back.onclick = close;
    $('cm-add').onclick = () => openEditor(null);
    document.querySelectorAll('#cm-type button').forEach(button => {
      button.onclick = () => {
        type = button.dataset.cmType === 'income' ? 'income' : 'expense';
        collapsed = new Set();
        render();
      };
    });
    $('cm-list').addEventListener('click', event => {
      const more = event.target.closest('[data-cm-menu]');
      if (more) { event.stopPropagation(); openMenu(more.dataset.cmMenu); return; }
      const del = event.target.closest('[data-cm-delsub]');
      if (del) {
        const cat = del.dataset.cmCat, sub = del.dataset.cmDelsub;
        const result = CategoryTree.removeSub(type, cat, sub);
        if (!result.ok) { toast(result.error || '删除失败'); return; }
        if (typeof manualSub !== 'undefined' && manualType === type && manualCategory === cat && manualSub === sub) manualSub = '';
        render();
        refreshManual();
        return;
      }
      const add = event.target.closest('[data-cm-addsub]');
      if (add) {
        const cat = add.dataset.cmAddsub;
        const input = add.parentElement.querySelector('input');
        const result = CategoryTree.addSub(type, cat, input ? input.value : '');
        if (!result.ok) { toast(result.error || '添加失败'); if (input) input.focus(); return; }
        render();
        refreshManual();
        const next = document.querySelector(`[data-cm-addsub="${CSS.escape(cat)}"]`);
        const nextInput = next && next.parentElement.querySelector('input');
        if (nextInput) nextInput.focus();
        return;
      }
      const toggle = event.target.closest('[data-cm-toggle]');
      if (toggle) {
        const name = toggle.dataset.cmToggle;
        if (collapsed.has(name)) collapsed.delete(name); else collapsed.add(name);
        render();
      }
    });
    $('cm-list').addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      const input = event.target.closest('.cm-addsub input');
      if (!input) return;
      event.preventDefault();
      const button = input.parentElement.querySelector('[data-cm-addsub]');
      if (button) button.click();
    });
  }

  bind();

  return { open, close, render, isOpen: () => root() && !root().hidden };
})();

function openCategoryManager(type) {
  CategoryUI.open(type);
}
