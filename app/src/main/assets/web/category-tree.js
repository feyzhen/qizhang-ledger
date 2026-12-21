/* ==========================================================================
   category-tree.js — 两级分类（主分类 / 子分类）与分类管理
   参考 costnote 随手记账：分类管理页、图标库搜索、子类就地增删、分类增改删。
   数据保存在 WebView localStorage（键：qizhang.categoryTree.v2），离线可用。
   ========================================================================== */

/* 模糊匹配：归一化（全角转半角、忽略大小写/空格/标点）后支持子串、按序子序列与少量错字容忍 */
const FuzzyMatch = (() => {
  const STRIP = /[\s\-_·・.,，。、/\\|'"“”‘’()（）[\]【】<>《》+:：;；!?！？]+/g;
  const norm = value => String(value == null ? '' : value).normalize('NFKC').toLowerCase().replace(STRIP, '');
  const tokens = query => String(query == null ? '' : query).normalize('NFKC').toLowerCase()
    .split(/\s+/).map(token => token.replace(STRIP, '')).filter(Boolean);
  // 带阈值剪枝的编辑距离（按码点比较）
  function distance(a, b, max) {
    const s = Array.from(a), t = Array.from(b);
    if (Math.abs(s.length - t.length) > max) return max + 1;
    let prev = new Array(t.length + 1);
    for (let j = 0; j <= t.length; j++) prev[j] = j;
    for (let i = 1; i <= s.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= t.length; j++) {
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        cur[j] = v; if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[t.length];
  }
  function subseq(q, text) {
    let pos = -1, first = -1, last = -1;
    for (const ch of Array.from(q)) {
      const next = text.indexOf(ch, pos + 1);
      if (next < 0) return 0;
      if (first < 0) first = next;
      last = next; pos = next;
    }
    return 58 + Math.round(12 * Array.from(q).length / (last - first + 1));
  }
  // 单个词对单个字段的匹配分：0 为不匹配
  function scoreToken(token, rawField) {
    const text = norm(rawField);
    if (!token || !text) return 0;
    if (text === token) return 100;
    const at = text.indexOf(token);
    if (at === 0) return 92;
    if (at > 0) return Math.max(70, 86 - Math.min(at, 24));
    const qLen = Array.from(token).length;
    if (qLen >= 2 && qLen < text.length) {
      const sub = subseq(token, text);
      if (sub) return sub;
    }
    if (qLen >= 3) {
      const max = qLen >= 6 ? 2 : 1;
      const chars = Array.from(text);
      for (let len = Math.max(1, qLen - max); len <= qLen + max; len++) {
        for (let start = 0; start + len <= chars.length; start++) {
          const d = distance(token, chars.slice(start, start + len).join(''), max);
          if (d <= max) return 46 - d * 9;
        }
      }
    }
    return 0;
  }
  // 查询按空格分词，全部词都命中任一字段才算匹配；返回分数（用于排序）
  function score(query, fields) {
    const list = tokens(query);
    if (!list.length) return 1;
    const arr = Array.isArray(fields) ? fields : [fields];
    let total = 0;
    for (const token of list) {
      let best = 0;
      for (const field of arr) { const s = scoreToken(token, field); if (s > best) best = s; }
      if (!best) return 0;
      total += best;
    }
    return total;
  }
  const test = (query, fields) => score(query, fields) > 0;
  return { norm, tokens, score, test };
})();

const CategoryTree = (() => {
  const KEY = 'qizhang.categoryTree.v2';

  // 图标库：id 为 Font Awesome 6 Solid 图标名，label 为图标下方小字，kw 为中文检索词
  const ICONS = [
    ['utensils', '刀叉', '餐饮 吃饭 美食 刀叉 正餐'],
    ['bowl-food', '面食', '面条 米饭 汤 食堂 早餐 饭'],
    ['burger', '汉堡', '汉堡 快餐 西式'],
    ['pizza-slice', '披萨', '披萨 西餐'],
    ['apple-whole', '苹果', '水果 苹果 生鲜'],
    ['carrot', '蔬菜', '蔬菜 买菜 生鲜'],
    ['cake-candles', '蛋糕', '蛋糕 甜点 生日 烘焙'],
    ['mug-hot', '热饮', '咖啡 热饮 茶 奶茶'],
    ['mug-saucer', '咖啡', '咖啡 茶饮 下午茶 奶茶'],
    ['bottle-water', '瓶装水', '水 饮料 饮用水 矿泉水'],
    ['martini-glass-citrus', '鸡尾酒', '鸡尾酒 酒 饮品 聚会'],
    ['champagne-glasses', '香槟', '庆祝 酒会 喜酒 香槟'],
    ['beer', '啤酒', '啤酒 夜宵 酒'],
    ['basket-shopping', '菜篮', '日用 超市 买菜 百货 生鲜'],
    ['cart-shopping', '购物车', '购物 网购 超市'],
    ['bag-shopping', '购物袋', '购物 服饰 包 网购'],
    ['store', '商店', '商店 便利店 商户 门店'],
    ['shirt', 'T恤', '服饰 衣服 穿搭 鞋帽'],
    ['shoe-prints', '鞋印', '鞋 运动鞋 步行 球鞋'],
    ['gem', '宝石', '饰品 珠宝 美妆 钻石'],
    ['ring', '戒指', '戒指 首饰 结婚 婚戒'],
    ['baby', '婴儿', '母婴 宝宝 育儿 奶粉'],
    ['child', '儿童', '孩子 亲子 儿童'],
    ['paw', '爪印', '宠物 猫 狗 动物'],
    ['dog', '小狗', '宠物 狗 狗狗'],
    ['cat', '小猫', '宠物 猫 猫咪'],
    ['bus', '公交', '公交 地铁 巴士 出行'],
    ['taxi', '出租车', '打车 出租 网约车'],
    ['car', '汽车', '汽车 打车 养车 自驾'],
    ['motorcycle', '摩托', '摩托 电动车 骑车'],
    ['subway', '地铁', '地铁 通勤 轨交'],
    ['train', '火车', '火车 高铁 动车 差旅'],
    ['plane', '飞机', '机票 飞机 旅行 航班'],
    ['ship', '轮船', '轮渡 船 邮轮 旅行'],
    ['gas-pump', '加油', '加油 油费 能源 油站'],
    ['square-parking', '停车', '停车 泊车 车位'],
    ['road', '公路', '过路费 高速 路桥 公路'],
    ['house', '住房', '居住 房租 房贷 住房 住宅'],
    ['building', '楼宇', '物业 写字楼 房贷 大厦'],
    ['bed', '住宿', '住宿 酒店 民宿 房租'],
    ['bolt', '电费', '水电 电费 燃气 生活缴费'],
    ['fire', '燃气', '燃气 取暖 能源 火焰'],
    ['droplet', '水费', '水费 用水 饮水'],
    ['wifi', '宽带', '宽带 网络 网费 无线'],
    ['sim-card', '流量卡', '话费 流量 通讯 电话卡'],
    ['phone', '电话', '通讯 电话 手机'],
    ['envelope', '信件', '邮费 邮件 快递 信封'],
    ['book', '书本', '书籍 学习 阅读 教材'],
    ['graduation-cap', '教育', '教育 学费 培训 考试 学位'],
    ['pen', '文具', '文具 学习 办公 钢笔'],
    ['palette', '美术', '美术 兴趣 爱好 画画'],
    ['music', '音乐', '音乐 演出 娱乐 音符'],
    ['headphones', '耳机', '耳机 数码 娱乐 音乐'],
    ['film', '电影', '电影 观影 娱乐 影片'],
    ['gamepad', '游戏', '游戏 娱乐 手柄'],
    ['tv', '电视', '视频 会员 影音 电视'],
    ['camera', '相机', '摄影 相机 数码 拍照'],
    ['ticket', '门票', '门票 演出 电影 旅行'],
    ['dumbbell', '健身', '运动 健身 球类 哑铃'],
    ['heart-pulse', '体检', '医疗 体检 健康 心率'],
    ['pills', '药丸', '药品 买药 医疗 药丸'],
    ['hospital', '医院', '医院 看病 门诊'],
    ['tooth', '牙科', '牙科 洗牙 口腔 牙齿'],
    ['glasses', '眼镜', '眼镜 视力 配镜'],
    ['umbrella', '雨伞', '雨具 日用 保险 雨伞'],
    ['suitcase', '行李箱', '旅行 出差 行李 行李箱'],
    ['map-location-dot', '地图', '旅行 旅游 景点 出行 位置'],
    ['compass', '指南针', '探索 旅行 兴趣 指南针'],
    ['briefcase', '公文包', '工资 工作 职场 收入 上班'],
    ['laptop', '电脑', '兼职 电脑 数码 副业 笔记本'],
    ['code', '软件', '软件 订阅 数码 开发 编程'],
    ['chart-line', '理财', '理财 收益 基金 股票 投资'],
    ['chart-pie', '统计', '分红 理财 统计 饼图'],
    ['wallet', '钱包', '钱包 工资 收入 零钱'],
    ['piggy-bank', '存钱罐', '存钱 储蓄 理财 收入'],
    ['coins', '硬币', '零钱 补贴 报销 收入'],
    ['money-bill', '现金', '现金 收入 生活费 钞票'],
    ['credit-card', '银行卡', '信用卡 还款 银行卡'],
    ['receipt', '收据', '报销 票据 发票 收入 小票'],
    ['file-invoice', '发票', '报销 账单 发票'],
    ['rotate-left', '退款', '退款 退货 返还 退回'],
    ['wrench', '维修', '维修 维修费 家政 扳手'],
    ['hammer', '锤子', '装修 维修 五金 锤子'],
    ['scissors', '理发', '理发 美发 剪发 剪刀'],
    ['broom', '清洁', '清洁 家政 打扫 扫帚'],
    ['spray-can', '喷雾', '清洁 洗护 日用 喷雾'],
    ['soap', '洗护', '洗护 日用 护肤 肥皂'],
    ['gift', '礼物', '礼物 人情 红包 送礼'],
    ['hand-holding-heart', '关爱', '人情 孝敬 捐赠 关爱'],
    ['hand-holding-dollar', '礼金', '红包 礼金 赡养 份子钱'],
    ['sack-dollar', '奖金', '奖金 红包 收入 钱袋'],
    ['money-bill-transfer', '转账', '转账 汇款 还款'],
    ['arrows-rotate', '订阅', '订阅 续费 循环 周期'],
    ['leaf', '绿植', '健康 绿色 园艺 叶子'],
    ['sun', '户外', '户外 旅游 防晒 太阳'],
    ['person-walking', '步行', '出行 步行 通勤 散步'],
    ['mask-face', '面膜', '美妆 护肤 美容 面膜'],
    ['hand-sparkles', '美甲', '美容 美甲 护肤 美手'],
    ['ellipsis', '其他', '其他 更多 杂项 省略'],
    ['tag', '标签', '自定义 其他 标签'],
    ['drumstick-bite', '鸡腿', '炸鸡 快餐 夜宵 肉类 鸡翅 烤肉'],
    ['fish', '鲜鱼', '海鲜 水产 鱼 烤鱼'],
    ['shrimp', '虾', '海鲜 水产 小龙虾 虾仁'],
    ['ice-cream', '冰淇淋', '甜品 冷饮 雪糕 冰激凌 零食'],
    ['candy-cane', '糖果', '零食 甜食 棒棒糖 糖果'],
    ['cookie', '饼干', '曲奇 零食 甜点 糕点'],
    ['wheat-awn', '麦穗', '面包 主食 粮食 烘焙 面粉'],
    ['cheese', '芝士', '奶酪 西餐 烘焙 披萨'],
    ['hotdog', '热狗', '快餐 小吃 夜宵 烤肠'],
    ['egg', '鸡蛋', '早餐 生鲜 食材 蛋'],
    ['bacon', '培根', '早餐 生鲜 肉类 烤肉'],
    ['glass-water', '水杯', '喝水 饮料 白水 水'],
    ['wine-glass', '红酒', '葡萄酒 酒 聚会 微醺'],
    ['whiskey-glass', '洋酒', '威士忌 酒吧 酒 夜生活'],
    ['jar', '罐子', '罐头 果酱 调料 酱'],
    ['bottle-droplet', '食用油', '调料 油 酱料 粮油'],
    ['boxes-stacked', '囤货', '箱子 搬家 快递 包裹 货物'],
    ['box', '快递盒', '包裹 收纳 盒子 快递'],
    ['gifts', '多礼', '礼物 送礼 人情 礼品'],
    ['crown', '皇冠', '会员 尊享 荣誉 贵宾'],
    ['socks', '袜子', '衣物 服饰 内衣 袜子'],
    ['mitten', '手套', '保暖 秋冬 衣物 手套'],
    ['user-tie', '领带', '正装 商务 职场 西装'],
    ['spray-can-sparkles', '香氛', '香水 清新 家居 香薰'],
    ['toilet-paper', '纸巾', '纸品 日用 囤货 卫生纸'],
    ['shop', '门店', '店铺 商户 购物 小店'],
    ['barcode', '条码', '扫码 收银 商品 超市'],
    ['cart-plus', '加购', '超市 囤货 购物 补货'],
    ['bicycle', '单车', '骑行 共享单车 运动 自行车'],
    ['truck', '货车', '物流 搬家 货运 卡车'],
    ['truck-fast', '快递', '物流 配送 货运 闪送'],
    ['van-shuttle', '包车', '接送 面包车 出行 拼车'],
    ['car-side', '轿车', '租车 汽车 出行 打车'],
    ['traffic-light', '红绿灯', '违章 罚款 交通 扣分'],
    ['bridge', '大桥', '过路费 高速 路桥 桥'],
    ['anchor', '船锚', '码头 轮渡 港口 邮轮'],
    ['rocket', '火箭', '航天 科技 发射 极速'],
    ['helicopter', '直升机', '观光 飞行 出行 航拍'],
    ['couch', '沙发', '家具 客厅 家居 软装'],
    ['chair', '椅子', '家具 办公 家居 座椅'],
    ['shower', '淋浴', '浴室 洗澡 卫浴 热水器'],
    ['bath', '浴缸', '泡澡 洗浴 卫浴 澡堂'],
    ['faucet', '水龙头', '卫浴 水费 维修 五金'],
    ['faucet-drip', '漏水', '水费 维修 水电 滴漏'],
    ['lightbulb', '灯泡', '照明 灯具 电费 灵感'],
    ['fan', '风扇', '家电 空调 降温 电扇'],
    ['plug', '插座', '电器 插头 电费 排插'],
    ['key', '钥匙', '门锁 开锁 配钥匙 租房'],
    ['door-open', '门', '门窗 装修 家居 入户'],
    ['paint-roller', '滚筒刷', '装修 粉刷 家装 墙漆'],
    ['paintbrush', '刷子', '装修 粉刷 手工 油漆'],
    ['house-chimney', '住宅', '房贷 居住 独栋 住房'],
    ['warehouse', '仓库', '仓储 物流 囤货 库房'],
    ['house-medical', '诊所', '医院 医疗 看病 社区'],
    ['tower-broadcast', '信号塔', '话费 通讯 流量 基站'],
    ['satellite-dish', '卫星锅', '宽带 电视 信号 天线'],
    ['mobile-screen-button', '手机', '数码 通讯 换机 智能机'],
    ['mobile-screen', '智能手机', '数码 通讯 手机 平板'],
    ['book-open', '翻书', '学习 阅读 教材 读书 书籍'],
    ['book-open-reader', '阅读', '读书 学习 教育 看书'],
    ['bookmark', '书签', '收藏 阅读 标记 书签'],
    ['pencil', '铅笔', '文具 学习 书写 考试'],
    ['computer', '台式机', '电脑 数码 办公 主机'],
    ['keyboard', '键盘', '外设 数码 办公 键帽'],
    ['computer-mouse', '鼠标', '外设 数码 办公 鼠标'],
    ['microphone', '麦克风', '唱歌 录音 直播 话筒'],
    ['guitar', '吉他', '乐器 音乐 兴趣 弹唱'],
    ['drum', '架子鼓', '乐器 音乐 兴趣 鼓'],
    ['ticket-simple', '票券', '门票 电影 演出 车票'],
    ['masks-theater', '话剧', '戏剧 演出 娱乐 舞台'],
    ['clapperboard', '场记板', '拍摄 视频 电影 片场'],
    ['camera-retro', '胶片机', '摄影 相机 拍照 复古'],
    ['video', '摄像机', '视频 拍摄 记录 录像'],
    ['baseball', '棒球', '运动 球类 健身 棒球'],
    ['basketball', '篮球', '运动 球类 健身 篮球'],
    ['football', '橄榄球', '运动 球类 健身 橄榄球'],
    ['futbol', '足球', '运动 球类 健身 足球'],
    ['volleyball', '排球', '运动 球类 健身 排球'],
    ['table-tennis-paddle-ball', '乒乓球', '运动 球类 乒乓'],
    ['person-swimming', '游泳', '运动 健身 水上 泳池'],
    ['hot-tub-person', '温泉', '泡汤 休闲 度假 汗蒸'],
    ['spa', '水疗', '按摩 美容 养生 足疗'],
    ['mountain-sun', '登山', '户外 露营 旅行 爬山 徒步'],
    ['tent', '帐篷', '露营 户外 旅行 野营'],
    ['binoculars', '望远镜', '观景 演出 户外 演唱会'],
    ['heart', '爱心', '健康 喜欢 情感 心动'],
    ['syringe', '针筒', '打针 疫苗 医疗 注射'],
    ['tablets', '药片', '药品 医疗 处方 吃药'],
    ['capsules', '胶囊', '药品 保健 医疗 保健品'],
    ['bandage', '创可贴', '外伤 急救 医疗 包扎'],
    ['kit-medical', '急救箱', '急救 医疗 药品 应急'],
    ['briefcase-medical', '医疗箱', '急救 体检 医疗 出诊'],
    ['user-doctor', '医生', '看病 门诊 医疗 问诊'],
    ['wheelchair', '轮椅', '康复 医疗 辅助 无障碍'],
    ['bone', '骨头', '骨科 宠物 医疗 骨'],
    ['brain', '大脑', '神经 心理 健康 咨询'],
    ['baby-carriage', '婴儿车', '母婴 宝宝 出行 童车'],
    ['children', '亲子', '儿童 孩子 家庭 遛娃'],
    ['person-dress', '女性', '服饰 家庭 成人 裙子'],
    ['user-group', '群组', '家庭 朋友 社交 聚会'],
    ['people-roof', '一家人', '家庭 亲子 居家 全家'],
    ['handshake', '握手', '合作 商务 人情 协议'],
    ['file-contract', '合同', '签约 保险 协议 租赁'],
    ['file-signature', '签署', '合同 签约 协议 签字'],
    ['stamp', '印章', '公证 合同 政务 盖章'],
    ['scale-balanced', '天平', '法律 律师 维权 诉讼'],
    ['calculator', '计算器', '财务 算账 办公 税务'],
    ['chart-column', '柱状图', '统计 报表 理财 数据'],
    ['chart-area', '面积图', '收益 基金 理财 趋势'],
    ['chart-simple', '图表', '统计 报表 理财 数据'],
    ['arrow-trend-up', '上涨', '收益 基金 股票 涨'],
    ['arrow-trend-down', '下跌', '亏损 基金 股票 跌'],
    ['hand-holding', '补贴', '报销 领取 托手 发放'],
    ['hand-holding-medical', '医保', '报销 医疗 托手 商保'],
    ['money-bill-wave', '钞票', '现金 工资 收入 纸币'],
    ['money-bill-1', '纸币', '现金 收入 零钱 纸币'],
    ['money-bill-trend-up', '涨薪', '收益 理财 收入 加薪'],
    ['money-check', '支票', '工资 报销 收入 支票'],
    ['money-check-dollar', '现金支票', '工资 报销 收入 支票'],
    ['comments-dollar', '咨询费', '兼职 付费 收入 服务费'],
    ['id-card', '证件', '身份证 工本费 政务 证件照'],
    ['shield-halved', '保障', '保险 防护 安全 重疾'],
    ['vault', '保险柜', '存款 储蓄 理财 保管'],
    ['file-invoice-dollar', '账单', '发票 报销 水电 缴费单'],
    ['clipboard-list', '清单', '待办 计划 学习 备忘'],
    ['list-check', '打卡', '清单 习惯 学习 自律'],
    ['bullseye', '靶心', '目标 计划 兴趣 射箭'],
    ['user-graduate', '毕业', '教育 学费 考证 学位服'],
    ['school', '学校', '教育 学费 培训 校园'],
    ['chalkboard-user', '讲堂', '培训 课程 教育 讲座'],
    ['thumbs-up', '点赞', '感谢 社交 娱乐 好评'],
    ['star', '星星', '收藏 会员 兴趣 评分'],
    ['fire-flame-curved', '火苗', '燃气 取暖 能源 火焰'],
    ['dice', '骰子', '桌游 聚会 娱乐 剧本杀'],
    ['ghost', '幽灵', '游戏 万圣 娱乐 密室'],
    ['beer-mug-empty', '啤酒杯', '啤酒 夜宵 聚会 扎啤'],
    ['martini-glass', '马天尼', '鸡尾酒 酒吧 聚会 调酒'],
    ['cubes-stacked', '积木', '玩具 母婴 儿童 益智'],
    ['moon', '月亮', '夜间 熬夜 休息 夜宵'],
    ['cloud-sun', '多云', '天气 户外 出行 晴朗'],
    ['location-dot', '定位', '地点 出行 旅行 打卡'],
    ['paper-plane', '纸飞机', '出行 旅行 发送 出国'],
    ['earth-asia', '亚洲', '出国 环球 旅行 世界'],
    ['passport', '护照', '签证 出国 旅行 证件'],
    ['suitcase-rolling', '拉杆箱', '出差 旅行 行李箱 登机'],
    ['route', '路线', '通勤 自驾 出行 行程'],
    ['signs-post', '路牌', '导航 出行 旅行 指示'],
    ['charging-station', '充电桩', '电动车 充电 电费 新能源'],
    ['oil-can', '机油', '保养 养车 汽车 润滑油'],
    ['car-battery', '电瓶', '汽车 维修 配件 蓄电池'],
    ['shield', '盾牌', '保险 安全 防盗 防护'],
    ['lock', '锁', '门锁 安全 防盗 换锁'],
    ['bell', '铃铛', '提醒 通知 服务 闹钟'],
    ['calendar-days', '日历', '日程 会员 订阅 日期'],
    ['clock', '时钟', '计时 服务 钟点工 时间'],
    ['flag', '旗帜', '目标 旅行 标记 打卡'],
    ['map', '地图', '导航 旅行 出行 路线图'],
    ['hourglass-half', '沙漏', '等待 计时 时间 效率'],
    ['snowflake', '雪花', '冬季 降温 取暖 冰雪'],
    ['bug', '虫子', '除虫 家庭 维修 害虫'],
  ].map(([id, label, kw]) => ({ id, label, kw }));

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
  function iconFields(icon) {
    const words = String(icon.kw || '').split(/\s+/).filter(Boolean);
    return [icon.label, icon.id].concat(words);
  }

  function renderIcons(query) {
    const box = $('ce-icon-grid');
    if (!box || !editor) return;
    const q = String(query || '').trim();
    const terms = FuzzyMatch.tokens(q);
    let items = CategoryTree.ICONS;
    if (terms.length) {
      items = items.map((icon, index) => {
        const s = FuzzyMatch.score(q, iconFields(icon));
        if (!s) return null;
        // 标签命中优先于仅关键词命中，避免同类图标排在前面
        const labelHit = terms.every(token => FuzzyMatch.test(token, [icon.label])) ? 1 : 0;
        return { icon, s, labelHit, index };
      }).filter(Boolean).sort((a, b) => b.s - a.s || b.labelHit - a.labelHit || a.index - b.index).map(item => item.icon);
    }
    const hint = $('ce-icon-hint');
    if (hint) {
      if (!q) hint.textContent = `从图标库选择 · 共 ${items.length} 个图标`;
      else if (!items.length) hint.textContent = '支持子串、简写与少量错字';
      else hint.textContent = `找到 ${items.length} 个图标${items.length < CategoryTree.ICONS.length ? ' · 模糊匹配' : ''}`;
    }
    if (!items.length) {
      box.innerHTML = '<div class="cm-icon-empty">没有匹配的图标，换个关键词或缩短输入试试</div>';
      return;
    }
    box.innerHTML = items.map(icon => `<button aria-label="${esc(icon.label)}，${esc(icon.kw)}" aria-pressed="${icon.id === editor.icon}" class="cm-icon-opt${icon.id === editor.icon ? ' on' : ''}" data-cm-icon="${icon.id}" title="${esc(icon.label)} · ${esc(icon.kw)}" type="button"><i aria-hidden="true" class="fa-solid fa-${icon.id}"></i><span>${esc(icon.label)}</span></button>`).join('');
    box.querySelectorAll('[data-cm-icon]').forEach(button => {
      button.onclick = () => {
        editor.icon = button.dataset.cmIcon;
        // 只切换选中态，不重绘整个网格，保留滚动位置
        box.querySelectorAll('.cm-icon-opt.on').forEach(el => {
          el.classList.remove('on');
          el.setAttribute('aria-pressed', 'false');
        });
        button.classList.add('on');
        button.setAttribute('aria-pressed', 'true');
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
          <input autocomplete="off" id="ce-icon-search" maxlength="20" placeholder="搜索图标，如「咖啡」「mug」" type="search"/>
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
    // 编辑已有分类时把当前图标滚到可视区域，避免 260 个图标里找不到已选项
    if (cat) {
      const current = wrap.querySelector('.cm-icon-opt.on');
      if (current && current.scrollIntoView) requestAnimationFrame(() => current.scrollIntoView({ block: 'center' }));
    }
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
