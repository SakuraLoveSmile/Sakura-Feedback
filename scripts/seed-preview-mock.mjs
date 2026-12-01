#!/usr/bin/env node
/**
 * 向本地预览 Feedback 服务注入丰富的 mock 数据（幂等，可重复执行；绝不绕过认证或触碰非明确目标库）。
 *
 * 用法：
 *   node scripts/seed-preview-mock.mjs
 *   node scripts/seed-preview-mock.mjs --base http://127.0.0.1:8787 --user admin --pass admin-preview-pass
 */

import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

function parseArgs(argv) {
  const out = {
    base: process.env.FEEDBACK_PREVIEW_BASE || "http://127.0.0.1:8787",
    user: process.env.FEEDBACK_ADMIN_USER || "admin",
    pass: process.env.FEEDBACK_ADMIN_PASSWORD || "admin-preview-pass",
  };
  for (let i = 2; i < argv.length; i += 1) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === "--base" && v) {
      out.base = v.replace(/\/+$/, "");
      i += 1;
    } else if (k === "--user" && v) {
      out.user = v;
      i += 1;
    } else if (k === "--pass" && v) {
      out.pass = v;
      i += 1;
    }
  }
  return out;
}

class Client {
  constructor(base, userAgent, origin) {
    this.base = base;
    this.userAgent = userAgent;
    this.origin = origin;
    this.cookies = new Map();
    this.bearer = null;
  }

  cookieHeader() {
    if (this.cookies.size === 0) return undefined;
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  captureCookies(res) {
    const rawList = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const entry of rawList) {
      const pair = entry.split(";", 1)[0];
      const eq = pair.indexOf("=");
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  async send(method, path, { headers = {}, body, origin } = {}) {
    const targetOrigin = origin === undefined ? this.origin : origin;
    const reqHeaders = {
      "user-agent": this.userAgent,
      ...(targetOrigin ? { origin: targetOrigin } : {}),
      ...(this.bearer ? { authorization: `Bearer ${this.bearer}` } : {}),
      ...headers,
    };
    const cookie = this.cookieHeader();
    if (cookie && !this.bearer) reqHeaders.cookie = cookie;

    const res = await fetch(`${this.base}${path}`, { method, headers: reqHeaders, body });
    this.captureCookies(res);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    return { status: res.status, data };
  }

  request(method, path, jsonBody, origin) {
    if (jsonBody === undefined) return this.send(method, path, { origin });
    return this.send(method, path, {
      origin,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(jsonBody),
    });
  }

  postMultipart(path, formData, origin) {
    return this.send("POST", path, { origin, body: formData });
  }
}

// ---------- 纯 Node 生成真实 UI 线框示意 PNG（零外部依赖） ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, payload) {
  const t = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(payload.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, payload])), 0);
  return Buffer.concat([len, t, payload, crc]);
}

function makeWireframePng({ width = 640, height = 360, dark = false, accent = [94, 106, 210] } = {}) {
  const bg = dark ? [14, 16, 21] : [248, 249, 251];
  const card = dark ? [22, 25, 34] : [255, 255, 255];
  const border = dark ? [46, 51, 66] : [226, 229, 236];
  const muted = dark ? [34, 38, 49] : [238, 240, 245];

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);

  function fillRect(x0, y0, w, h, rgb) {
    const x1 = Math.min(width, Math.max(0, x0 + w));
    const y1 = Math.min(height, Math.max(0, y0 + h));
    for (let y = Math.max(0, y0); y < y1; y += 1) {
      const rowStart = y * stride + 1;
      for (let x = Math.max(0, x0); x < x1; x += 1) {
        const idx = rowStart + x * 4;
        raw[idx] = rgb[0];
        raw[idx + 1] = rgb[1];
        raw[idx + 2] = rgb[2];
        raw[idx + 3] = 255;
      }
    }
  }

  // 基础背景 + 每行过滤字节 0
  fillRect(0, 0, width, height, bg);
  // 侧边栏 + 顶栏 + 主内容卡片线框
  fillRect(0, 0, 140, height, card);
  fillRect(140, 0, 1, height, border);
  fillRect(141, 0, width - 141, 44, card);
  fillRect(141, 44, width - 141, 1, border);
  fillRect(20, 18, 96, 14, accent);
  fillRect(20, 56, 88, 10, muted);
  fillRect(20, 80, 96, 10, muted);
  fillRect(20, 104, 72, 10, muted);

  fillRect(168, 68, width - 196, 112, card);
  fillRect(168, 68, width - 196, 2, border);
  fillRect(188, 92, 180, 14, muted);
  fillRect(188, 120, width - 250, 10, border);
  fillRect(188, 140, width - 280, 10, border);
  fillRect(width - 128, 86, 80, 26, accent);

  fillRect(168, 200, width - 196, 128, card);
  fillRect(168, 200, width - 196, 2, accent);
  fillRect(188, 224, 150, 12, muted);
  fillRect(188, 250, width - 260, 10, border);
  fillRect(188, 272, width - 230, 10, border);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function makeLogBytes(lines) {
  return Buffer.from(lines.join("\n"), "utf8");
}

