/* =========================================================
   SoloOps AI · 应用联动（外部软件调用）
   统一唤起 WPS / 微信 / 飞书：权限校验 → 准备内容 → 唤起 → 确认 / 降级
   说明：浏览器沙箱无法直接代发消息或写入本地文档，
   因此统一采用「复制内容 / 生成 Word 文档 + 唤起客户端 + 用户确认」的流程。
   ========================================================= */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtTime = (iso) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };

  const EXT_KEY = 'soloops_ext_v1';
  const UNIFIED_ENTRY = 'soloops-ai.app.workbuddy.host?sharecode=FCNN7RCGYO';

  const APPS = {
    wps: {
      id: 'wps', name: 'WPS / 金山文档', short: 'WPS', mark: 'W', cls: 'wps',
      role: '文档处理',
      desc: '生成 Word 兼容 .doc 文档并唤起 WPS；也可改用金山文档网页版粘贴编辑。',
      supports: ['doc'],
      scheme: 'ksoxz://xz.wps.cn/open',
      schemeLabel: 'WPS 协作 Deeplink',
      web: 'https://www.kdocs.cn/',
      webLabel: '打开金山文档网页版',
      download: 'https://www.wps.cn/',
      downloadLabel: '获取 WPS 客户端',
      loginGuide: '打开 WPS 或金山文档，点击右上角头像完成登录；网页版可在 kdocs.cn 扫码登录。登录后回到本页继续。',
      loginSteps: ['打开 WPS 客户端或金山文档网页版', '点击右上角头像，确认已登录正确账号', '若显示登录过期，请重新扫码 / 输入账号登录', '回到 SoloOps 点击「我已完成重新登录」']
    },
    wechat: {
      id: 'wechat', name: '微信', short: '微信', mark: '微', cls: 'wechat',
      role: '消息通知 · 协作沟通',
      desc: '复制通知或协作内容，通过系统协议唤起 PC 微信；在会话中粘贴并发送。',
      supports: ['notify', 'collab'],
      scheme: 'weixin://',
      schemeLabel: 'weixin:// 协议',
      web: 'https://wx.qq.com/',
      webLabel: '打开微信网页版',
      download: 'https://weixin.qq.com/',
      downloadLabel: '获取微信客户端',
      loginGuide: '在手机微信确认登录，或在 PC 微信点击「切换账号 / 重新登录」后扫码；登录完成后再回到本页粘贴发送。',
      loginSteps: ['打开 PC 微信，查看是否停留在登录页', '如已退出或登录过期，请用手机微信扫码重新登录', '确认聊天列表可以正常打开', '回到 SoloOps 点击「我已完成重新登录」']
    },
    feishu: {
      id: 'feishu', name: '飞书', short: '飞书', mark: '飞', cls: 'feishu',
      role: '消息通知 · 协作沟通',
      desc: '通过飞书官方 AppLink 唤起客户端或打开网页引导页；粘贴到会话完成通知与协作。',
      supports: ['notify', 'collab'],
      scheme: 'https://applink.feishu.cn/client/op/open',
      schemeLabel: '飞书 AppLink',
      web: 'https://www.feishu.cn/messenger/',
      webLabel: '打开飞书网页版',
      download: 'https://www.feishu.cn/download',
      downloadLabel: '获取飞书客户端',
      loginGuide: '在飞书登录页点击「重新登录」或切换企业 / 账号，完成验证后回到本页继续。',
      loginSteps: ['打开飞书客户端或网页版', '若提示登录失效，重新扫码 / 验证码登录', '确认目标企业与会话可正常访问', '回到 SoloOps 点击「我已完成重新登录」']
    },
    tencentmeeting: {
      id: 'tencentmeeting', name: '腾讯会议', short: '腾讯会议', mark: '会', cls: 'meeting',
      role: '视频会议 · 会议邀请',
      desc: '复制会议邀请或议程内容并唤起腾讯会议；填写会议号可直达入会，未安装时提供网页版与下载页。',
      supports: ['collab'],
      scheme: 'wemeet://',
      schemeLabel: 'wemeet:// 协议',
      web: 'https://meeting.tencent.com/',
      webLabel: '打开腾讯会议网页版',
      download: 'https://meeting.tencent.com/download/',
      downloadLabel: '获取腾讯会议客户端',
      loginGuide: '打开腾讯会议客户端，确认已登录（支持微信、手机号或企业账号）；登录失效时重新登录后回到本页。',
      loginSteps: ['打开腾讯会议客户端', '若停留在登录页或提示登录失效，请重新登录 / 验证', '确认可以进入主界面或会议列表', '回到 SoloOps 点击「我已完成重新登录」'],
      option: {
        key: 'meetingCode', label: '会议号（选填）', placeholder: '例如 123456789；填写后直接拉起会议入会',
        hint: '留空仅唤起腾讯会议客户端；填写后将使用 wemeet://page/inmeeting?meeting_code=… 直达入会。',
        validate: /^\d{6,12}$/, invalidMsg: '会议号应为 6–12 位数字'
      },
      schemeFor: function (v) {
        if (v) return 'wemeet://page/inmeeting?meeting_code=' + encodeURIComponent(v);
        return 'wemeet://';
      }
    },
    qq: {
      id: 'qq', name: 'QQ', short: 'QQ', mark: 'Q', cls: 'qq',
      role: '即时消息 · 协作沟通',
      desc: '复制消息或协作内容并唤起 QQ；填写 QQ 号 / 群号可直达会话，未安装时提供官网与下载页。',
      supports: ['notify', 'collab'],
      scheme: 'tencent://message/?uin=qq&Site=soloops&Menu=yes',
      schemeLabel: 'tencent:// 协议',
      web: 'https://im.qq.com/',
      webLabel: '打开 QQ 官网',
      download: 'https://im.qq.com/download/',
      downloadLabel: '获取 QQ 客户端',
      loginGuide: '打开 QQ 客户端，确认已登录 QQ 账号；若登录失效，请在登录页重新登录或扫码后回到本页。',
      loginSteps: ['打开 PC QQ 客户端', '若停留在登录页或提示登录失效，请扫码 / 输入账号重新登录', '确认联系人与群列表可正常打开', '回到 SoloOps 点击「我已完成重新登录」'],
      option: {
        key: 'qq', label: 'QQ 号 / 群号（选填）', placeholder: '例如 123456789；填写后直达该会话',
        hint: '留空仅唤起 QQ 客户端；填写后 PC 端使用 tencent://message 直达会话，移动端使用 mqq://。',
        validate: /^\d{5,12}$/, invalidMsg: 'QQ 号或群号应为 5–12 位数字'
      },
      schemeFor: function (v) {
        const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
        if (mobile) {
          return v ? ('mqq://im/chat?chat_type=wpa&uin=' + encodeURIComponent(v) + '&version=1&src_type=web') : 'mqq://';
        }
        return v ? ('tencent://message/?uin=' + encodeURIComponent(v) + '&Site=soloops&Menu=yes')
                 : 'tencent://message/?uin=qq&Site=soloops&Menu=yes';
      }
    }
  };
  const APP_ORDER = ['wps', 'wechat', 'tencentmeeting', 'qq', 'feishu'];
  const SCENARIOS = {
    doc: { label: '文档处理', verb: '生成文档并唤起', action: '生成文档并唤起 WPS' },
    notify: { label: '消息通知', verb: '复制并唤起', action: '复制并唤起' },
    collab: { label: '协作沟通', verb: '复制并唤起', action: '复制并唤起' }
  };
  const AUTH_LABEL = { verified: '已确认登录', unverified: '待确认', expired: '登录已失效' };
  const STATUS_LABEL = { success: '已完成', sent: '已唤起', failed: '失败', fallback: '已降级' };

  /* ---------------- 本地状态 ---------------- */
  function defaultExt() {
    return {
      consent: { wps: false, wechat: false, feishu: false, tencentmeeting: false, qq: false },
      auth: { wps: 'unverified', wechat: 'unverified', feishu: 'unverified', tencentmeeting: 'unverified', qq: 'unverified' },
      log: []
    };
  }
  function normalizeExt(s) {
    const d = defaultExt();
    if (!s || typeof s !== 'object') return d;
    APP_ORDER.forEach((id) => {
      d.consent[id] = !!(s.consent && s.consent[id]);
      const a = s.auth && s.auth[id];
      d.auth[id] = (a === 'verified' || a === 'expired') ? a : 'unverified';
    });
    d.log = Array.isArray(s.log) ? s.log.slice(0, 30) : [];
    return d;
  }
  function loadExt() {
    try {
      const raw = localStorage.getItem(EXT_KEY);
      if (raw) return normalizeExt(JSON.parse(raw));
    } catch (e) { /* ignore */ }
    return defaultExt();
  }
  function saveExt() {
    try { localStorage.setItem(EXT_KEY, JSON.stringify(ext)); } catch (e) { /* ignore */ }
  }

  let ext = loadExt();
  let session = null;
  let logEntryId = null;
  let toastFn = null;

  function toast(msg, type) {
    if (typeof toastFn === 'function') { toastFn(msg, type); return; }
    if (window.SoloOpsToast) { window.SoloOpsToast(msg, type); return; }
    console.log('[SoloOpsExt]', msg);
  }

  function getMockMode() {
    try {
      const q = new URLSearchParams(location.search).get('ext_mock');
      if (q === 'ok' || q === 'fail') return q;
      const s = localStorage.getItem('soloops_ext_mock');
      if (s === 'ok' || s === 'fail') return s;
    } catch (e) { /* ignore */ }
    return '';
  }

  /* ---------------- 剪贴板 ---------------- */
  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    const t = String(text == null ? '' : text);
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(t).then(() => true).catch(() => legacyCopy(t));
    }
    return Promise.resolve(legacyCopy(t));
  }
  async function getClipboardPermission() {
    if (!window.isSecureContext || !navigator.clipboard) return 'unsupported';
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const st = await navigator.permissions.query({ name: 'clipboard-write' });
        return st && st.state ? st.state : 'prompt';
      }
    } catch (e) { /* permission name unsupported: treat as prompt */ }
    return 'prompt';
  }
  function clipboardText(st) {
    if (st === 'granted') return { cls: 'ok', text: '剪贴板可写入' };
    if (st === 'denied') return { cls: 'warn', text: '浏览器已拒绝写入，将自动使用备用复制方式' };
    if (st === 'unsupported') return { cls: 'warn', text: '将使用备用复制方式（execCommand）' };
    return { cls: 'ok', text: '复制时由浏览器询问授权' };
  }

  /* ---------------- 预设内容 ---------------- */
  function sampleQuote() {
    return [
      '# 服务报价单（草稿）',
      '',
      '客户：新客户',
      '服务内容：品牌视觉设计 + 短视频剪辑',
      '交付周期：7 个工作日',
      '',
      '## 报价明细',
      '- 方案 A（基础版）：¥3,800，含 2 次修改',
      '- 方案 B（进阶版）：¥6,800，含 4 次修改与 1 条短视频',
      '',
      '## 交付与付款',
      '- 签订合同后支付 50% 预付款，验收后支付尾款',
      '- 以上为预估价，最终以实际工作量确认',
      '',
      '（由 SoloOps AI 生成 · 请人工审核后对外使用）'
    ].join('\n');
  }
  function sampleMeeting() {
    return [
      '【腾讯会议邀请】SoloOps AI 项目周会',
      '',
      '时间：本周五 14:00–14:30',
      '会议号：请在腾讯会议客户端输入（或会前由主持人补充）',
      '',
      '议题：',
      '1. 外部应用联动验收（WPS / 微信 / 飞书 / 腾讯会议 / QQ）',
      '2. 下周迭代计划与分工',
      '',
      '入会方式：打开腾讯会议 → 加入会议 → 输入会议号；也可点击会议邀请链接加入。',
      '（由 SoloOps AI 生成 · 请人工核对时间与会议号后发送）'
    ].join('\n');
  }
  function sampleQQNotify() {
    return [
      '【项目进度通知】SoloOps AI',
      '',
      '您好，本周已完成以下内容：',
      '1. 报价方案与合同初稿已生成，供您确认',
      '2. 经营账本已更新本月收支',
      '',
      '如有修改意见，请直接在此会话回复，谢谢。',
      '（由 SoloOps AI 生成 · 请人工审核后发送）'
    ].join('\n');
  }
  function sampleCollab() {
    return [
      '【协作请求】SoloOps AI · 外部应用联调进度同步',
      '',
      '各位好，本周计划：',
      '1. 完成 WPS / 微信 / 飞书 三个外部应用的唤起联调',
      '2. 周五前完成权限校验与失败降级验收',
      '',
      '需要协助：请确认接口字段与测试账号权限范围。',
      '请在本会话回复确认，谢谢。'
    ].join('\n');
  }
  function presetFor(appId, scenario) {
    if (appId === 'wps') {
      return { title: '服务报价单（草稿）', content: sampleQuote(), filename: 'SoloOps-服务报价单草稿' };
    }
    if (appId === 'tencentmeeting') {
      return { title: '项目周会 · 会议邀请与议程', content: sampleMeeting(), filename: 'SoloOps-会议邀请与议程' };
    }
    if (appId === 'qq') {
      if (scenario === 'collab') {
        return { title: 'QQ 协作沟通：本周进度同步', content: sampleCollab(), filename: 'SoloOps-协作请求' };
      }
      return { title: '给 QQ 客户的进度通知', content: sampleQQNotify(), filename: 'SoloOps-进度通知' };
    }
    if (scenario === 'collab') {
      return { title: '项目协作：本周进度同步', content: sampleCollab(), filename: 'SoloOps-协作请求' };
    }
    const bridge = window.SoloOpsBridge;
    if (bridge && typeof bridge.getLedgerExport === 'function') {
      const d = bridge.getLedgerExport();
      if (d && d.content) {
        return { title: d.title || '本月经营快报', content: d.content, filename: d.filename || 'SoloOps-经营快报' };
      }
    }
    return {
      title: '本月经营快报',
      content: '【本月经营快报】来自 SoloOps AI 账本：请查看本月收入、支出、净利与利润率。',
      filename: 'SoloOps-经营快报'
    };
  }

  /* ---------------- 唤起与文档生成 ---------------- */
  function attemptLaunch(appId, schemeUrl) {
    const cfg = APPS[appId];
    const target = schemeUrl || cfg.scheme;
    let w = null;
    try { w = window.open(target, '_blank'); } catch (e) { w = null; }
    if (!w) {
      try {
        const ifr = document.createElement('iframe');
        ifr.style.display = 'none';
        ifr.src = target;
        document.body.appendChild(ifr);
        setTimeout(() => { try { ifr.remove(); } catch (e) { /* ignore */ } }, 2500);
        return { mode: 'iframe' };
      } catch (e) {
        return { mode: 'failed' };
      }
    }
    if (target.indexOf('http') !== 0) {
      // 自定义协议：新窗口仅用于触发系统协议，随后关闭空白页
      setTimeout(() => { try { w.close(); } catch (e) { /* ignore */ } }, 1800);
    }
    return { mode: 'window' };
  }

  function safeFilename(name) {
    return String(name || 'SoloOps-文档').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 48) || 'SoloOps-文档';
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function inlineMd(s) {
    return escHtml(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<span style="font-family:Consolas,monospace">$1</span>');
  }
  function textToWordHtml(content) {
    const lines = String(content || '').replace(/\r/g, '').split('\n');
    let body = '', inList = false;
    const closeList = () => { if (inList) { body += '</ul>'; inList = false; } };
    lines.forEach((raw) => {
      const line = raw.trim();
      if (!line) { closeList(); return; }
      const h = line.match(/^(#{1,3})\s+(.*)$/);
      if (h) { closeList(); const lv = Math.min(3, h[1].length); body += '<h' + lv + '>' + inlineMd(h[2]) + '</h' + lv + '>'; return; }
      const li = line.match(/^[-•*]\s+(.*)$/);
      if (li) { if (!inList) { body += '<ul>'; inList = true; } body += '<li>' + inlineMd(li[1]) + '</li>'; return; }
      const ol = line.match(/^\d+[.、)]\s*(.*)$/);
      if (ol) { closeList(); body += '<p>' + inlineMd(line) + '</p>'; return; }
      closeList();
      body += '<p>' + inlineMd(line) + '</p>';
    });
    closeList();
    return body;
  }
  function buildWordDoc(title, content) {
    const now = new Date();
    const stamp = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    return '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">' +
      '<head><meta charset="utf-8"><title>' + escHtml(title) + '</title>' +
      '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->' +
      '<style>@page{size:A4;margin:2.2cm 2.2cm 2.2cm 2.2cm}body{font-family:"Microsoft YaHei",sans-serif;font-size:11pt;line-height:1.8;color:#1f2329}' +
      'h1{font-size:20pt;margin:0 0 12pt}h2{font-size:15pt;margin:16pt 0 8pt}h3{font-size:13pt;margin:12pt 0 6pt}' +
      'p{margin:0 0 8pt}ul{margin:4pt 0 10pt 18pt}li{margin:0 0 4pt}.meta{color:#6b7280;font-size:9pt}</style></head><body>' +
      '<h1>' + escHtml(title) + '</h1>' +
      '<p class="meta">由 SoloOps AI 生成于 ' + stamp + ' · 请人工审核后对外使用</p>' +
      textToWordHtml(content) +
      '<p class="meta">— 本文件由 SoloOps AI「应用联动」生成，用于交付到 WPS / 金山文档继续编辑 —</p>' +
      '</body></html>';
  }
  function downloadDoc(sess) {
    if (getMockMode()) return true; // 测试模式不真正触发下载
    try {
      const html = buildWordDoc(sess.title, sess.content);
      const blob = new Blob(['\ufeff' + html], { type: 'application/msword;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeFilename(sess.filename || sess.title) + '.doc';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* ignore */ } }, 4000);
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 调用日志 ---------------- */
  function upsertLog(status, detail) {
    if (!session) return;
    let entry = logEntryId ? ext.log.find((x) => x.id === logEntryId) : null;
    if (!entry) {
      logEntryId = 'ext' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      entry = {
        id: logEntryId, t: new Date().toISOString(),
        app: session.app, scenario: session.scenario,
        title: (session.title || '').slice(0, 60), status: status, detail: detail || ''
      };
      ext.log.unshift(entry);
      if (ext.log.length > 30) ext.log.length = 30;
    } else {
      entry.status = status;
      entry.detail = detail || entry.detail;
      entry.title = (session.title || entry.title || '').slice(0, 60);
    }
    saveExt();
    renderLog();
  }

  /* ---------------- 应用中心渲染 ---------------- */
  function renderCenter() {
    const grid = $('#extAppGrid');
    if (!grid) return;
    const authed = APP_ORDER.filter((id) => ext.consent[id]).length;
    const tag = $('#extSummaryTag');
    if (tag) tag.textContent = '统一入口 · 已授权 ' + authed + ' / ' + APP_ORDER.length;

    grid.innerHTML = APP_ORDER.map((id) => {
      const a = APPS[id];
      const auth = ext.auth[id];
      const consent = !!ext.consent[id];
      const stateTag = !consent
        ? '<span class="ext-state off">未授权</span>'
        : (auth === 'expired' ? '<span class="ext-state warn">登录已失效</span>' : '<span class="ext-state ok">已授权</span>');
      const authCls = auth === 'verified' ? 'ok' : auth === 'expired' ? 'warn' : 'idle';
      const authBtn = auth === 'verified' ? '' :
        '<button class="ext-link" type="button" data-ext-auth="' + id + '">' + (auth === 'expired' ? '我已重新登录' : '标记为已登录') + '</button>';
      const actions = a.supports.map((sc) => {
        const label = id === 'tencentmeeting' ? '邀请会议 / 入会' : (sc === 'doc' ? '打开文档处理' : (sc === 'notify' ? '发送消息通知' : '发起协作沟通'));
        return '<button class="btn primary sm ext-action-btn" type="button" data-ext-open="' + id + '" data-ext-scenario="' + sc + '">' + label + '</button>';
      }).join('');
      return '<div class="card ext-app-card">' +
        '<div class="ext-app-top">' +
        '<div class="ext-logo ' + a.cls + '">' + a.mark + '</div>' +
        '<div class="ext-app-title"><b>' + esc(a.name) + '</b><span>' + esc(a.role) + '</span></div>' +
        stateTag + '</div>' +
        '<p class="ext-app-desc">' + esc(a.desc) + '</p>' +
        '<div class="ext-auth-row"><span class="ext-auth-chip ' + authCls + '">登录状态：' + AUTH_LABEL[auth] + '</span>' + authBtn + '</div>' +
        '<div class="ext-app-actions">' + actions + '</div>' +
        '<div class="ext-app-foot"><span>统一流程：权限校验 → 准备内容 → 唤起 → 确认 / 降级</span>' +
        (consent ? '<button class="ext-link danger" type="button" data-ext-revoke="' + id + '">撤销授权</button>' : '') +
        '</div></div>';
    }).join('');

    renderPresets();
    renderLog();
  }

  function renderPresets() {
    const wrap = $('#extPresets');
    if (!wrap) return;
    const items = [
      { id: 'quote', app: 'wps', scenario: 'doc', mark: 'W', cls: 'wps', title: '用 WPS 打开报价草稿', sub: '文档处理 · 生成 .doc 并唤起 WPS' },
      { id: 'report', app: 'wechat', scenario: 'notify', mark: '微', cls: 'wechat', title: '把本月经营快报发到微信', sub: '消息通知 · 复制内容并唤起微信' },
      { id: 'collab', app: 'feishu', scenario: 'collab', mark: '飞', cls: 'feishu', title: '在飞书发起项目协作', sub: '协作沟通 · 复制内容并唤起飞书' },
      { id: 'meeting', app: 'tencentmeeting', scenario: 'collab', mark: '会', cls: 'meeting', title: '用腾讯会议发起周会邀请', sub: '会议协作 · 可填会议号直达入会' },
      { id: 'qq', app: 'qq', scenario: 'notify', mark: 'Q', cls: 'qq', title: '把进度通知发到 QQ', sub: '即时消息 · 可填 QQ 号直达会话' }
    ];
    wrap.innerHTML = items.map((it) =>
      '<button class="ext-preset" type="button" data-ext-preset="' + it.id + '">' +
      '<span class="ext-logo sm ' + it.cls + '">' + it.mark + '</span>' +
      '<span class="ext-preset-main"><b>' + esc(it.title) + '</b><small>' + esc(it.sub) + '</small></span>' +
      '<span class="ext-preset-arrow">→</span></button>').join('');
  }

  function renderLog() {
    const wrap = $('#extLogList');
    if (!wrap) return;
    if (!ext.log.length) {
      wrap.innerHTML = '<div class="empty">还没有外部应用调用记录。<br>在结果卡或上方应用卡片中发起一次联动，这里会记录每次校验、唤起与结果。</div>';
      return;
    }
    wrap.innerHTML = ext.log.slice(0, 12).map((l) => {
      const a = APPS[l.app] || { mark: '?', cls: '' };
      const sc = SCENARIOS[l.scenario] || { label: '' };
      return '<div class="ext-log-item">' +
        '<span class="ext-logo xs ' + a.cls + '">' + a.mark + '</span>' +
        '<div class="ext-log-main"><div class="ext-log-title">' + esc(l.title || '未命名任务') + '</div>' +
        '<div class="ext-log-meta">' + esc(a.short || '') + ' · ' + esc(sc.label) + ' · ' + fmtTime(l.t) + ' · ' + esc(l.detail || '') + '</div></div>' +
        '<span class="ext-status ' + l.status + '">' + (STATUS_LABEL[l.status] || l.status) + '</span></div>';
    }).join('');
  }

  /* ---------------- 弹窗 ---------------- */
  function modalEls() {
    return {
      modal: $('#extModal'),
      ico: $('#extModalIco'),
      title: $('#extModalTitle'),
      sub: $('#extModalSub'),
      body: $('#extModalBody')
    };
  }
  function setModalHead(appId, scenario) {
    const a = APPS[appId];
    const e = modalEls();
    if (e.ico) { e.ico.textContent = a.mark; e.ico.className = 'ext-logo ' + a.cls; }
    if (e.title) e.title.textContent = (SCENARIOS[scenario] ? SCENARIOS[scenario].label : '') + ' · ' + a.name;
    if (e.sub) e.sub.textContent = '统一唤起流程：权限校验 → 准备内容 → 唤起外部应用 → 确认 / 降级';
  }
  function showModal() {
    const m = modalEls().modal;
    if (!m) return;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
  }
  function closeModal() {
    const m = modalEls().modal;
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    session = null;
    logEntryId = null;
    renderCenter();
  }

  function open(opts) {
    opts = opts || {};
    const appId = APPS[opts.app] ? opts.app : 'wps';
    const a = APPS[appId];
    const scenario = (opts.scenario && SCENARIOS[opts.scenario] && a.supports.indexOf(opts.scenario) !== -1)
      ? opts.scenario : a.supports[0];
    const preset = presetFor(appId, scenario);
    session = {
      app: appId, scenario: scenario,
      title: opts.title || preset.title,
      content: opts.content || preset.content,
      optionValue: opts.optionValue || '',
      filename: opts.filename || preset.filename || preset.title,
      clipboard: 'checking', checkDone: false,
      copied: false, docOk: false, copyTried: false,
      launchInfo: null, responded: false, logged: false,
      mock: getMockMode(), step: 'checking'
    };
    logEntryId = null;
    setModalHead(appId, scenario);
    showModal();
    renderChecking();
    Promise.all([getClipboardPermission(), sleep(320)]).then((arr) => {
      if (!session) return;
      session.clipboard = arr[0];
      session.checkDone = true;
      if (!ext.consent[appId]) return renderVerifyConsent();
      if (ext.auth[appId] === 'expired') return renderVerifyExpired();
      renderReady();
    });
  }

  function setBody(html) {
    const b = modalEls().body;
    if (b) b.innerHTML = html;
  }

  function appBanner(session) {
    const a = APPS[session.app];
    return '<div class="ext-banner"><span class="ext-logo ' + a.cls + '">' + a.mark + '</span>' +
      '<div><b>' + esc(a.name) + '</b><span>' + esc(a.schemeLabel) + (session.mock ? ' · 测试模式' : '') + '</span></div></div>';
  }

  function renderChecking() {
    if (!session) return;
    setBody(appBanner(session) +
      '<div class="ext-checking"><span class="ext-spinner"></span><div><b>正在校验权限与登录状态…</b><small>检查唤起授权、剪贴板权限与客户端登录状态</small></div></div>');
  }

  function renderVerifyConsent() {
    if (!session) return;
    const a = APPS[session.app];
    const clip = clipboardText(session.clipboard);
    const scope = [
      ['唤起本机 ' + a.name + ' 客户端', '通过 ' + a.schemeLabel + ' 尝试唤起；仅在你点击确认后执行'],
      ['写入系统剪贴板', clip.text]
    ];
    if (session.app === 'wps') scope.push(['生成本地 Word 文档', '在浏览器中生成为一个 .doc 文件并触发下载']);
    setBody(appBanner(session) +
      '<div class="ext-callout">' +
      '<b>首次调用需要你的授权</b>' +
      '<p>浏览器无法读取外部客户端的登录状态。授权仅用于本次及后续从 SoloOps 发起的联动，可随时在「应用联动」中撤销。</p>' +
      '<ul class="ext-perm-list">' + scope.map((s) =>
        '<li><span class="ext-perm-ico">✓</span><div><b>' + esc(s[0]) + '</b><small>' + esc(s[1]) + '</small></div></li>').join('') + '</ul>' +
      '<p class="ext-small">登录状态：<b>' + AUTH_LABEL[ext.auth[session.app]] + '</b>（唤起后若客户端提示登录失效，可在后续页面重新登录并标记）。</p>' +
      '</div>' +
      '<div class="ext-actions"><button class="btn primary" type="button" data-ext-act="grant">同意并继续</button>' +
      '<button class="btn ghost" type="button" data-ext-act="cancel">取消</button></div>');
  }

  function renderVerifyExpired() {
    if (!session) return;
    const a = APPS[session.app];
    setBody(appBanner(session) +
      '<div class="ext-callout warn">' +
      '<b>' + esc(a.name) + ' 登录状态已失效</b>' +
      '<p>上次调用时你反馈客户端提示登录失效。浏览器无法读取客户端登录态，请先在客户端完成重新登录：</p>' +
      '<ol class="ext-guide">' + a.loginSteps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
      '</div>' +
      '<div class="ext-actions"><button class="btn primary" type="button" data-ext-act="relogin">我已完成重新登录</button>' +
      '<button class="btn ghost" type="button" data-ext-act="force-ready">仍然尝试唤起</button>' +
      '<button class="btn ghost" type="button" data-ext-act="cancel">取消</button></div>');
  }

  function authNote() {
    const auth = ext.auth[session.app];
    if (auth === 'verified') return '';
    if (auth === 'expired') {
      return '<div class="ext-note warn"><b>登录已失效：</b>请先在 ' + esc(APPS[session.app].name) + ' 重新登录。' +
        '<button class="ext-link" type="button" data-ext-act="relogin-open">查看重新登录指引</button></div>';
    }
    return '<div class="ext-note"><b>登录状态待确认：</b>浏览器无法读取外部客户端登录状态，请确认已在 ' + esc(APPS[session.app].name) +
      ' 登录。<button class="ext-link" type="button" data-ext-act="confirm-login">我已登录</button></div>';
  }

  function readyStepsFor(s) {
    const a = APPS[s.app];
    if (s.app === 'wps') {
      return ['生成一份 Word 兼容的 .doc 文档并触发浏览器下载', '把正文同步复制到剪贴板作为备用', '尝试唤起 WPS（Deeplink：ksoxz://xz.wps.cn/open），或改用金山文档网页版', '你在 WPS 中打开下载的文档，或新建文档后粘贴正文继续编辑'];
    }
    if (s.app === 'tencentmeeting') {
      return ['把会议邀请 / 议程内容复制到剪贴板', '填写会议号时按 wemeet://page/inmeeting?meeting_code=… 直达入会；留空则唤起腾讯会议客户端（wemeet://）', '你在腾讯会议中入会或点击「快速会议」，把已复制内容用于会议邀请或会前说明', '浏览器不会自动发送邀请或入会，请人工确认'];
    }
    if (s.app === 'qq') {
      return ['把消息内容复制到剪贴板', '填写 QQ 号 / 群号时 PC 端用 tencent://message 直达会话，移动端用 mqq://；留空仅唤起 QQ（tencent:// / mqq://）', '你在 QQ 中确认接收人与内容，按 Ctrl/⌘+V 粘贴', '浏览器不会自动代发消息，发送前请人工确认'];
    }
    if (s.scenario === 'collab') {
      return ['把协作内容复制到剪贴板', '尝试唤起 ' + a.name + ' 客户端（' + a.schemeLabel + '）', '你在 ' + a.name + ' 中打开项目群 / 协作会话，粘贴并 @ 相关成员', '浏览器不会自动代发消息，发送前请人工确认'];
    }
    return ['把通知内容复制到剪贴板', '尝试唤起 ' + a.name + ' 客户端（' + a.schemeLabel + '）', '你在 ' + a.name + ' 中选择接收人 / 会话，按 Ctrl/⌘+V 粘贴', '浏览器不会自动代发消息，发送前请人工确认'];
  }

  function renderReady() {
    if (!session) return;
    const a = APPS[session.app];
    const clip = clipboardText(session.clipboard);
    const auth = ext.auth[session.app];
    const authCls = auth === 'verified' ? 'ok' : auth === 'expired' ? 'warn' : 'idle';
    const steps = readyStepsFor(session);
    const optHtml = a.option
      ? '<label class="ext-field"><span>' + esc(a.option.label) + '</span><input class="input" id="extOptionInput" type="text" inputmode="numeric" maxlength="16" autocomplete="off" value="' + esc(session.optionValue || '') + '" placeholder="' + esc(a.option.placeholder) + '"><small class="ext-opt-hint">' + esc(a.option.hint) + '</small></label>'
      : '';
    setBody(appBanner(session) +
      '<div class="ext-checks">' +
      '<span class="ext-chip ok">✓ 已授权唤起</span>' +
      '<span class="ext-chip ' + clip.cls + '">' + (clip.cls === 'ok' ? '✓ ' : '! ') + esc(clip.text) + '</span>' +
      '<span class="ext-chip ' + authCls + '">' + (auth === 'verified' ? '✓ ' : '! ') + '登录：' + AUTH_LABEL[auth] + '</span>' +
      '</div>' + authNote() +
      '<div class="ext-form">' +
      '<label class="ext-field"><span>标题</span><input class="input" id="extTitleInput" type="text" maxlength="80" value="' + esc(session.title) + '"></label>' +
      optHtml +
      '<label class="ext-field"><span>内容（可编辑）<em id="extCharCount">' + session.content.length + ' 字</em></span>' +
      '<textarea class="input ext-textarea" id="extContentInput" rows="' + (a.option ? 4 : 5) + '" spellcheck="false">' + esc(session.content) + '</textarea></label>' +
      '</div>' +
      '<div class="ext-steps"><b>接下来会发生什么</b><ol>' + steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol></div>' +
      '<p class="ext-small">说明：受浏览器安全限制，SoloOps 不能直接代发消息或写入本机文档；应用负责准备内容并唤起客户端，最后一步由你确认完成。</p>' +
      '<div class="ext-actions">' +
      '<button class="btn primary" type="button" data-ext-act="invoke">' + esc(SCENARIOS[session.scenario].action) + (session.app === 'wps' ? '' : ' ' + a.short) + '</button>' +
      '<button class="btn ghost" type="button" data-ext-act="copy-only">' + (session.app === 'wps' ? '仅生成文档' : '仅复制内容') + '</button>' +
      '<a class="btn ghost" href="' + esc(a.web) + '" target="_blank" rel="noopener" data-ext-act="web-link">' + esc(a.webLabel) + ' ↗</a>' +
      '<button class="btn ghost" type="button" data-ext-act="cancel">取消</button>' +
      '</div>');
    const ti = $('#extTitleInput');
    const ci = $('#extContentInput');
    const oi = $('#extOptionInput');
    if (ti) ti.addEventListener('input', () => { if (session) session.title = ti.value; });
    if (oi) oi.addEventListener('input', () => { if (session) session.optionValue = oi.value.trim(); });
    if (ci) ci.addEventListener('input', () => {
      if (!session) return;
      session.content = ci.value;
      const cc = $('#extCharCount');
      if (cc) cc.textContent = ci.value.length + ' 字';
    });
  }

  function renderLaunching() {
    if (!session) return;
    const a = APPS[session.app];
    setBody(appBanner(session) +
      '<div class="ext-checking"><span class="ext-spinner"></span><div><b>正在唤起 ' + esc(a.name) + '…</b>' +
      '<small>若浏览器弹出「是否打开 ' + esc(a.name) + '？」请点击允许；正在复制内容' + (session.app === 'wps' ? '并生成 Word 文档' : '') + '。</small></div></div>' +
      '<p class="ext-small">等待客户端响应最多约 2 秒；若超时仍未检测到，会自动给出未安装、登录失效或浏览器拦截的处理方式。</p>');
  }

  function copyStatusHtml() {
    if (!session) return '';
    if (session.copied) return '<div class="ext-status-box ok"><b>内容已复制</b><span>' + session.content.length + ' 字已写入剪贴板，可在客户端直接粘贴（Ctrl/⌘+V）。</span></div>';
    if (session.copyTried) return '<div class="ext-status-box warn"><b>剪贴板写入未成功</b><span>请点击「重试复制」，或在客户端手动输入 / 粘贴已保留的正文。</span><button class="btn ghost sm" type="button" data-ext-act="retry-copy">重试复制</button></div>';
    return '';
  }

  function renderLaunched() {
    if (!session) return;
    const a = APPS[session.app];
    const isDoc = session.app === 'wps';
    let steps;
    if (isDoc) {
      steps = ['在 WPS 中打开刚下载的文档（浏览器下载目录中的 ' + esc(safeFilename(session.filename || session.title)) + '.doc）',
        '若没有找到文件，可在金山文档网页版新建文档，粘贴已复制的正文（Ctrl/⌘+V）',
        '编辑并保存后，在 WPS / 金山文档中分享或协作'];
    } else if (session.app === 'tencentmeeting') {
      const code = session.optionValue || '';
      steps = code
        ? ['已按会议号 ' + esc(code) + ' 尝试直达入会，请在腾讯会议客户端确认',
          '如需邀请他人，可点击会议中的「邀请」并粘贴已复制的议程 / 说明',
          '会议结束后回到本页点击「我已完成」']
        : ['在腾讯会议主界面点击「加入会议」输入会议号，或点击「快速会议」发起会议',
          '如需发送会前说明 / 议程，按 Ctrl/⌘+V 粘贴已复制的内容',
          '完成后回到本页点击「我已完成」'];
    } else if (session.app === 'qq') {
      const target = session.optionValue || '';
      steps = target
        ? ['QQ 已尝试打开与 ' + esc(target) + ' 的会话窗口',
          '在输入框按 Ctrl/⌘+V 粘贴已复制的内容，核对后发送',
          '完成后回到本页点击「我已完成」']
        : ['QQ 已尝试唤起；若停留在登录页，请扫码或输入账号登录',
          '选择联系人或群（也可返回本页填写 QQ 号 / 群号后重试直达）',
          '在输入框按 Ctrl/⌘+V 粘贴内容，确认后手动发送'];
    } else if (session.scenario === 'collab') {
      steps = ['切换到 ' + esc(a.name) + ' 客户端，打开目标项目群或协作会话',
        '在输入框按 Ctrl/⌘+V 粘贴已复制的协作内容',
        '按需 @ 相关成员，确认内容后手动发送'];
    } else {
      steps = ['切换到 ' + esc(a.name) + ' 客户端，选择要通知的联系人或群聊',
        '在输入框按 Ctrl/⌘+V 粘贴已复制的通知内容',
        '核对接收人与内容后手动发送'];
    }
    const docBox = isDoc
      ? ('<div class="ext-status-box ' + (session.docOk ? 'ok' : 'warn') + '"><b>' + (session.docOk ? 'Word 文档已生成' : 'Word 文档生成未成功') + '</b><span>' +
        (session.docOk ? '已触发下载 ' + esc(safeFilename(session.filename || session.title)) + '.doc；在 WPS 中打开即可继续编辑。' : '可点击「仅生成文档」重试，或改用金山文档网页版粘贴正文。') + '</span></div>')
      : '';
    setBody(appBanner(session) +
      '<div class="ext-result-head ok"><span class="ext-result-ico">✓</span><div><b>已发送唤起请求</b><small>检测到窗口切换或客户端响应，请在 ' + esc(a.name) + ' 中完成最后一步。</small></div></div>' +
      '<div class="ext-steps"><b>现在请在 ' + esc(a.name) + ' 中完成</b><ol>' + steps.map((s) => '<li>' + s + '</li>').join('') + '</ol></div>' +
      docBox + copyStatusHtml() +
      '<div class="ext-actions">' +
      '<button class="btn primary" type="button" data-ext-act="done">我已完成</button>' +
      '<button class="btn ghost" type="button" data-ext-act="retry-copy">再次复制</button>' +
      '<button class="btn ghost" type="button" data-ext-act="problem">没有反应？查看处理方式</button>' +
      '<button class="btn ghost" type="button" data-ext-act="cancel">关闭</button>' +
      '</div>');
  }

  function renderUnconfirmed(fromLaunched) {
    if (!session) return;
    const a = APPS[session.app];
    const isDoc = session.app === 'wps';
    setBody(appBanner(session) +
      '<div class="ext-result-head warn"><span class="ext-result-ico">!</span><div><b>未检测到 ' + esc(a.name) + ' 响应</b>' +
      '<small>' + (fromLaunched ? '客户端没有弹出或没有反应。' : '等待约 2 秒仍未检测到客户端响应。') + '可能未安装客户端、浏览器拦截了唤起弹窗，或客户端登录已失效。</small></div></div>' +
      '<div class="ext-cause"><span>常见原因</span><b>未安装客户端</b><b>浏览器拦截协议弹窗</b><b>客户端登录失效</b></div>' +
      '<div class="ext-steps"><b>可以这样处理</b><ol>' +
      '<li>若浏览器地址栏或弹窗提示「打开 ' + esc(a.name) + '？」，请点击允许后重试</li>' +
      '<li>确认已安装 ' + esc(a.name) + ' 客户端；未安装可前往官网下载，或改用网页版</li>' +
      '<li>若客户端停留在登录页，先完成登录；登录失效时请点击下方「登录失效」重新登录后再试</li>' +
      '<li>以上都不可用时，内容仍保留在下方，可直接复制后手动粘贴</li>' +
      '</ol></div>' +
      (session.docOk ? '<div class="ext-status-box ok"><b>Word 文档已生成</b><span>可在浏览器下载目录找到 ' + esc(safeFilename(session.filename || session.title)) + '.doc 并用 WPS 打开。</span></div>' : '') +
      copyStatusHtml() +
      '<div class="ext-actions">' +
      '<button class="btn primary" type="button" data-ext-act="retry">重试唤起</button>' +
      '<button class="btn ghost" type="button" data-ext-act="copy-only">' + (isDoc ? '仅生成文档' : '仅复制内容') + '</button>' +
      '<a class="btn ghost" href="' + esc(a.download) + '" target="_blank" rel="noopener" data-ext-act="fallback-link" data-ext-detail="打开下载页">去下载 ' + esc(a.short) + ' ↗</a>' +
      '<a class="btn ghost" href="' + esc(a.web) + '" target="_blank" rel="noopener" data-ext-act="fallback-link" data-ext-detail="改用网页版">' + esc(a.webLabel) + ' ↗</a>' +
      '<button class="btn ghost" type="button" data-ext-act="login-expired">我这边提示登录失效</button>' +
      '<button class="btn ghost" type="button" data-ext-act="cancel">关闭</button>' +
      '</div>');
  }

  function renderReloginGuidance() {
    renderVerifyExpired();
  }

  /* ---------------- 核心动作 ---------------- */
  async function doInvoke() {
    if (!session) return;
    const ti = $('#extTitleInput');
    const ci = $('#extContentInput');
    const oi = $('#extOptionInput');
    const appDef = APPS[session.app];
    if (ti) session.title = ti.value.trim() || session.title;
    if (ci) session.content = ci.value;
    if (appDef.option) {
      const ov = oi ? oi.value.trim() : String(session.optionValue || '').trim();
      session.optionValue = ov;
      if (ov && appDef.option.validate && !appDef.option.validate.test(ov)) {
        toast(appDef.option.invalidMsg, 'warn');
        if (oi) oi.focus();
        return;
      }
    }
    if (!String(session.content || '').trim()) {
      toast('内容为空，先写点要交付的内容', 'warn');
      return;
    }
    if (ext.auth[session.app] === 'expired' && !session.forceContinue) {
      // 登录已失效时在 ready 页仍然允许继续，但提示会保留；这里不再拦截
    }
    session.step = 'launching';
    renderLaunching();

    const mock = session.mock;
    let responded = false;
    const onBlur = () => { responded = true; };
    const onVis = () => { if (document.hidden) responded = true; };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);

    let docOk = false;
    let launched = null;
    let copyPromise;
    try {
      if (session.app === 'wps') docOk = downloadDoc(session);
      copyPromise = copyText(session.content);
      session.copyTried = true;
      const scheme = appDef.schemeFor ? appDef.schemeFor(session.optionValue || '') : appDef.scheme;
      if (mock === 'ok') { launched = { mode: 'mock', scheme: scheme }; }
      else if (mock === 'fail') { launched = { mode: 'mock-fail', scheme: scheme }; }
      else { launched = attemptLaunch(session.app, scheme); }
    } catch (e) {
      launched = { mode: 'failed' };
      copyPromise = Promise.resolve(false);
    }

    let copyOk = false;
    try { copyOk = await copyPromise; } catch (e) { copyOk = false; }
    session.copied = !!copyOk;
    session.docOk = !!docOk;
    session.launchInfo = launched;

    if (mock === 'ok') {
      await sleep(420);
      responded = true;
    } else if (mock === 'fail') {
      await sleep(300);
      responded = false;
    } else {
      const t0 = Date.now();
      while (Date.now() - t0 < 2300 && !responded) await sleep(80);
      if (!responded && !document.hasFocus()) responded = true;
    }
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVis);
    if (!session) return;

    session.responded = responded;
    session.step = 'result';
    if (responded) {
      upsertLog('sent', '已发送唤起请求，等待客户端确认');
      renderLaunched();
    } else {
      upsertLog('failed', '未检测到客户端响应（未安装或被浏览器拦截）');
      renderUnconfirmed(false);
    }
  }

  async function copyOnly() {
    if (!session) return;
    const ti = $('#extTitleInput'); const ci = $('#extContentInput');
    if (ti) session.title = ti.value.trim() || session.title;
    if (ci) session.content = ci.value;
    const isDoc = session.app === 'wps';
    if (isDoc) {
      session.docOk = downloadDoc(session);
    }
    session.copyTried = true;
    const ok = await copyText(session.content);
    session.copied = !!ok;
    upsertLog('fallback', isDoc ? '仅生成文档并复制正文（未唤起外部应用）' : '仅复制内容（未唤起外部应用）');
    toast(isDoc ? (session.docOk ? '已生成 .doc 并复制正文' : '文档生成失败，已复制正文') : (ok ? '已复制内容到剪贴板' : '复制未成功，请手动选择文本复制'), ok || session.docOk ? 'success' : 'warn');
    if (session.step === 'result') {
      if (session.responded) renderLaunched(); else renderUnconfirmed(false);
    } else {
      renderReady();
    }
  }

  async function retryCopy() {
    if (!session) return;
    session.copyTried = true;
    const ok = await copyText(session.content);
    session.copied = !!ok;
    toast(ok ? '已复制到剪贴板' : '复制仍未成功，请手动选择正文复制', ok ? 'success' : 'warn');
    if (session.step === 'result') {
      if (session.responded) renderLaunched(); else renderUnconfirmed(false);
    }
  }

  function logFallbackLink(detail) {
    if (!session) return;
    upsertLog('fallback', detail || '改用网页版 / 下载页');
  }

  function modalAction(act) {
    if (!session) return;
    const appId = session.app;
    if (act === 'cancel') { closeModal(); return; }
    if (act === 'grant') {
      ext.consent[appId] = true;
      saveExt();
      if (ext.auth[appId] === 'expired') renderVerifyExpired(); else renderReady();
      return;
    }
    if (act === 'confirm-login') {
      ext.auth[appId] = 'verified';
      saveExt();
      renderReady();
      toast('已确认登录状态', 'success');
      return;
    }
    if (act === 'relogin') {
      ext.auth[appId] = 'verified';
      saveExt();
      toast('已确认重新登录，可以继续唤起', 'success');
      renderReady();
      return;
    }
    if (act === 'relogin-open') { renderVerifyExpired(); return; }
    if (act === 'force-ready') { renderReady(); return; }
    if (act === 'invoke') { doInvoke(); return; }
    if (act === 'retry') { doInvoke(); return; }
    if (act === 'copy-only') { copyOnly(); return; }
    if (act === 'retry-copy') { retryCopy(); return; }
    if (act === 'problem') {
      upsertLog('failed', '用户反馈客户端未弹出或没有反应');
      renderUnconfirmed(true);
      return;
    }
    if (act === 'done') {
      upsertLog('success', '用户确认已在客户端完成');
      toast('已记录：已在 ' + APPS[appId].short + ' 完成', 'success');
      closeModal();
      return;
    }
    if (act === 'login-expired') {
      ext.auth[appId] = 'expired';
      saveExt();
      upsertLog('failed', '客户端提示登录失效，等待重新登录');
      renderReloginGuidance();
      return;
    }
    if (act === 'fallback-link') { /* handled by anchor click listener */ return; }
  }

  /* ---------------- 事件绑定 ---------------- */
  function handleDocClick(e) {
    const t = e.target;
    const closeBtn = t.closest && t.closest('#closeExtModal');
    if (closeBtn) { closeModal(); return; }
    const backdrop = t.closest && t.closest('#extModal');
    if (backdrop && t.id === 'extModal') { closeModal(); return; }

    const actEl = t.closest && t.closest('[data-ext-act]');
    if (actEl && actEl.closest && actEl.closest('#extModal')) {
      const act = actEl.dataset.extAct;
      if (act === 'web-link' || act === 'fallback-link') {
        logFallbackLink(actEl.dataset.extDetail || '改用网页版 / 下载页');
        return; // 允许默认跳转
      }
      if (actEl.tagName === 'BUTTON' || actEl.tagName === 'A') {
        if (actEl.tagName !== 'A') e.preventDefault();
        modalAction(act);
        return;
      }
    }

    const openBtn = t.closest && t.closest('[data-ext-open]');
    if (openBtn) {
      const appId = openBtn.dataset.extOpen;
      const sc = openBtn.dataset.extScenario || 'doc';
      const preset = presetFor(appId, sc);
      open({ app: appId, scenario: sc, title: preset.title, content: preset.content, filename: preset.filename });
      return;
    }
    const presetBtn = t.closest && t.closest('[data-ext-preset]');
    if (presetBtn) {
      const id = presetBtn.dataset.extPreset;
      const map = {
        quote: ['wps', 'doc'], report: ['wechat', 'notify'], collab: ['feishu', 'collab'],
        meeting: ['tencentmeeting', 'collab'], qq: ['qq', 'notify']
      };
      const pair = map[id] || map.quote;
      const p = presetFor(pair[0], pair[1]);
      open({ app: pair[0], scenario: pair[1], title: p.title, content: p.content, filename: p.filename });
      return;
    }
    const authBtn = t.closest && t.closest('[data-ext-auth]');
    if (authBtn) {
      const appId = authBtn.dataset.extAuth;
      ext.auth[appId] = 'verified';
      saveExt();
      renderCenter();
      toast('已标记 ' + APPS[appId].short + ' 为已登录', 'success');
      return;
    }
    const revokeBtn = t.closest && t.closest('[data-ext-revoke]');
    if (revokeBtn) {
      const appId = revokeBtn.dataset.extRevoke;
      ext.consent[appId] = false;
      saveExt();
      renderCenter();
      toast('已撤销 ' + APPS[appId].short + ' 的唤起授权', 'success');
      return;
    }
    if (t.id === 'extClearLog') {
      ext.log = [];
      saveExt();
      renderLog();
      toast('已清空外联调用记录', 'success');
      return;
    }
    if (t.closest && t.closest('#ledgerExportBtn')) {
      const bridge = window.SoloOpsBridge;
      const d = bridge && typeof bridge.getLedgerExport === 'function' ? bridge.getLedgerExport() : null;
      if (d) open({ app: 'wps', scenario: 'doc', title: d.title, content: d.content, filename: d.filename });
      return;
    }
  }

  function handleKeydown(e) {
    if (e.key !== 'Escape') return;
    const m = $('#extModal');
    if (m && m.classList.contains('open')) { closeModal(); }
  }

  function reset() {
    ext = defaultExt();
    saveExt();
    session = null;
    logEntryId = null;
    const m = $('#extModal');
    if (m) { m.classList.remove('open'); m.setAttribute('aria-hidden', 'true'); }
    renderCenter();
  }

  function init() {
    if (window.SoloOpsToast) toastFn = window.SoloOpsToast;
    document.addEventListener('click', handleDocClick);
    document.addEventListener('keydown', handleKeydown);
    renderCenter();
  }

  window.SoloOpsExt = {
    open: open,
    render: renderCenter,
    reset: reset,
    getEntry: function () { return UNIFIED_ENTRY; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
