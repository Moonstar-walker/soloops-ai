/* =========================================================
   SoloOps AI · 单人公司智能经营操作系统
   前端交互逻辑：多智能体编排演示 + 云端大模型流式生成 + 规则引擎兜底
   ========================================================= */
(function () {
  'use strict';

  /* ---------------- 基础工具 ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const uid = () => 'id' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clip = (s, max) => { s = String(s || ''); return s.length > max ? s.slice(0, max) + '…' : s; };
  const money = (n) => '¥' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const monthKey = (s) => String(s || '').slice(0, 7);
  const nowTimeStr = () => { const d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); };
  const fmtTime = (iso) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };

  function thisMonthDay(offset) {
    const now = new Date();
    const day = Math.max(1, now.getDate() - offset);
    return ymd(new Date(now.getFullYear(), now.getMonth(), day));
  }
  function monthKeyMonthsAgo(n) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  function monthKeyDate(monthsAgo, day) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - monthsAgo); d.setDate(day);
    return ymd(d);
  }

  /* 轻量 Markdown 渲染（先转义，再加结构标签） */
  function renderMd(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    let html = '';
    let inList = false;
    const inline = (s) => esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
    const closeList = () => { if (inList) { html += '</ul>'; inList = false; } };
    lines.forEach((raw) => {
      const line = raw.trim();
      if (!line) { closeList(); return; }
      if (/^#{1,6}\s+/.test(line)) {
        closeList();
        html += '<h4>' + inline(line.replace(/^#{1,6}\s+/, '')) + '</h4>';
        return;
      }
      if (/^[-•*]\s+/.test(line)) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += '<li>' + inline(line.replace(/^[-•*]\s+/, '')) + '</li>';
        return;
      }
      if (/^\d+[.、)]\s*/.test(line)) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += '<li>' + inline(line.replace(/^\d+[.、)]\s*/, '')) + '</li>';
        return;
      }
      closeList();
      html += '<p>' + inline(line) + '</p>';
    });
    closeList();
    return html || '<p></p>';
  }

  /* ---------------- 领域数据 ---------------- */
  const AGENT_ORDER = ['growth', 'service', 'finance', 'legal'];
  const AGENTS = {
    growth: {
      name: '增长官', en: 'Nova', initial: '增', color: 'indigo', role: '内容 · 营销 · 获客',
      desc: '把一句模糊的想法变成选题、文案和可立即执行的获客动作。',
      skills: ['内容选题', '推广文案', '获客计划'],
      cta: '帮我规划本周内容，并写 3 条推广文案'
    },
    service: {
      name: '客服官', en: 'Echo', initial: '客', color: 'teal', role: '客户沟通 · 话术 · 跟进',
      desc: '把客户咨询与投诉变成专业、有温度的回复，并给出跟进节奏。',
      skills: ['回复话术', 'FAQ 整理', '跟进提醒'],
      cta: '准备一份客户常见问题的回复话术'
    },
    finance: {
      name: '财务官', en: 'Ledger', initial: '财', color: 'amber', role: '报价 · 记账 · 现金流',
      desc: '看得懂账本，算得清利润。报价、成本、现金流都可以问它。',
      skills: ['报价建议', '经营快照', '成本核算'],
      cta: '给我做一份本月经营快照，并给三条建议'
    },
    legal: {
      name: '法务官', en: 'Lex', initial: '法', color: 'violet', role: '合同 · 合规 · 知识产权',
      desc: '合同条款、AI 内容标识、数据合规——先把风险讲清楚，再谈合作。',
      skills: ['合同要点', '合规自查', '知识产权'],
      cta: '帮我做一次 AI 内容合规自查'
    }
  };

  const AGENT_SYS = {
    growth: '你是 SoloOps AI 的增长官 Nova，服务一位独立创业者（OPC，一人公司）。请用简洁、专业、可执行的中文输出，使用简短小标题和要点，总字数控制在 320 字以内。不要编造具体客户名、销售数据或案例；需要用户补充的信息请写「需你确认：…」。',
    service: '你是 SoloOps AI 的客服官 Echo，服务一位独立创业者。请用简洁、友善、专业的中文输出，使用简短小标题和要点，总字数控制在 300 字以内。不要编造具体客户信息；需要用户补充的信息请写「需你确认：…」。',
    finance: '你是 SoloOps AI 的财务官 Ledger，服务一位独立创业者。请用简洁、专业的中文输出，使用简短小标题和要点，总字数控制在 320 字以内。涉及金额请基于提供的账本数据计算，不得编造数据；若信息不足，请写「需你确认：…」。本内容为经营辅助，不构成正式财务或投资建议。',
    legal: '你是 SoloOps AI 的法务官 Lex，服务一位独立创业者。请用简洁、专业、审慎的中文输出，使用简短小标题和要点，总字数控制在 320 字以内。不要编造具体法条编号或案例；请提示这是经营辅助、不构成正式法律意见；需要用户补充的信息请写「需你确认：…」。'
  };

  const QUICK_PROMPTS = [
    { icon: '￥', text: '给新客户出一份报价，并准备一份服务合同' },
    { icon: '✎', text: '规划本周内容，写 3 条推广文案' },
    { icon: '◔', text: '做一份本月经营快照，并给我三条建议' },
    { icon: '☎', text: '准备一份客户常见问题的回复话术' },
    { icon: '✓', text: '帮我做一次 AI 内容合规自查' }
  ];

  const CHECKLIST = [
    { id: 'label', text: 'AI 生成的对外内容，已添加「AI 生成」显式标识' },
    { id: 'data', text: '数据与素材来源已获授权，不采集个人隐私数据' },
    { id: 'license', text: '使用的第三方素材 / 组件许可已核查' },
    { id: 'ip', text: '合同中的知识产权归属条款已确认' },
    { id: 'human', text: 'AI 输出经过人工审核后才对外发布' },
    { id: 'log', text: '保留操作日志，可追溯、可回滚' }
  ];

  const KB = [
    {
      tag: '内容标识',
      title: '《人工智能生成合成内容标识办法》要点',
      rows: [
        ['施行时间', '2025 年 9 月 1 日起施行（2025 年 3 月 14 日发布）。'],
        ['显式标识', '在文本、音频、图片、视频、虚拟场景等生成内容或交互界面中添加用户明显可感知的标识；提供下载、复制、导出时，须确保文件含符合要求的显式标识。'],
        ['隐式标识', '在生成合成内容的文件元数据中添加隐式标识，包含内容属性、服务提供者名称或编码、内容编号等制作要素。'],
        ['禁止行为', '任何组织和个人不得恶意删除、篡改、伪造、隐匿标识。'],
        ['你的动作', '对外发布的 AI 文案、图片、视频都应带「AI 生成」标识，并保留生成记录。']
      ],
      source: '依据：国家互联网信息办公室、工业和信息化部、公安部、国家广播电视总局《人工智能生成合成内容标识办法》（中国政府网、中央网信办官网）。'
    },
    {
      tag: '数据与隐私',
      title: '个体创业者的数据合规三原则',
      rows: [
        ['最小必要', '只收集和输入完成任务所必需的数据；不把客户手机号、身份证号、住址等敏感信息喂给模型。'],
        ['授权可撤', '使用用户作品、客户资料前取得授权，并保留用户可查看、可删除的路径。'],
        ['本地优先', '涉及工艺、客户名单等核心经营数据时，优先本地或私有化部署，并保留操作日志。']
      ],
      source: '依据：大赛通知中的「知识产权及数据合规说明书」要求与《个人信息保护法》最小必要原则整理。'
    },
    {
      tag: '知识产权',
      title: 'AI 内容与资产的版权注意点',
      rows: [
        ['原创过程', '保留提示词、生成记录与修改版本，作为原创与在先使用的证据。'],
        ['第三方素材', '字体、图片、音乐、组件须确认许可范围；不使用未授权素材训练或再分发。'],
        ['成果归属', '与服务对象在合同中写清成果知识产权归谁、可否复用案例。'],
        ['生成内容', 'AI 生成内容也可能涉及第三方权利，发布前做相似度与事实核查。']
      ],
      source: '依据：《人工智能生成合成内容标识办法》及公开的 AIGC 版权合规实践整理，非法律意见。'
    },
    {
      tag: '合同与宣传',
      title: '一页看懂轻量服务合同必备条款',
      rows: [
        ['服务范围', '做什么、不做什么、交付形式与时间，避免口头承诺。'],
        ['费用与支付', '总价、分期节点、逾期与退款规则。'],
        ['知识产权', '成果归属、素材授权范围、第三方组件许可。'],
        ['变更与终止', '需求变更如何计价、提前终止的通知期。'],
        ['宣传合规', '不夸大效果、不承诺收益，引用数据须标注来源。']
      ],
      source: '依据：《民法典》合同编一般规则与常见服务合同要素整理，不构成正式法律意见。'
    }
  ];

  const POLICIES = [
    {
      title: '上海「十五五」规划：OPC 的官方定义',
      meta: '上海市人民政府网站 · 2026-04-26 报道',
      body: '规划纲要将「OPC（一人公司）」阐释为：在人工智能赋能下，由个体独立完成产品研发到市场投放全链路闭环的新型创业形态。',
      sourceName: '上海市人民政府',
      url: 'https://www.sh.gov.cn/nw4411/20260426/da8c2c7a2e37425593dce5f975c16d7a.html'
    },
    {
      title: '临港新片区：超级个体 288 行动与「零界魔方」',
      meta: '上海市国资委网站 · 2026-06-03 / 2026-07-20 报道',
      body: '「办公 + 居住」双零租金、「算力 + 语料」双供给；对年销售额首次突破 300 万元、500 万元的团队或公司按 5% 给予最高 50 万元一次性资助；AI 账号订阅费、模型 API 调用费、语料购买费按 10% 给予最高 50 万元补贴。',
      sourceName: '上海市国资委',
      url: 'https://www.gzw.sh.gov.cn/shgzw_zxzx_gqdt/20260603/35819bcf545241868236d24a7e2ce715.html'
    },
    {
      title: '徐汇区：全国首个 OPC 知识产权全链条实操指引',
      meta: '上海市人民政府网站 · 2026-04-26 报道',
      body: '徐汇区发布全国首个聚焦「一人公司」的《OPC 企业知识产权全链条实操指引》，相当于为 OPC 企业配备一位免费的知识产权顾问。',
      sourceName: '上海市人民政府',
      url: 'https://www.sh.gov.cn/nw4411/20260426/da8c2c7a2e37425593dce5f975c16d7a.html'
    },
    {
      title: '徐汇区：打造超级创业社区若干措施',
      meta: '上海市市场监督管理局网站 · 2025-12-23 报道',
      body: '《关于深度应用人工智能 打造超级创业社区的若干措施》提出免费工位、启动资金、算力支持、备案服务等举措，构建支撑「超级个体」创业的完整生态。',
      sourceName: '上海市市场监管局',
      url: 'https://scjgj.sh.gov.cn/603/20251223/2c984a729a0b6239019b49210c135094.html'
    }
  ];

  const COMMUNITIES = ['临港 · 零界魔方', '静安 · 派客家', '杨浦 · 复兴岛', '徐汇 · 模速空间', '闵行 · 虹橙 OPC 社区', '浦东张江 · OPC 生态空间', '徐汇 · 原力社区'];

  const CATS = {
    income: ['项目收入', '订阅收入', '咨询收入', '其他收入'],
    expense: ['模型与云服务', '工具订阅', '外包与协作', '营销投放', '其他支出']
  };

  const STATUS_LABEL = { pending: '待审核', approved: '已采纳', dismissed: '已回滚' };
  const VIEW_META = {
    overview: { title: '经营总览', eyebrow: 'SOLOOPS 工作台' },
    command: { title: '指挥台', eyebrow: 'COMMAND CENTER' },
    agents: { title: '智能体团队', eyebrow: 'AI TEAM' },
    ledger: { title: '经营账本', eyebrow: 'FINANCE' },
    compliance: { title: '合规与政策', eyebrow: 'COMPLIANCE & POLICY' },
    connectors: { title: '应用联动', eyebrow: 'APP BRIDGE' },
    history: { title: '任务记录', eyebrow: 'ACTIVITY LOG' }
  };

  /* ---------------- 本地状态（localStorage） ---------------- */
  const LS_KEY = 'soloops_state_v1';

  function seedLedger() {
    return [
      { id: uid(), type: 'income', amount: 4800, category: '项目收入', note: '品牌设计项目尾款（示例）', date: thisMonthDay(6) },
      { id: uid(), type: 'income', amount: 3200, category: '订阅收入', note: 'AI 内容代运营月费（示例）', date: thisMonthDay(2) },
      { id: uid(), type: 'expense', amount: 299, category: '模型与云服务', note: '模型订阅（示例）', date: thisMonthDay(3) },
      { id: uid(), type: 'expense', amount: 180, category: '工具订阅', note: '云服务与工具（示例）', date: thisMonthDay(5) },
      { id: uid(), type: 'income', amount: 9600, category: '项目收入', note: '官网设计项目（示例）', date: monthKeyDate(1, 16) },
      { id: uid(), type: 'expense', amount: 1650, category: '外包与协作', note: '外包与工具（示例）', date: monthKeyDate(1, 9) },
      { id: uid(), type: 'income', amount: 6800, category: '项目收入', note: '视觉设计方案（示例）', date: monthKeyDate(2, 18) },
      { id: uid(), type: 'expense', amount: 1280, category: '模型与云服务', note: '模型与云服务（示例）', date: monthKeyDate(2, 11) }
    ];
  }

  function defaultState() {
    return { ledger: seedLedger(), tasks: [], checklist: {}, seenHelp: false };
  }

  function normalizeState(s) {
    if (!s || typeof s !== 'object') return defaultState();
    return {
      ledger: Array.isArray(s.ledger) ? s.ledger : seedLedger(),
      tasks: Array.isArray(s.tasks) ? s.tasks : [],
      checklist: (s.checklist && typeof s.checklist === 'object') ? s.checklist : {},
      seenHelp: !!s.seenHelp
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (e) { /* ignore */ }
    return defaultState();
  }
  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  let state = loadState();
  let currentView = 'overview';
  let historyFilter = 'all';
  let ledgerType = 'income';

  /* ---------------- 计算逻辑 ---------------- */
  function computeLedgerStats() {
    const mk = monthKey(ymd(new Date()));
    let income = 0, expense = 0, incomeCount = 0, expenseCount = 0;
    state.ledger.forEach((it) => {
      if (monthKey(it.date) !== mk) return;
      const a = Number(it.amount) || 0;
      if (it.type === 'income') { income += a; incomeCount++; } else { expense += a; expenseCount++; }
    });
    const profit = income - expense;
    const margin = income > 0 ? (profit / income * 100) : 0;
    return { income, expense, profit, margin, incomeCount, expenseCount };
  }

  function approvedResultsCount() {
    let n = 0;
    state.tasks.forEach((t) => (t.results || []).forEach((r) => { if (r.status === 'approved') n++; }));
    return n;
  }

  function agentTaskCount(agentId) {
    let n = 0;
    state.tasks.forEach((t) => (t.results || []).forEach((r) => { if (r.agent === agentId) n++; }));
    return n;
  }

  function computeHealth() {
    const s = computeLedgerStats();
    const approved = approvedResultsCount();
    const totalTasks = state.tasks.length;
    const checks = CHECKLIST.filter((c) => state.checklist[c.id]).length;
    const marginScore = s.margin >= 50 ? 30 : s.margin >= 20 ? 22 : s.margin > 0 ? 14 : 4;
    const actionScore = approved >= 3 ? 25 : approved >= 2 ? 18 : approved >= 1 ? 10 : 0;
    const compScore = Math.round(checks / CHECKLIST.length * 25);
    const dataScore = state.ledger.length >= 4 ? 10 : Math.round(state.ledger.length / 4 * 10);
    const exploreScore = totalTasks > 0 ? 10 : 0;
    const score = Math.min(100, marginScore + actionScore + compScore + dataScore + exploreScore);
    return { score, marginScore, actionScore, compScore, dataScore, exploreScore, approved, checks };
  }

  function deriveTaskStatus(task) {
    const rs = task.results || [];
    if (!rs.length) return 'pending';
    if (rs.every((r) => r.status === 'approved')) return 'approved';
    if (rs.every((r) => r.status === 'dismissed')) return 'dismissed';
    return 'pending';
  }

  /* ---------------- 提示与工具 ---------------- */
  function toast(msg, type) {
    const wrap = $('#toasts');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 280); }, 2600);
  }

  function copyText(text) {
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    };
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => fallback());
    }
    return Promise.resolve(fallback());
  }

  function kpiCard(icon, label, value, sub, cls) {
    return '<div class="kpi ' + (cls || '') + '">' +
      '<div class="kpi-top"><div class="kpi-ico">' + icon + '</div><div class="kpi-label">' + esc(label) + '</div></div>' +
      '<div class="kpi-val">' + esc(value) + '</div>' +
      '<div class="kpi-sub">' + esc(sub || '') + '</div></div>';
  }

  /* ---------------- 总览渲染 ---------------- */
  function renderOverview() {
    const s = computeLedgerStats();
    const h = computeHealth();

    $('#kpiGrid').innerHTML = [
      kpiCard('￥', '本月营收', money(s.income), s.incomeCount + ' 笔入账 · 示例账本', ''),
      kpiCard('↗', '本月净利', money(s.profit), '利润率 ' + s.margin.toFixed(1) + '%', 'mint'),
      kpiCard('✦', 'AI 已办成果', h.approved + ' 项', '已采纳的 AI 生成结果', 'violet'),
      kpiCard('✓', '合规自查', h.checks + ' / ' + CHECKLIST.length, '完成自查提升合规力', 'amber')
    ].join('');

    // AI 员工状态
    $('#ovAgentsCard').innerHTML =
      '<div class="card-head"><h3>AI 员工状态</h3><button class="btn tiny ghost" data-goto="agents" type="button">查看团队</button></div>' +
      '<div class="agent-rows">' + AGENT_ORDER.map((id) => {
        const a = AGENTS[id];
        return '<div class="agent-row">' +
          '<div class="av ' + a.color + '">' + a.initial + '</div>' +
          '<div class="info"><div class="nm">' + a.name + ' ' + a.en + '<small>' + a.role + '</small></div>' +
          '<div class="rl">' + a.desc + '</div></div>' +
          '<div class="stat"><b>' + agentTaskCount(id) + '</b>件任务</div>' +
          '<button class="btn tiny ghost" data-quick="' + esc(a.cta) + '" type="button">派任务</button>' +
          '</div>';
      }).join('') + '</div>';

    // 经营健康度
    const ring = 'conic-gradient(#6366F1 ' + (h.score * 3.6) + 'deg, #EEF0F7 0deg)';
    const bars = [
      { label: '盈利力', v: h.marginScore, max: 30, cls: '' },
      { label: '行动力', v: h.actionScore, max: 25, cls: 'mint' },
      { label: '合规力', v: h.compScore, max: 25, cls: 'teal' },
      { label: '经营完整度', v: h.dataScore + h.exploreScore, max: 20, cls: 'amber' }
    ].map((b) => {
      const pct = Math.round(b.v / b.max * 100);
      return '<div class="hbar ' + b.cls + '"><div class="hbar-top"><span>' + b.label + '</span><span>' + b.v + ' / ' + b.max + '</span></div>' +
        '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct + '%"></div></div></div>';
    }).join('');
    const mood = h.score >= 80 ? '状态很棒' : h.score >= 50 ? '稳步提升' : '刚起步';
    $('#ovHealthCard').innerHTML =
      '<div class="card-head"><h3>OPC 经营健康度</h3><span class="tag mint-soft">' + mood + '</span></div>' +
      '<div class="health-wrap">' +
      '<div class="health-ring" style="background:' + ring + '"><div class="health-inner"><div class="health-score">' + h.score + '<small>满分 100</small></div></div></div>' +
      '<div class="health-bars">' + bars + '</div></div>' +
      '<p class="footnote">健康度由账本、已采纳的 AI 成果与合规自查综合计算，仅作自我管理参考。</p>';

    // 最近任务
    const tasks = state.tasks.slice(0, 4);
    let recentHtml;
    if (!tasks.length) {
      recentHtml = '<div class="card-head"><h3>最近任务</h3></div>' +
        '<div class="empty">还没有任务。去指挥台试试第一条指令吧。<br><button class="btn primary sm" data-goto="command" type="button">去指挥台</button></div>';
    } else {
      recentHtml = '<div class="card-head"><h3>最近任务</h3><button class="btn tiny ghost" data-goto="history" type="button">查看全部</button></div>' +
        '<div class="recent-list">' + tasks.map((t) => {
          return '<div class="recent-item"><div class="ri-main">' +
            '<div class="ri-prompt">' + esc(t.prompt) + '</div>' +
            '<div class="ri-time">' + fmtTime(t.createdAt) + ' · ' + (t.engine === 'cloud' ? '云端 AI' : '本地规则') + '</div></div>' +
            '<span class="status-chip ' + t.status + '">' + (STATUS_LABEL[t.status] || '待审核') + '</span></div>';
        }).join('') + '</div>';
    }
    $('#ovRecentCard').innerHTML = recentHtml;
  }

  /* ---------------- 侧栏 / 视图切换 ---------------- */
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#scrim').classList.remove('show');
  }

  function showView(name) {
    if (!VIEW_META[name]) name = 'overview';
    currentView = name;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    $('#viewTitle').textContent = VIEW_META[name].title;
    $('#viewEyebrow').textContent = VIEW_META[name].eyebrow;
    closeSidebar();
    if (name === 'overview') renderOverview();
    if (name === 'agents') renderAgents();
    if (name === 'ledger') renderLedger();
    if (name === 'compliance') renderCompliance();
    if (name === 'history') renderHistory();
    if (name === 'connectors' && window.SoloOpsExt) window.SoloOpsExt.render();
    window.scrollTo(0, 0);
  }

  function fillCommand(text) {
    showView('command');
    const input = $('#commandInput');
    input.value = text;
    $('#charCount').textContent = input.value.length + ' / 500';
    setTimeout(() => {
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* ignore */ }
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }

  /* ---------------- 智能体团队页 ---------------- */
  function renderAgents() {
    $('#agentsGrid').innerHTML = AGENT_ORDER.map((id) => {
      const a = AGENTS[id];
      return '<div class="card agent-card">' +
        '<div class="agent-card-top"><div class="av ' + a.color + '">' + a.initial + '</div><span class="online"><i></i>在线</span></div>' +
        '<div class="agent-name">' + a.name + ' <span style="font-weight:600;color:#9CA3AF;font-size:12px">' + a.en + '</span></div>' +
        '<div class="agent-role">' + a.role + '</div>' +
        '<p class="agent-desc">' + a.desc + '</p>' +
        '<div class="skill-chips">' + a.skills.map((sk) => '<span class="skill">' + sk + '</span>').join('') + '</div>' +
        '<div class="agent-stats"><b>' + agentTaskCount(id) + '</b> 件任务已办</div>' +
        '<button class="btn ghost sm" data-quick="' + esc(a.cta) + '" type="button">交给 TA 一个任务 →</button>' +
        '</div>';
    }).join('');
  }

  /* ---------------- 指挥台：意图识别与结果生成 ---------------- */
  const INTENTS = [
    { agent: 'finance', title: '报价方案', re: /报价|定价|收费|多少钱|预算/, instruction: '根据用户的业务描述，给出两档服务报价建议（含费用构成与交付边界），并提醒按实际工作量调整。' },
    { agent: 'legal', title: '合同与合规提示', re: /合同|协议|条款|签约|合作意向/, instruction: '列出轻量服务合同应包含的关键条款（约 6 条），并提示签署前需人工核对的事项。' },
    { agent: 'growth', title: '内容与获客方案', re: /内容|文案|推广|营销|获客|选题|小红书|公众号|朋友圈|抖音|宣传|涨粉|私域|引流|品牌/, instruction: '围绕用户目标给出 3 个可执行的内容/获客动作，并写 1 条可直接发布的推广文案（100 字内）。' },
    { agent: 'service', title: '客户回复话术', re: /客服|客户|回复|咨询|投诉|私信|售后|话术|留言/, instruction: '起草一条专业友善的客户回复（150 字内），并补充 2 条跟进要点。' },
    { agent: 'finance', title: '经营财务快照', re: /利润|成本|收入|支出|账|现金流|财务|经营快照|赚/, instruction: '基于提供的账本数据做简短经营快照（收入、支出、净利、利润率），并给 3 条可执行建议。' },
    { agent: 'legal', title: '合规自查建议', re: /合规|隐私|版权|知识产权|风险|法规|标识|侵权|数据安全|自查/, instruction: '针对用户的合规问题给出 3-5 条可执行的自查要点，并注明这不是正式法律意见。' }
  ];

  function analyzeIntent(prompt) {
    const subs = [];
    const used = {};
    INTENTS.forEach((rule) => {
      if (rule.re.test(prompt) && !used[rule.agent] && subs.length < 2) {
        used[rule.agent] = true;
        subs.push({ agent: rule.agent, title: rule.title, instruction: rule.instruction });
      }
    });
    if (!subs.length) {
      subs.push({ agent: 'growth', title: '行动方案', instruction: '把用户的想法拆成 3 条具体可执行的下一步动作，并说明每一步的产出。' });
    }
    return {
      subs,
      label: subs.map((s) => AGENTS[s.agent].name).join('、'),
      planText: '拆解为 ' + subs.length + ' 个子任务：' + subs.map((s) => AGENTS[s.agent].name + '「' + s.title + '」').join('；')
    };
  }

  function ledgerContext() {
    const s = computeLedgerStats();
    return '本月收入 ' + money(s.income) + '（' + s.incomeCount + ' 笔），本月支出 ' + money(s.expense) + '（' + s.expenseCount + ' 笔），净利润 ' + money(s.profit) + '，利润率 ' + s.margin.toFixed(1) + '%。';
  }

  function buildUserPrompt(prompt, r) {
    let s = '用户任务：' + prompt + '\n\n你负责的子任务：' + r.title + '\n具体要求：' + r.instruction + '\n';
    if (r.agent === 'finance') s += '\n【当前账本数据】\n' + ledgerContext() + '\n';
    s += '\n请直接输出可执行结果，使用简短标题和要点；如需用户补充信息，用「需你确认：…」标注。';
    return s;
  }

  function localResult(r, prompt) {
    const s = computeLedgerStats();
    const p = clip(prompt, 34);
    if (r.agent === 'finance') {
      if (/报价/.test(r.title)) {
        return '**报价建议（两档 · 可调整）**\n\n' +
          '- **基础版 ¥1,800 起**：1 项核心交付，2 轮修改，3 个工作日。\n' +
          '- **进阶版 ¥4,800 起**：完整方案 + 2 项延展交付，4 轮修改，7 个工作日。\n\n' +
          '**费用构成**：需求梳理 20% · 方案与制作 50% · 修改交付 30%\n' +
          '**交付边界**：需求冻结后新增项另计；超出约定轮次修改按小时计费。\n' +
          '**付款节点**：50% 预付，50% 验收后 7 日内结清。\n\n' +
          '> 以上为模板区间，请结合你的实际成本与客户预算调整。';
      }
      return '**本月经营快照**\n\n' +
        '- 本月收入：**' + money(s.income) + '**（' + s.incomeCount + ' 笔）\n' +
        '- 本月支出：**' + money(s.expense) + '**（' + s.expenseCount + ' 笔）\n' +
        '- 净利润：**' + money(s.profit) + '**\n' +
        '- 利润率：**' + s.margin.toFixed(1) + '%**\n\n' +
        '**三条建议**\n1. 把收入最稳定的一项服务标准化成「订阅 + 固定交付」，提升可预测性。\n' +
        '2. 检查支出中可复用的工具订阅，避免为低频功能持续付费。\n' +
        '3. 预留约 20% 的现金作为税费与突发支出缓冲。';
    }
    if (r.agent === 'legal') {
      if (/合同/.test(r.title) || /合同|协议|条款/.test(prompt)) {
        return '**轻量服务合同 · 关键条款清单**\n\n' +
          '1. **服务范围与交付物**：写明做什么、不做什么、交付形式与时间。\n' +
          '2. **费用与支付**：总价、分期节点、逾期与退款规则。\n' +
          '3. **知识产权归属**：成果归谁、素材授权范围、第三方组件许可。\n' +
          '4. **保密与数据**：保密义务、数据使用边界与删除机制。\n' +
          '5. **变更与终止**：需求变更如何计价、提前终止的通知期。\n' +
          '6. **违约责任与争议解决**：违约情形与管辖地。\n\n' +
          '**合规提示**\n' +
          '- 对外发布 AI 生成内容需添加显式标识（依《人工智能生成合成内容标识办法》，2025-09-01 施行）。\n' +
          '- 合同签署前请由专业人士复核；本内容为经营辅助，不构成正式法律意见。';
      }
      return '**合规自查要点**\n\n' +
        '1. **内容标识**：对外发布的 AI 生成文本 / 图片 / 视频需添加显著标识。\n' +
        '2. **数据来源**：只使用已授权数据与脱敏样例，不采集个人隐私。\n' +
        '3. **第三方素材**：核查字体、图片、组件许可。\n' +
        '4. **人工审核**：发布前由你对事实与承诺进行审核。\n' +
        '5. **操作留痕**：保留生成记录与版本，便于追溯与回滚。\n' +
        '6. **合同归属**：与客户约定成果知识产权与素材授权范围。\n\n' +
        '> 提示：以上为经营自查清单，不构成正式法律意见。';
    }
    if (r.agent === 'service') {
      return '**客户回复（可直接改写）**\n\n' +
        '您好，感谢您的关注和留言！您提到的需求我已经记录。为了给您更准确的方案，想再确认三点：① 期望的交付时间；② 预算范围；③ 是否需要长期合作。收到后我会在 24 小时内给您一份具体建议，谢谢！\n\n' +
        '**跟进要点**\n- 24 小时内回复，避免客户流失。\n- 把高频问题沉淀为 FAQ，下次直接调用。';
    }
    return '**围绕「' + p + '」的行动建议**\n\n' +
      '1. **聚焦一个场景**：只讲一类客户的一个具体痛点，比罗列功能更有说服力。\n' +
      '2. **本周 3 个动作**\n' +
      '   - 发一篇「痛点 → 方法 → 案例」的干货内容（公众号 / 小红书同步）\n' +
      '   - 用客户最常问的 1 个问题做一条短内容，结尾引导私信\n' +
      '   - 把已有好评整理成一张客户证言卡片\n' +
      '3. **可直接使用的推广文案（示例）**\n' +
      '   > 一个人做公司，最贵的不是工具，是时间。SoloOps AI 把内容、客服、报价、合同串成一条工作流——你下指令，AI 员工执行。你只负责做决定。\n\n' +
      '**需你确认**：目标客户是谁、主要发布平台与频率。';
  }

  /* ---------------- 云端大模型 ---------------- */
  let cloud = null;
  let cloudModels = [];
  let currentModel = null;
  let cloudState = 'checking';
  let running = false;
  let recentRuns = [];

  function cloudReady() { return !!(cloud && currentModel); }

  function setEngineState(st) {
    cloudState = st;
    const pill = $('#enginePill');
    const txt = $('#engineText');
    if (!pill || !txt) return;
    pill.classList.remove('checking', 'ok', 'offline');
    if (st === 'ok') { pill.classList.add('ok'); txt.textContent = 'AI 引擎在线'; }
    else if (st === 'offline') { pill.classList.add('offline'); txt.textContent = '本地规则引擎'; }
    else { pill.classList.add('checking'); txt.textContent = '检测 AI 引擎…'; }
  }

  async function initCloud() {
    setEngineState('checking');
    const sel = $('#modelSelect');
    try {
      if (!window.WorkBuddyCloud || !window.SOLOOPS_CLOUD_CONFIG) throw new Error('missing sdk or config');
      const cfg = window.SOLOOPS_CLOUD_CONFIG;
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey
      });
      const models = await cloud.llm.models.list();
      const usable = (models || []).filter((m) => m && !m.disabled);
      if (!usable.length) throw new Error('no enabled model');
      cloudModels = usable;
      // 按优先级挑选，避开限流较重的免费模型
      const preferIds = ['deepseek-v4-flash', 'fast-model', 'deepseek-v4.1-flash', 'glm-5.3-flash', 'deepseek-v4-pro', 'minimax-m3.1-flash'];
      let preferred = null;
      for (let i = 0; i < preferIds.length; i++) {
        preferred = usable.find((m) => m.id === preferIds[i]);
        if (preferred) break;
      }
      currentModel = (preferred || usable[0]).id;
      sel.innerHTML = usable.map((m) => '<option value="' + esc(m.id) + '">' + esc(m.name || m.id) + '</option>').join('');
      sel.value = currentModel;
      sel.disabled = false;
      setEngineState('ok');
    } catch (err) {
      console.warn('[SoloOps] cloud init failed:', err);
      cloud = null; currentModel = null; cloudModels = [];
      if (sel) { sel.innerHTML = '<option>本地规则引擎</option>'; sel.disabled = true; }
      setEngineState('offline');
    }
  }

  function llmErrorMessage(err) {
    const code = (err && (err.error && err.error.code || err.code)) || '';
    const map = {
      capability_disabled: '云端 AI 未启用，已改用本地规则引擎',
      login_required: '需要登录后使用云端 AI，已改用本地规则引擎',
      model_not_granted: '当前模型未授权，已改用本地规则引擎',
      quota_rate_limited: 'AI 调用较频繁，已改用本地规则引擎，请稍后再试'
    };
    if (map[code]) return map[code];
    if (String(code).indexOf('quota_') === 0) return 'AI 额度不足或限流，已改用本地规则引擎';
    if (String(code).indexOf('gateway_') === 0 || String(code).indexOf('model_') === 0) return '云端 AI 暂不可用，已改用本地规则引擎';
    return '云端 AI 暂不可用，已改用本地规则引擎';
  }

  async function streamLLMWithModel(model, system, user, onDelta) {
    let acc = '';
    for await (const chunk of cloud.llm.chat.completions.create({
      model: model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      stream: true,
      temperature: 0.7
    })) {
      const delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
      if (delta && delta.content) {
        acc += delta.content;
        onDelta(delta.content, acc);
      }
    }
    return acc;
  }

  // 当前模型限流 / 不可用时，自动换一个可用模型再试一次
  async function streamLLMWithFallback(system, user, onDelta) {
    if (!cloudReady()) throw new Error('NO_CLOUD');
    const candidates = [currentModel];
    ['fast-model', 'deepseek-v4.1-flash', 'deepseek-v4-flash', 'glm-5.3-flash'].forEach((id) => {
      if (cloudModels.some((m) => m.id === id) && candidates.indexOf(id) === -1) candidates.push(id);
    });
    let lastErr = null;
    const maxTries = Math.min(candidates.length, 2);
    for (let i = 0; i < maxTries; i++) {
      try {
        onDelta('', '');
        const acc = await streamLLMWithModel(candidates[i], system, user, onDelta);
        if (String(acc || '').trim()) return acc;
        lastErr = new Error('empty response');
      } catch (err) {
        lastErr = err;
        const code = (err && err.error && err.error.code) || '';
        console.warn('[SoloOps] model failed:', candidates[i], code || err.message);
      }
    }
    throw lastErr || new Error('LLM failed');
  }

  /* ---------------- 执行流水线 ---------------- */
  const STEP_DEFS = [
    { key: 'intent', label: '意图识别', icon: '①' },
    { key: 'plan', label: '任务规划', icon: '②' },
    { key: 'assign', label: '分配 AI 员工', icon: '③' },
    { key: 'tools', label: '调用工具与上下文', icon: '④' },
    { key: 'gen', label: '生成结果', icon: '⑤' },
    { key: 'review', label: '等待人工审核', icon: '⑥' }
  ];

  function renderPipelineSkeleton() {
    $('#pipeline').innerHTML = STEP_DEFS.map((st) => {
      return '<div class="pstep" data-step="' + st.key + '">' +
        '<div class="pstep-ico">' + st.icon + '</div>' +
        '<div class="pstep-main"><div class="pstep-label">' + st.label + '</div><div class="pstep-desc"></div></div>' +
        '<div class="pstep-state">待执行</div></div>';
    }).join('');
  }

  function setStep(key, status, desc) {
    const el = $('#pipeline').querySelector('[data-step="' + key + '"]');
    if (!el) return;
    el.classList.remove('active', 'done');
    if (status === 'active') el.classList.add('active');
    if (status === 'done') el.classList.add('done');
    const st = el.querySelector('.pstep-state');
    if (st) st.textContent = status === 'active' ? '进行中' : status === 'done' ? '完成' : '待执行';
    if (desc !== undefined) {
      const d = el.querySelector('.pstep-desc');
      if (d) d.textContent = desc;
    }
  }

  function updateRunBtn(forceBusy) {
    const busy = forceBusy === true || running;
    const btn = $('#runBtn');
    const txt = $('#runBtnText');
    if (!btn || !txt) return;
    btn.disabled = busy;
    txt.textContent = busy ? 'AI 员工执行中…' : '运行任务';
  }

  function renderResultCards(task) {
    const wrap = $('#resultsWrap');
    wrap.dataset.taskId = task.id;
    wrap.innerHTML = task.results.map((r, i) => {
      const a = AGENTS[r.agent];
      return '<div class="card result-card streaming" data-ridx="' + i + '">' +
        '<div class="result-head">' +
        '<div class="result-agent"><div class="av ' + a.color + '">' + a.initial + '</div>' +
        '<div><div class="result-agent-name">' + a.name + ' ' + a.en + '<span class="role">' + a.role + '</span></div>' +
        '<div class="result-sub">' + esc(r.title) + '</div></div></div>' +
        '<div class="result-status pending" data-status>待审核</div></div>' +
        '<div class="result-body md"><span class="typing">正在思考…</span></div>' +
        '<div class="result-foot"><span class="result-engine">排队中…</span>' +
        '<div class="result-actions">' +
        '<button class="btn tiny ghost" data-act="copy" type="button" disabled>复制</button>' +
        '<button class="btn tiny ghost" data-act="dismiss" type="button" disabled>回滚</button>' +
        '<button class="btn tiny primary" data-act="approve" type="button" disabled>采纳</button>' +
        '</div></div>' +
        '<div class="result-ext"><span class="ext-label">交付到</span>' +
        '<button class="ext-btn" data-extapp="wps" data-extscenario="doc" type="button" disabled><i class="ext-dot wps">W</i>WPS 文档</button>' +
        '<button class="ext-btn" data-extapp="wechat" data-extscenario="notify" type="button" disabled><i class="ext-dot wechat">微</i>微信通知</button>' +
        '<button class="ext-btn" data-extapp="feishu" data-extscenario="notify" type="button" disabled><i class="ext-dot feishu">飞</i>飞书通知</button>' +
        '<button class="ext-btn" data-extapp="tencentmeeting" data-extscenario="collab" type="button" disabled><i class="ext-dot meeting">会</i>腾讯会议</button>' +
        '<button class="ext-btn" data-extapp="qq" data-extscenario="notify" type="button" disabled><i class="ext-dot qq">Q</i>QQ 消息</button>' +
        '</div>' +
        '</div>';
    }).join('');

    wrap.querySelectorAll('.result-card').forEach((card) => {
      const idx = Number(card.dataset.ridx);
      card.addEventListener('click', (e) => {
        const extBtn = e.target.closest('button[data-extapp]');
        if (extBtn) {
          if (extBtn.disabled || !window.SoloOpsExt) return;
          const tk = state.tasks.find((t) => t.id === wrap.dataset.taskId);
          const rr = tk && (tk.results || [])[idx];
          if (!rr) return;
          const appId = extBtn.dataset.extapp;
          window.SoloOpsExt.open({
            app: appId,
            scenario: extBtn.dataset.extscenario || (appId === 'wps' ? 'doc' : 'notify'),
            title: rr.title + ' · ' + clip(tk.prompt, 36),
            content: rr.text || '',
            filename: 'SoloOps-' + rr.title
          });
          return;
        }
        const btn = e.target.closest('button[data-act]');
        if (!btn || btn.disabled) return;
        handleResultAction(card, wrap.dataset.taskId, idx, btn.dataset.act);
      });
    });
  }

  function handleResultAction(card, taskId, ridx, act) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const r = (task.results || [])[ridx];
    if (!r) return;

    if (act === 'copy') {
      copyText(r.text || '').then((ok) => toast(ok ? '已复制到剪贴板' : '复制失败，请手动选择文本', ok ? 'success' : 'error'));
      return;
    }
    if (r.status !== 'pending') return;

    if (act === 'approve') {
      r.status = 'approved';
      task.status = deriveTaskStatus(task);
      task.log = task.log || [];
      task.log.push({ t: nowTimeStr(), text: '已采纳「' + r.title + '」' });
      saveState();
      card.classList.add('approved');
      const st = card.querySelector('[data-status]');
      if (st) { st.className = 'result-status approved'; st.textContent = '已采纳'; }
      card.querySelectorAll('.result-actions button').forEach((b) => { b.disabled = true; });
      toast('已采纳，计入「AI 已办成果」', 'success');
      renderOverview();
      renderHistory();
    } else if (act === 'dismiss') {
      r.status = 'dismissed';
      task.status = deriveTaskStatus(task);
      task.log = task.log || [];
      task.log.push({ t: nowTimeStr(), text: '已回滚「' + r.title + '」' });
      saveState();
      card.classList.add('dismissed');
      const st = card.querySelector('[data-status]');
      if (st) { st.className = 'result-status dismissed'; st.textContent = '已回滚'; }
      card.querySelectorAll('.result-actions button').forEach((b) => { b.disabled = true; });
      toast('已回滚，该结果不计入已办成果', 'warn');
      renderOverview();
      renderHistory();
    }
  }

  async function typeInto(el, text) {
    el.innerHTML = '<span class="typing">正在生成…</span>';
    await sleep(160);
    const total = text.length;
    const step = Math.max(6, Math.ceil(total / 26));
    for (let i = step; i <= total; i += step) {
      el.innerHTML = renderMd(text.slice(0, i)) + '<span class="caret"></span>';
      await sleep(20);
    }
    el.innerHTML = renderMd(text);
  }

  async function runTask(rawPrompt) {
    const prompt = String(rawPrompt || '').trim();
    if (!prompt) { toast('先写一条任务，再运行～', 'warn'); const inp = $('#commandInput'); if (inp) inp.focus(); return; }
    if (running) { toast('上一个任务还在执行，稍等一下', 'warn'); return; }

    const now = Date.now();
    recentRuns = recentRuns.filter((t) => now - t < 60000);
    if (recentRuns.length >= 5) { toast('演示额度有限：1 分钟内最多运行 5 次', 'warn'); return; }
    recentRuns.push(now);

    running = true;
    updateRunBtn(true);

    const task = { id: uid(), prompt, createdAt: new Date().toISOString(), status: 'pending', engine: 'local', results: [], log: [] };
    state.tasks.unshift(task);
    if (state.tasks.length > 30) state.tasks.length = 30;
    saveState();

    const log = (text) => task.log.push({ t: nowTimeStr(), text });
    const wrap = $('#resultsWrap');
    wrap.innerHTML = '';
    wrap.dataset.taskId = task.id;
    const pipelineCard = $('#pipelineCard');
    pipelineCard.classList.remove('hidden');
    renderPipelineSkeleton();
    $('#taskEngineTag').textContent = cloudReady() ? ('云端 AI · ' + currentModel) : '本地规则引擎';
    try { pipelineCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* ignore */ }

    try {
      setStep('intent', 'active');
      log('开始识别用户意图');
      await sleep(380);
      const analysis = analyzeIntent(prompt);
      setStep('intent', 'done', '识别到 ' + analysis.subs.length + ' 个子任务 · 需要：' + analysis.label);
      log('意图识别完成，涉及：' + analysis.label);

      setStep('plan', 'active');
      await sleep(340);
      setStep('plan', 'done', analysis.planText);
      log('任务规划完成：' + analysis.planText);

      setStep('assign', 'active');
      await sleep(300);
      setStep('assign', 'done', analysis.subs.map((s) => AGENTS[s.agent].name + ' · ' + s.title).join('；'));
      log('已分配 AI 员工');

      setStep('tools', 'active');
      await sleep(300);
      setStep('tools', 'done', '读取账本快照 · 检索合规知识库 · 载入角色提示词');
      log('上下文准备完成');

      setStep('gen', 'active', '正在生成，请稍候…');
      task.results = analysis.subs.map((s) => ({ agent: s.agent, title: s.title, instruction: s.instruction, text: '', status: 'pending', engine: 'local' }));
      renderResultCards(task);
      saveState();

      for (let i = 0; i < task.results.length; i++) {
        const r = task.results[i];
        const card = wrap.querySelector('[data-ridx="' + i + '"]');
        const body = card.querySelector('.result-body');
        const engineEl = card.querySelector('.result-engine');
        card.classList.add('streaming');
        engineEl.textContent = cloudReady() ? '云端 AI 生成中…' : '本地规则引擎生成中…';

        let text = '';
        let usedCloud = false;
        if (cloudReady()) {
          try {
            const sys = AGENT_SYS[r.agent];
            const usr = buildUserPrompt(task.prompt, r);
            await streamLLMWithFallback(sys, usr, (delta, acc) => {
              text = acc;
              body.innerHTML = renderMd(acc) + '<span class="caret"></span>';
            });
            if (text.trim()) usedCloud = true;
          } catch (err) {
            console.warn('[SoloOps] LLM error:', err);
            toast(llmErrorMessage(err), 'warn');
          }
        }
        if (!usedCloud) {
          text = localResult(r, task.prompt);
          await typeInto(body, text);
        }
        r.text = text;
        r.engine = usedCloud ? 'cloud' : 'local';
        body.innerHTML = renderMd(text);
        engineEl.textContent = usedCloud ? '云端 AI 生成' : '本地规则引擎生成（演示）';
        card.classList.remove('streaming');
        card.querySelectorAll('.result-actions button, .result-ext button').forEach((b) => { b.disabled = false; });
        log('「' + r.title + '」生成完成（' + (usedCloud ? '云端 AI' : '本地规则引擎') + '）');
        saveState();
      }

      task.engine = task.results.some((r) => r.engine === 'cloud') ? 'cloud' : 'local';
      $('#taskEngineTag').textContent = task.engine === 'cloud' ? ('云端 AI · ' + currentModel) : '本地规则引擎';
      setStep('gen', 'done', '已生成 ' + task.results.length + ' 份结果');
      setStep('review', 'active', '请逐条审核：采纳 / 回滚');
      log('结果已生成，等待人工审核');
      saveState();
      toast('任务执行完成，等你审核', 'success');
    } catch (err) {
      console.error(err);
      toast('执行过程出了点问题，请重试', 'error');
    } finally {
      running = false;
      updateRunBtn(false);
      renderOverview();
      renderHistory();
    }
  }

  /* ---------------- 账本 ---------------- */
  function updateCategoryOptions() {
    const sel = $('#categorySelect');
    if (!sel) return;
    const opts = CATS[ledgerType] || CATS.income;
    sel.innerHTML = opts.map((c) => '<option>' + c + '</option>').join('');
  }

  function renderChart() {
    const keys = [];
    for (let i = 5; i >= 0; i--) keys.push(monthKeyMonthsAgo(i));
    const sums = {};
    keys.forEach((k) => { sums[k] = { income: 0, expense: 0 }; });
    state.ledger.forEach((it) => {
      const k = monthKey(it.date);
      if (sums[k]) {
        const a = Number(it.amount) || 0;
        sums[k][it.type === 'income' ? 'income' : 'expense'] += a;
      }
    });
    let max = 1;
    keys.forEach((k) => { max = Math.max(max, sums[k].income, sums[k].expense); });
    $('#ledgerChart').innerHTML = keys.map((k) => {
      const m = Number(k.split('-')[1]);
      const inc = sums[k].income, exp = sums[k].expense;
      const hi = inc > 0 ? Math.max(4, Math.round(inc / max * 132)) : 0;
      const he = exp > 0 ? Math.max(4, Math.round(exp / max * 132)) : 0;
      return '<div class="bar-col">' +
        '<div class="bars">' +
        '<div class="bar income" style="height:' + hi + 'px' + (hi === 0 ? ';min-height:0' : '') + '" title="收入 ' + money(inc) + '"></div>' +
        '<div class="bar expense" style="height:' + he + 'px' + (he === 0 ? ';min-height:0' : '') + '" title="支出 ' + money(exp) + '"></div>' +
        '</div><div class="bar-label">' + m + '月</div></div>';
    }).join('');
  }

  function renderLedgerList() {
    const items = state.ledger.slice().sort((a, b) => {
      if (a.date < b.date) return 1;
      if (a.date > b.date) return -1;
      return 0;
    });
    const countEl = $('#ledgerCount');
    if (countEl) countEl.textContent = '共 ' + items.length + ' 笔';
    const listEl = $('#ledgerList');
    if (!items.length) {
      listEl.innerHTML = '<div class="empty">还没有记录，从左侧「记一笔」开始。</div>';
      return;
    }
    listEl.innerHTML = items.map((it) => {
      const isInc = it.type === 'income';
      return '<div class="ledger-item" data-id="' + it.id + '">' +
        '<div class="ledger-ico ' + (isInc ? 'income' : 'expense') + '">' + (isInc ? '+' : '−') + '</div>' +
        '<div class="ledger-info"><div class="ledger-note">' + esc(it.note || it.category) + '</div>' +
        '<div class="ledger-meta">' + esc(it.category || '') + ' · ' + esc(it.date) + '</div></div>' +
        '<div class="ledger-amt ' + (isInc ? 'income' : 'expense') + '">' + (isInc ? '+' : '−') + money(it.amount) + '</div>' +
        '<button class="del-btn" data-del="' + it.id + '" title="删除" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>' +
        '</div>';
    }).join('');
  }

  function renderLedger() {
    const s = computeLedgerStats();
    $('#ledgerStats').innerHTML = [
      kpiCard('￥', '本月收入', money(s.income), s.incomeCount + ' 笔', 'mint'),
      kpiCard('↗', '本月支出', money(s.expense), s.expenseCount + ' 笔', 'amber'),
      kpiCard('◈', '本月净利', money(s.profit), '利润率 ' + s.margin.toFixed(1) + '%', ''),
      kpiCard('▦', '账本记录', state.ledger.length + ' 笔', '近 6 个月有流水', 'violet')
    ].join('');
    renderChart();
    renderLedgerList();
    updateCategoryOptions();
    const dateEl = $('#dateInput');
    if (dateEl && !dateEl.value) dateEl.value = ymd(new Date());
  }

  function bindLedgerEvents() {
    $$('#typeSeg .seg-btn').forEach((b) => b.addEventListener('click', () => {
      ledgerType = b.dataset.type;
      $$('#typeSeg .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      updateCategoryOptions();
    }));

    $('#ledgerForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const amt = Number($('#amountInput').value);
      if (!isFinite(amt) || amt <= 0) { toast('请输入大于 0 的金额', 'warn'); return; }
      const cat = $('#categorySelect').value || CATS[ledgerType][0];
      const note = $('#noteInput').value.trim() || cat;
      const date = $('#dateInput').value || ymd(new Date());
      state.ledger.push({ id: uid(), type: ledgerType, amount: Math.round(amt * 100) / 100, category: cat, note, date });
      saveState();
      $('#amountInput').value = '';
      $('#noteInput').value = '';
      renderLedger();
      renderOverview();
      toast('已记入账本', 'success');
    });

    $('#ledgerList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del]');
      if (!btn) return;
      const id = btn.dataset.del;
      if (!state.ledger.some((x) => x.id === id)) return;
      state.ledger = state.ledger.filter((x) => x.id !== id);
      saveState();
      renderLedger();
      renderOverview();
      toast('已删除该条记录', 'success');
    });
  }

  /* ---------------- 合规与政策 ---------------- */
  function renderChecklist() {
    const done = CHECKLIST.filter((c) => state.checklist[c.id]).length;
    const tag = $('#checkTag');
    if (tag) tag.textContent = done + ' / ' + CHECKLIST.length;
    const bar = $('#checkBar');
    if (bar) bar.style.width = (done / CHECKLIST.length * 100) + '%';
    $('#checkList').innerHTML = CHECKLIST.map((c) => {
      const checked = !!state.checklist[c.id];
      return '<label class="check-item ' + (checked ? 'checked' : '') + '">' +
        '<input type="checkbox" data-check="' + c.id + '"' + (checked ? ' checked' : '') + '>' +
        '<span>' + esc(c.text) + '</span></label>';
    }).join('');
  }

  function renderCompliance() {
    $('#kbList').innerHTML = KB.map((k) => {
      const rows = k.rows.map((p) => '<p><b>' + esc(p[0]) + '：</b>' + esc(p[1]) + '</p>').join('');
      return '<details class="kb-item"><summary><span class="kb-tag">' + k.tag + '</span>' + esc(k.title) + '</summary>' +
        '<div class="kb-body">' + rows + '<p class="kb-src">' + esc(k.source) + '</p></div></details>';
    }).join('');

    renderChecklist();

    const policyHtml = POLICIES.map((p) => {
      return '<div class="policy-item"><div class="policy-title">' + esc(p.title) + '</div>' +
        '<div class="policy-meta">' + esc(p.meta) + '</div>' +
        '<p>' + esc(p.body) + '</p>' +
        '<a class="policy-link" href="' + esc(p.url) + '" target="_blank" rel="noopener">来源：' + esc(p.sourceName) + ' ↗</a></div>';
    }).join('');
    const chips = '<div class="community-chips" style="grid-column:1/-1">' +
      '<span class="community-chip">上海 OPC 社区：</span>' +
      COMMUNITIES.map((c) => '<span class="community-chip">' + esc(c) + '</span>').join('') + '</div>';
    $('#policyList').innerHTML = policyHtml + chips;
  }

  /* ---------------- 任务记录 ---------------- */
  function renderHistory() {
    const list = state.tasks.filter((t) => historyFilter === 'all' ? true : t.status === historyFilter);
    const wrap = $('#historyList');
    if (!list.length) {
      const msg = state.tasks.length ? '这个筛选下还没有任务。' : '还没有任务记录，去指挥台下达第一条指令吧。';
      wrap.innerHTML = '<div class="card"><div class="empty">' + msg + '<br><button class="btn primary sm" data-goto="command" type="button">去指挥台</button></div></div>';
      return;
    }
    wrap.innerHTML = list.map((t) => {
      const r = t.results || [];
      const agentsHtml = r.map((x) => {
        const a = AGENTS[x.agent];
        return '<span class="task-agent-chip"><span>' + (a ? a.initial : 'AI') + '</span>' + (a ? a.name : 'AI') + ' · ' + esc(x.title) + '</span>';
      }).join('');
      const resHtml = r.map((x) => {
        const a = AGENTS[x.agent];
        return '<div class="task-result"><div class="task-result-head"><b>' + (a ? a.name : 'AI') + ' · ' + esc(x.title) + '</b>' +
          '<span class="status-chip ' + x.status + '">' + (STATUS_LABEL[x.status] || '待审核') + '</span></div>' +
          '<div class="md">' + renderMd(x.text) + '</div></div>';
      }).join('');
      const logHtml = (t.log || []).map((l) => '<p><b>' + esc(l.t) + '</b> ' + esc(l.text) + '</p>').join('');
      const openAttr = (list.length <= 2 && r.length) ? ' open' : '';
      return '<div class="card task-card">' +
        '<div class="task-top">' +
        '<span class="tag ' + (t.engine === 'cloud' ? '' : 'warn-soft') + '">' + (t.engine === 'cloud' ? '云端 AI 生成' : '本地规则引擎') + '</span>' +
        '<span class="status-chip ' + t.status + '">' + (STATUS_LABEL[t.status] || '待审核') + '</span>' +
        '<span class="task-time">' + fmtTime(t.createdAt) + '</span></div>' +
        '<div class="task-prompt">' + esc(t.prompt) + '</div>' +
        '<div class="task-meta">' + agentsHtml + '</div>' +
        '<details' + openAttr + '><summary>查看结果与执行日志</summary>' +
        '<div class="task-results">' + (resHtml || '<div class="empty">暂无结果</div>') + '</div>' +
        (logHtml ? '<div class="task-log"><p><b>执行日志</b></p>' + logHtml + '</div>' : '') +
        '</details></div>';
    }).join('');
  }

  /* ---------------- 弹窗 ---------------- */
  function toggleModal(open) {
    const m = $('#helpModal');
    if (!m) return;
    m.classList.toggle('open', !!open);
    m.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    // 供应用联动模块复用
    window.SoloOpsToast = toast;
    window.SoloOpsBridge = {
      getLedgerExport: function () {
        const s = computeLedgerStats();
        const now = new Date();
        const mk = monthKey(ymd(now));
        const title = '本月经营快报（' + now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月）';
        const items = state.ledger.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
        const lines = [];
        lines.push('# ' + title);
        lines.push('');
        lines.push('- 本月收入：' + money(s.income) + '（' + s.incomeCount + ' 笔）');
        lines.push('- 本月支出：' + money(s.expense) + '（' + s.expenseCount + ' 笔）');
        lines.push('- 本月净利：' + money(s.profit) + '，利润率 ' + s.margin.toFixed(1) + '%');
        lines.push('');
        lines.push('## 收支明细');
        items.slice(0, 12).forEach((it) => {
          lines.push('- ' + it.date + ' ｜ ' + (it.type === 'income' ? '收入' : '支出') + ' ｜ ' + (it.note || it.category) + ' ｜ ' + (it.type === 'income' ? '+' : '-') + money(it.amount));
        });
        if (items.length > 12) lines.push('- … 其余 ' + (items.length - 12) + ' 笔见 SoloOps 经营账本');
        lines.push('');
        lines.push('## 说明');
        lines.push('- 数据来自 SoloOps AI 经营账本（示例记录已标注「示例」），请人工核对后对外发送。');
        lines.push('- 本内容由 SoloOps AI 生成，不构成财务、法律或投资建议。');
        return { title: title, content: lines.join('\n'), filename: 'SoloOps-经营快报-' + mk };
      }
    };

    // Hero 团队
    $('#heroTeam').innerHTML = AGENT_ORDER.map((id) => {
      const a = AGENTS[id];
      return '<div class="team-chip"><div class="av ' + a.color + '">' + a.initial + '</div><div><b>' + a.name + ' ' + a.en + '</b><span>' + a.role + '</span></div></div>';
    }).join('');

    // 快捷提示
    $('#promptChips').innerHTML = QUICK_PROMPTS.map((q) =>
      '<button type="button" class="chip" data-quick="' + esc(q.text) + '">' + q.icon + ' ' + esc(q.text) + '</button>').join('');

    $('#ovQuickCard').innerHTML = '<div class="card-head"><h3>快速开始</h3><span class="muted">点一下试试</span></div>' +
      '<div class="quick-list">' + QUICK_PROMPTS.slice(0, 4).map((q) =>
        '<button type="button" class="quick-item" data-quick="' + esc(q.text) + '"><span class="qi-ico">' + q.icon + '</span><span>' + esc(q.text) + '</span></button>').join('') + '</div>';

    // 导航
    $$('.nav-item').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
    $('#menuBtn').addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#scrim').classList.add('show'); });
    $('#scrim').addEventListener('click', closeSidebar);

    // 全局点击委托：跳转 & 快速指令
    document.addEventListener('click', (e) => {
      const goto = e.target.closest('[data-goto]');
      if (goto) { showView(goto.dataset.goto); return; }
      const quick = e.target.closest('[data-quick]');
      if (quick) { fillCommand(quick.dataset.quick); }
    });

    // 帮助弹窗
    $('#helpBtn').addEventListener('click', () => toggleModal(true));
    $('#closeHelp').addEventListener('click', () => toggleModal(false));
    $('#helpModal').addEventListener('click', (e) => { if (e.target.id === 'helpModal') toggleModal(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleModal(false); });

    // 重置演示数据
    $('#resetBtn').addEventListener('click', () => {
      if (!confirm('确定要重置演示数据吗？账本、任务记录、合规清单，以及应用联动的授权、登录状态与调用记录都会恢复初始状态。')) return;
      state = defaultState();
      saveState();
      if (window.SoloOpsExt) window.SoloOpsExt.reset();
      renderOverview(); renderAgents(); renderLedger(); renderCompliance(); renderHistory();
      showView(currentView);
      toast('已重置为示例数据', 'success');
    });

    // 指挥台输入
    const input = $('#commandInput');
    input.addEventListener('input', () => { $('#charCount').textContent = input.value.length + ' / 500'; });
    $('#runBtn').addEventListener('click', () => runTask(input.value));
    input.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runTask(input.value); }
    });
    $('#modelSelect').addEventListener('change', (e) => { currentModel = e.target.value || null; });

    // 账本
    bindLedgerEvents();

    // 合规清单
    $('#checkList').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-check]');
      if (!cb) return;
      state.checklist[cb.dataset.check] = cb.checked;
      saveState();
      renderChecklist();
      renderOverview();
    });

    // 记录筛选
    $('#historyFilter').addEventListener('click', (e) => {
      const b = e.target.closest('.filter-btn');
      if (!b) return;
      historyFilter = b.dataset.filter;
      $$('.filter-btn', $('#historyFilter')).forEach((x) => x.classList.toggle('active', x === b));
      renderHistory();
    });

    // 初始渲染
    renderOverview();
    renderLedger();
    renderCompliance();
    renderHistory();
    renderAgents();

    // 首次访问引导
    if (!state.seenHelp) {
      state.seenHelp = true;
      saveState();
      setTimeout(() => toggleModal(true), 900);
    }

    // 云端模型（异步）
    initCloud();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