async function main() {
  const args = parseArgs(process.argv);
  const admin = new Client(args.base, "Feedback-Preview-Seeder/1.0", args.base);

  const loginRes = await admin.request("POST", "/api/auth/login", {
    username: args.user,
    password: args.pass,
  });
  if (loginRes.status !== 200) {
    console.error(`[seed] 管理员登录失败 (${loginRes.status})：请确认服务运行于 ${args.base} 且账号密码匹配。`);
    process.exit(1);
  }
  console.log(`[seed] 已连接并登录 ${args.base}（管理员 ${args.user}）`);

  // 1. 创建示例普通账号（幂等）
  const users = [
    { username: "alice", password: "preview-user-pass-1", dailyLimit: 20, enabled: true },
    { username: "bob", password: "preview-user-pass-1", dailyLimit: 10, enabled: true },
    { username: "carol-qa", password: "preview-user-pass-1", dailyLimit: 8, enabled: true },
    { username: "dave-disabled", password: "preview-user-pass-1", dailyLimit: 5, enabled: false },
  ];

  const existingUsersRes = await admin.request("GET", "/api/admin/users");
  const userMap = new Map((existingUsersRes.data?.users ?? []).map((u) => [u.username, u]));

  for (const u of users) {
    if (!userMap.has(u.username)) {
      const r = await admin.request("POST", "/api/admin/users", {
        username: u.username,
        password: u.password,
        dailyLimit: u.dailyLimit,
      });
      if (r.status === 201 && r.data) {
        userMap.set(u.username, r.data);
        console.log(`[seed] + 账号: ${u.username}`);
      } else {
        console.warn(`[seed] ! 创建账号 ${u.username} 跳过 (${r.status})`);
      }
    }
  }

  // 懒登录普通账号客户端令牌（同时生成 Web / 移动端多会话示例）
  const userPasswordByName = new Map(users.map((u) => [u.username, u.password]));
  const tokenClientCache = new Map();
  async function getUserClient(username, appId, origin) {
    const cacheKey = `${username}|${appId}`;
    if (tokenClientCache.has(cacheKey)) return tokenClientCache.get(cacheKey);
    const ua =
      username === "bob"
        ? "Acme-Mobile/1.9.0 (iOS 18.1)"
        : username === "carol-qa"
          ? "Chrome/131.0 Windows 11"
          : "Acme-Studio/2.4.1 (macOS arm64)";
    const label =
      appId === "com.acme.mobile"
        ? "Acme iOS 客户端"
        : appId === "com.acme.portal"
          ? "Chrome Web 门户"
          : "Acme Studio 桌面端";
    const c = new Client(args.base, ua, origin);
    const lr = await c.request(
      "POST",
      "/api/auth/login",
      {
        username,
        password: userPasswordByName.get(username) ?? "",
        clientLabel: `${label} (${username})`,
        appId,
      },
      origin,
    );
    if (lr.status === 200 && lr.data?.token) {
      c.bearer = lr.data.token;
      tokenClientCache.set(cacheKey, c);
      return c;
    }
    return null;
  }

  // 2. 创建 3 个已配置软件（第 4 个由后续反馈自动发现）
  const apps = [
    {
      appId: "com.acme.studio",
      name: "Acme Studio 桌面端",
      allowedOrigins: ["https://studio.acme.example", "http://localhost:5173"],
      kaneoProjectId: "p-studio",
      kaneoColumnSlug: "triage",
    },
    {
      appId: "com.acme.mobile",
      name: "Acme 移动端",
      allowedOrigins: [],
      kaneoProjectId: "p-mobile",
      kaneoColumnSlug: "backlog",
    },
    {
      appId: "com.acme.portal",
      name: "客户门户 Web",
      allowedOrigins: ["https://portal.acme.example"],
      kaneoProjectId: "p-portal",
      kaneoColumnSlug: "triage",
    },
  ];

  const existingAppsRes = await admin.request("GET", "/api/admin/apps");
  const existingAppIds = new Set((existingAppsRes.data?.apps ?? []).map((a) => a.appId));

  for (const a of apps) {
    if (!existingAppIds.has(a.appId)) {
      const r = await admin.request("POST", "/api/admin/apps", a);
      if (r.status === 201) {
        console.log(`[seed] + 软件: ${a.name} (${a.appId})`);
      } else {
        console.warn(`[seed] ! 创建软件 ${a.appId} 失败 (${r.status}):`, r.data);
      }
    }
  }

  // 3. 提交多形态 mock 反馈（按特征文案判断是否已注入过，避免误跳过用户已有手测反馈）
  const existingFbRes = await admin.request("GET", "/api/admin/feedback?view=inbox&limit=100");
  const alreadySeeded = (existingFbRes.data?.items ?? []).some((it) =>
    (it.textPreview ?? it.title ?? "").includes("导出 4 万行以上表格到 CSV"),
  );

  const pngLight = makeWireframePng({ width: 640, height: 360, dark: false, accent: [94, 106, 210] });
  const pngDark = makeWireframePng({ width: 640, height: 360, dark: true, accent: [110, 123, 242] });
  const pngAlert = makeWireframePng({ width: 640, height: 360, dark: false, accent: [217, 70, 80] });

  const sampleAppLog = makeLogBytes([
    "2026-12-01T03:10:02.114Z INFO  [export] Starting CSV stream export (rows=48210, appVersion=2.4.1)",
    "2026-12-01T03:10:04.508Z WARN  [worker] Chunk buffer reached 85% watermark (68MB / 80MB)",
    "2026-12-01T03:10:06.921Z ERROR [export] Uncaught TypeError: Cannot read properties of undefined (reading 'pipe')",
    "    at CsvStreamWriter.flush (file:///app/renderer/export/csv.js:184:29)",
    "    at async Timeout._onTimeout (file:///app/renderer/export/queue.js:92:11)",
    "2026-12-01T03:10:07.002Z WARN  [ui] Fallback progress indicator stalled at 90%",
    "2026-12-01T03:10:12.440Z INFO  [feedback] Attached diagnostic capture & console trace",
  ]);
  const sampleNetLog = makeLogBytes([
    '{"ts":"2026-12-01T03:09:58Z","level":"INFO","event":"sync_poll","latencyMs":42}',
    '{"ts":"2026-12-01T03:10:05Z","level":"WARN","event":"retry_scheduled","attempt":2,"reason":"timeout"}',
    '{"ts":"2026-12-01T03:10:09Z","level":"ERROR","event":"upload_aborted","status":504,"endpoint":"/api/export/chunk"}',
  ]);

  async function submitFeedback({
    key,
    username,
    appId,
    appName,
    origin,
    text,
    context,
    images = [],
    logs = [],
  }) {
    const client = (await getUserClient(username, appId, origin)) ?? admin;
    const form = new FormData();
    const metadata = {
      idempotencyKey: key,
      appId,
      ...(appName ? { appName } : {}),
      text,
      context,
      ...(images.length > 0
        ? {
            images: images.map((img, i) => ({
              id: `${key}-img-${i + 1}`,
              source: img.source ?? "capture",
              filename: img.filename,
              mime: "image/png",
              sha256: sha256(img.bytes),
            })),
          }
        : {}),
      ...(logs.length > 0
        ? {
            logs: logs.map((lg) => ({
              filename: lg.filename,
              source: lg.source ?? "auto",
              sha256: sha256(lg.bytes),
              size: lg.bytes.byteLength,
            })),
          }
        : {}),
    };
    form.append("metadata", JSON.stringify(metadata));
    for (const img of images) {
      form.append("images", new Blob([img.bytes], { type: "image/png" }), img.filename);
    }
    for (const lg of logs) {
      form.append("logs", new Blob([lg.bytes], { type: "text/plain" }), lg.filename);
    }
    const r = await client.postMultipart("/api/feedback", form, origin);
    return { status: r.status, id: r.data?.feedbackId ?? null, data: r.data };
  }

  const seededIds = [];
  if (!alreadySeeded) {
    const specs = [
      {
        key: "preview-mock-studio-csv-1",
        username: "alice",
        appId: "com.acme.studio",
        origin: "https://studio.acme.example",
        text: "导出 4 万行以上表格到 CSV 时进度条总是卡在 90%，控制台报错。\n希望导出大文件时至少有错误提示或分片下载按钮。",
        context: { appVersion: "2.4.1", pageLabel: "工作区 / 导出弹窗" },
        images: [
          { filename: "export-stalled-90.png", bytes: pngLight, source: "capture" },
          { filename: "console-detail.png", bytes: pngDark, source: "edited" },
        ],
        logs: [
          { filename: "studio-console.log", bytes: sampleAppLog, source: "auto" },
          { filename: "worker-sync.jsonl", bytes: sampleNetLog, source: "manual" },
        ],
      },
      {
        key: "preview-mock-studio-shortcut-2",
        username: "bob",
        appId: "com.acme.studio",
        origin: "https://studio.acme.example",
        text: "深色模式下工作区快捷键提示文字对比度偏低，并且 Ctrl+K 面板打开时焦点偶发没有落在搜索框内。",
        context: { appVersion: "2.4.1", pageLabel: "快捷键设置" },
        images: [{ filename: "dark-mode-contrast.png", bytes: pngDark, source: "capture" }],
        logs: [],
      },
      {
        key: "preview-mock-studio-resolved-3",
        username: "alice",
        appId: "com.acme.studio",
        origin: "https://studio.acme.example",
        text: "批量修改标签后，页面没有自动刷新剩余计数，必须手动按 F5 才更新。",
        context: { appVersion: "2.3.9", pageLabel: "标签管理" },
        images: [],
        logs: [{ filename: "tag-sync.log", bytes: sampleAppLog, source: "auto" }],
      },
      {
        key: "preview-mock-mobile-login-4",
        username: "bob",
        appId: "com.acme.mobile",
        origin: "",
        text: "iOS 18.1 切换深浅外观后，顶部状态栏文字偶发维持白色看不清。",
        context: { appVersion: "1.9.0", pageLabel: "个人中心" },
        images: [{ filename: "ios-statusbar.png", bytes: pngAlert, source: "capture" }],
        logs: [],
      },
      {
        key: "preview-mock-portal-filter-5",
        username: "carol-qa",
        appId: "com.acme.portal",
        origin: "https://portal.acme.example",
        text: "门户订单列表组合筛选日期范围和客户名称后，刷新浏览器时 URL 参数没有恢复到筛选芯片中。",
        context: { appVersion: "3.1.0", pageLabel: "订单查询" },
        images: [
          { filename: "portal-filter-before.png", bytes: pngLight, source: "capture" },
          { filename: "portal-filter-after.png", bytes: pngAlert, source: "manual" },
        ],
        logs: [],
      },
      {
        key: "preview-mock-plugin-autodiscover-6",
        username: "carol-qa",
        appId: "com.acme.plugin",
        appName: "Acme IDE 插件（自动发现）",
        origin: "https://plugin-beta.acme.example",
        text: "插件在 JetBrains 2025.1 触发反馈弹窗时未对齐右下角边距。",
        context: { appVersion: "0.4.0-beta", pageLabel: "IDE 工具栏" },
        images: [],
        logs: [],
      },
      {
        key: "preview-mock-portal-trash-7",
        username: "dave-disabled",
        appId: "com.acme.portal",
        origin: "https://portal.acme.example",
        text: "重复提交测试反馈（预览回收站只读态与恢复操作展示用）。",
        context: { appVersion: "3.0.2", pageLabel: "测试页" },
        images: [],
        logs: [],
      },
      {
        key: "preview-mock-mobile-upload-8",
        username: "alice",
        appId: "com.acme.mobile",
        origin: "",
        text: "弱网环境下在对话内追传截图，点击重试后仍提示网络波动，希望能看到更明确的重传状态。",
        context: { appVersion: "1.9.1", pageLabel: "反馈详情" },
        images: [{ filename: "weak-network.png", bytes: pngDark, source: "capture" }],
        logs: [{ filename: "network-retry.jsonl", bytes: sampleNetLog, source: "auto" }],
      },
    ];

    for (const sp of specs) {
      const res = await submitFeedback(sp);
      if (res.id) {
        seededIds.push({ key: sp.key, id: res.id, username: sp.username });
        console.log(`[seed] + 反馈: ${sp.key} (${res.id.slice(0, 8)})`);
      } else {
        console.warn(`[seed] ! 提交反馈 ${sp.key} 失败 (${res.status}):`, res.data);
      }
    }

    // 配置不同状态与多轮对话（使用最新 dialogueVersion / lifecycleVersion）
    const byKey = new Map(seededIds.map((x) => [x.key, x]));

    // #1：管理员先问一句，再由 alice 回复，制造「待管理处理」+ 多轮对话
    const f1 = byKey.get("preview-mock-studio-csv-1");
    if (f1) {
      const d1 = await admin.request("GET", `/api/admin/feedback/${f1.id}`);
      await admin.request("POST", `/api/admin/feedback/${f1.id}/messages`, {
        text: "已收到报错栈，麻烦确认一下导出的数据列中是否包含特殊换行符？",
        issueStatusAction: "request_info",
        expectedDialogueVersion: d1.data?.dialogueVersion ?? 0,
      });
      const aliceStudio = await getUserClient("alice", "com.acme.studio", "https://studio.acme.example");
      await aliceStudio?.request(
        "POST",
        `/api/feedback/${f1.id}/messages`,
        {
          text: "是的，备注字段里有大段多行文本，每次都在大约第 40000 行附近卡住。",
        },
        "https://studio.acme.example",
      );
    }

    // #2：设置为等待管理员回复
    const f2 = byKey.get("preview-mock-studio-shortcut-2");
    if (f2) {
      const d2 = await admin.request("GET", `/api/admin/feedback/${f2.id}`);
      await admin.request("POST", `/api/admin/feedback/${f2.id}/issue-status`, {
        issueStatus: "waiting_admin",
        expectedDialogueVersion: d2.data?.dialogueVersion ?? 0,
      });
    }

    // #3：标记为已解决并附处理说明
    const f3 = byKey.get("preview-mock-studio-resolved-3");
    if (f3) {
      const d3 = await admin.request("GET", `/api/admin/feedback/${f3.id}`);
      await admin.request("POST", `/api/admin/feedback/${f3.id}/issue-status`, {
        issueStatus: "resolved",
        resolutionNote: "已在 Studio v2.4.0 修复批量打标后的配额与队列计数未自动刷新问题。",
        expectedDialogueVersion: d3.data?.dialogueVersion ?? 0,
      });
    }

    // #4：管理员请求补充信息 → 待用户补充
    const f4 = byKey.get("preview-mock-mobile-login-4");
    if (f4) {
      const d4 = await admin.request("GET", `/api/admin/feedback/${f4.id}`);
      await admin.request("POST", `/api/admin/feedback/${f4.id}/messages`, {
        text: "方便在外观切换后截一张包含系统状态栏的完整截图吗？",
        issueStatusAction: "request_info",
        expectedDialogueVersion: d4.data?.dialogueVersion ?? 0,
      });
    }

    // #7：移入回收站，便于体验回收站只读态
    const f7 = byKey.get("preview-mock-portal-trash-7");
    if (f7) {
      const d7 = await admin.request("GET", `/api/admin/feedback/${f7.id}`);
      await admin.request("POST", "/api/admin/feedback/lifecycle", {
        action: "trash",
        items: [{ id: f7.id, expectedVersion: d7.data?.lifecycleVersion ?? 0 }],
      });
    }

    // 4. 在创建好所有 dave-disabled 反馈之后再将其置为禁用
    const dave = userMap.get("dave-disabled");
    if (dave?.id) {
      await admin.request("PATCH", `/api/admin/users/${dave.id}`, { enabled: false });
      console.log("[seed] ~ 已将示例账号 dave-disabled 设为禁用态");
    }

    // 5. 为 Acme Studio 创建 1 份已发布更新日志 + 1 份草稿
    const existingCl = await admin.request("GET", "/api/admin/changelog?appId=com.acme.studio");
    if ((existingCl.data?.items ?? []).length === 0) {
      const publishedDraft = await admin.request("POST", "/api/admin/changelog", {
        appId: "com.acme.studio",
        version: "2.4.0",
        releaseDate: "2026-11-28",
        summary: "重构反馈整理与工作台性能，修复批量打标后计数不刷新问题。",
        upgradeNotes: "桌面端升级无需迁移本地工作区；如需使用新日志筛选器请重启一次应用。",
        entries: [
          {
            type: "fixed",
            title: "修复批量操作标签后侧栏与列表计数未及时刷新的问题",
            description: "操作完成会立刻重拉队列数量并保持当前筛选状态。",
            feedbacks: f3 ? [{ feedbackId: f3.id, creditName: "alice" }] : [],
          },
          {
            type: "improved",
            title: "支持在详情页直接检索日志关键字与异常级别",
            description: "长日志附件支持 ERROR/WARN 高亮与一键复制筛选行。",
            feedbacks: [],
          },
          {
            type: "added",
            title: "新增 ⌘K 命令面板直达应用与反馈",
            description: "输入关键字即可快速跳到目标软件队列或反馈详情。",
            feedbacks: [],
          },
        ],
      });
      if (publishedDraft.status === 201 && publishedDraft.data?.id) {
        const pubRes = await admin.request("POST", `/api/admin/changelog/${publishedDraft.data.id}/publish`, {
          expectedRevision: publishedDraft.data.revision,
        });
        if (pubRes.status === 200 || pubRes.status === 201) {
          console.log("[seed] + 更新日志已发布: com.acme.studio v2.4.0");
        } else {
          console.warn(`[seed] ! 发布更新日志 v2.4.0 失败 (${pubRes.status}):`, pubRes.data);
        }
      } else {
        console.warn(`[seed] ! 创建更新日志 v2.4.0 失败 (${publishedDraft.status}):`, publishedDraft.data);
      }

      const nextDraft = await admin.request("POST", "/api/admin/changelog", {
        appId: "com.acme.studio",
        version: "2.5.0",
        releaseDate: "2026-12-01",
        summary: "针对大表格 CSV 导出与弱网图片重传的稳定性优化（草稿）。",
        upgradeNotes: "",
        entries: [
          {
            type: "fixed",
            title: "修复 4 万行以上含换行符 CSV 导出卡在 90% 的流式背压问题",
            description: "改为分块反压写入并在异常时给出可重试提示。",
            feedbacks: f1 ? [{ feedbackId: f1.id, creditName: "alice" }] : [],
          },
          {
            type: "improved",
            title: "弱网环境下附件重传失败保留已编辑文字草稿",
            description: "避免重新打开后丢失回复说明。",
            feedbacks: [],
          },
        ],
      });
      if (nextDraft.status === 201) {
        console.log("[seed] + 更新日志草稿: com.acme.studio v2.5.0");
      } else {
        console.warn(`[seed] ! 创建更新日志草稿 v2.5.0 失败 (${nextDraft.status}):`, nextDraft.data);
      }
    }
  } else {
    console.log("[seed] 示例 mock 反馈已存在，跳过重复提交；账号/软件已补齐。");
  }

  console.log(`\n✅ 完成 mock 数据注入！打开 ${args.base}/admin/ 刷新即可预览。`);
}

main().catch((err) => {
  console.error("[seed] 执行失败:", err);
  process.exit(1);
});
