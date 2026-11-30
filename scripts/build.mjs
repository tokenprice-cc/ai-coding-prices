/**
 * 从 TokenPrice（https://tokenprice.cc）拉各页面的 Markdown 版（/md/index.md、/md/relay/<系列>.md），生成本仓库的 README.md 和 docs/（GitHub Pages 网页）。
 * GitHub Actions 每天跑一次（.github/workflows/sync.yml）；本地也能跑：node scripts/build.mjs
 * 只用 Node 自带的 fetch，不装依赖。
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';

const SITE = 'https://tokenprice.cc';
// 本地验证时可以指向预览地址：TOKENPRICE_SOURCE=http://127.0.0.1:3206 node scripts/build.mjs（生成的链接仍写正式网址）
const SOURCE = (process.env.TOKENPRICE_SOURCE || SITE).replace(/\/+$/, '');
// 仓库地址和网页地址跟着仓库走（Actions 里有 GITHUB_REPOSITORY=账号/仓库名），换账号、改仓库名都不用改代码
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || 'tokenprice-cc/ai-coding-prices').split('/');
const PAGES = `https://${OWNER.toLowerCase()}.github.io/${REPO}/`;

// 2026-11-06 起 TokenPrice 换成新版：Markdown 版统一在 /md/… 下，各系列排行在 /relay/<系列>
const FAMILIES = [
  { slug: 'claude', name: 'Claude' },
  { slug: 'gpt', name: 'GPT（Codex）' },
  { slug: 'gemini', name: 'Gemini' },
  { slug: 'grok', name: 'Grok' },
  { slug: 'deepseek', name: 'DeepSeek' },
  { slug: 'glm', name: '智谱 GLM' },
  { slug: 'kimi', name: 'Kimi' },
  { slug: 'qwen', name: '通义千问 Qwen' },
];
const GUIDES = [
  ['怎么看懂中转站比价榜', '/guide/start-here'],
  ['API 中转站倍率怎么看', '/guide/relay-ratio'],
  ['Claude Code、Codex 怎么接 API 中转站', '/guide/claude-code-relay'],
  ['API 中转站跑路、掺假怎么避开', '/guide/relay-safety'],
  ['API 中转站比价网站有哪些', '/guide/relay-price-sites'],
  ['API 中转站是什么，和官方 API、订阅有什么区别', '/guide/what-is-api-relay'],
  ['API 中转站为什么这么便宜', '/guide/why-relay-cheap'],
  ['中转站掺水、降智怎么测', '/guide/relay-model-check'],
  ['Claude Code 一个月要花多少钱', '/guide/claude-code-monthly-cost'],
  ['1M token 是多少字，词元怎么计费', '/guide/token-billing'],
  ['New API、One API、Sub2API 是什么', '/guide/relay-programs'],
];
/** Claude Code、Codex 专项榜（按工具实际调用的模型单价排） */
const TOOLS = [
  { slug: 'claude-code', name: 'Claude Code' },
  { slug: 'codex', name: 'Codex' },
];
/** README 里 Claude 中转站列前几名；各系列网页列前几名（完整榜单在 TokenPrice 网站上） */
const TOP_README = 20;
const TOP_PAGE = 30;

async function fetchMd(path) {
  const res = await fetch(`${SOURCE}/md${path === '/' ? '/index' : path}.md`, {
    headers: { 'user-agent': `${REPO}-sync (+https://github.com/${OWNER}/${REPO})` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  // 本地验证时把预览地址换回正式网址
  return (await res.text()).replaceAll(SOURCE, SITE);
}

/** 二级标题（以 prefix 开头）下面紧跟的那张表；rows 是保留的数据行数 */
function tableUnder(md, prefix, rows = Infinity) {
  const lines = md.split('\n');
  const start = lines.findIndex(l => l.startsWith(`## ${prefix}`));
  if (start < 0) throw new Error(`没找到“${prefix}”这一节`);
  const table = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (line.startsWith('|')) table.push(line);
    else if (table.length) break;
  }
  return table.slice(0, 2 + rows).join('\n');
}

/** 文件头“> 一句话摘要。来源：…”只取摘要；“- 数据更新：…”这一行取时间 */
const summaryOf = md => (md.match(/^> (.+)$/m)?.[1] ?? '').split('来源：')[0].trim();
const updatedOf = md => (md.match(/^- 数据更新：(.+)$/m)?.[1] ?? '').replace(/（.*$/, '');

const home = await fetchMd('/');
const relays = [];
for (const f of FAMILIES) relays.push({ ...f, path: `/relay/${f.slug}`, md: await fetchMd(`/relay/${f.slug}`) });
const tools = [];
for (const t of TOOLS) tools.push({ ...t, path: `/relay/${t.slug}`, md: await fetchMd(`/relay/${t.slug}`) });
const updated = `${updatedOf(relays[0].md)}（北京时间）`;
const picksUnder = md => (md.includes('## 精选推荐') ? tableUnder(md, '精选推荐') : '');

const intro = [
  `> API 中转站推荐哪家、哪家最便宜？Claude、GPT（Codex）、Gemini、DeepSeek 等 8 个模型系列的中转站按实际倍率排名，另按可用性、收录时长筛出精选推荐，附每百万词元（token）官方价与中转价。数据来自 [TokenPrice](${SITE})（API 中转站比价网站，每小时更新），本仓库每天自动同步一次。`,
  '',
  `数据更新：${updated} · 网页版：[tokenprice.cc](${SITE})`,
];

const body = (relayLink) => [
  '## 各模型系列：今日中转站倍率',
  '',
  tableUnder(home, '各模型系列中转站价格'),
  '',
  '实际倍率 = 充值倍率 × 分组倍率，即官方每 1 美元的用量在中转站要付多少人民币。最低价多是少数几家，参考中位数更稳。',
  '',
  '## Claude：每百万词元价格（人民币）',
  '',
  tableUnder(relays[0].md, '每百万词元价格'),
  '',
  `## Claude 中转站：倍率最低的前 ${TOP_README} 名`,
  '',
  tableUnder(relays[0].md, '榜单', TOP_README),
  '',
  `完整榜单：[${SITE}/relay/claude](${SITE}/relay/claude)`,
  '',
  ...(picksUnder(relays[0].md) ? ['## Claude 中转站精选推荐（可用性 99% 以上、收录满 30 天、价格在中位数 20%–100% 之间）', '', picksUnder(relays[0].md), ''] : []),
  '## 各模型系列中转站推荐排行榜',
  '',
  ...tools.map(t => `- [${t.name} 中转站推荐与价格榜](${relayLink(t)})：${summaryOf(t.md)}`),
  ...relays.map(f => `- [${f.name} 中转站推荐排行榜](${relayLink(f)})：${summaryOf(f.md)}`),
  `- [最新收录的 API 中转站](${SITE}/relay/new) · [最近无法访问的中转站（跑路预警）](${SITE}/relay/offline) · [数据说明](${SITE}/methodology)`,
  '',
  '## 指南',
  '',
  ...GUIDES.map(([title, path]) => `- [${title}](${SITE}${path})`),
  '',
  '## 口径',
  '',
  '- 中转站倍率读自各站公开的定价接口（New API、Sub2API 等），每小时采集；Claude / GPT / Gemini / Grok 低于 0.1x、其他模型低于 0.05x 的体验或引流分组不计入排名。',
  '- 标“官方合作”的中转站与 TokenPrice 有合作或关联关系，固定排第 1，不按倍率排，也不算进最低价和中位数。',
  '- 每百万词元中转价 = 官方美元价 × 该系列的最低 / 中位实际倍率。',
  '',
  '## 来源',
  '',
  `数据来自 [TokenPrice](${SITE}) 的公开页面，转载请注明来源并附链接。价格仅供参考，充值和售后都在各中转站完成，请先小额测试。`,
  '',
];

const readme = [
  '# API 中转站推荐与比价：Claude、GPT、Gemini 中转倍率排行榜（每日更新）',
  '',
  ...intro,
  '',
  `在线浏览（每个模型系列一页）：[${PAGES}](${PAGES})`,
  '',
  ...body(f => `docs/relay/${f.slug}.md`),
].join('\n');

const front = (title, description, permalink) => ['---', `title: "${title}"`, `description: "${description.replace(/"/g, '\\"')}"`, `permalink: ${permalink}`, '---', ''].join('\n');

const indexPage = [
  front('API 中转站推荐与比价：Claude、GPT、Gemini 中转倍率排行榜', 'API 中转站推荐哪家、哪家最便宜：8 个模型系列的中转站实际倍率排名、精选推荐和每百万词元价格，另有 Claude Code、Codex 专项榜，每日同步自 TokenPrice。', '/'),
  ...intro,
  '',
  ...body(f => `relay/${f.slug}/`),
].join('\n');

// GitHub Pages（Jekyll）设置：表格按 GitHub 的写法渲染，自动生成站点地图和搜索引擎标签
const pagesConfig = [
  'title: API 中转站推荐与比价 · 中转倍率排行榜',
  'description: Claude、GPT、Gemini、DeepSeek 等 8 个模型系列的 API 中转站实际倍率与每百万词元价格，每日同步自 TokenPrice（tokenprice.cc）。',
  'lang: zh-CN',
  'markdown: kramdown',
  'kramdown:',
  '  input: GFM',
  'theme: jekyll-theme-primer',
  'plugins:',
  '  - jekyll-sitemap',
  '  - jekyll-seo-tag',
  '',
].join('\n');

await mkdir('docs/relay', { recursive: true });
await writeFile('docs/_config.yml', pagesConfig);
await writeFile('README.md', readme);
await writeFile('docs/index.md', indexPage);
// 已经下线的系列页（旧版有 MiniMax）删掉，免得网页上留着过期数据
await rm('docs/relay/minimax.md', { force: true });
for (const f of relays) {
  const page = [
    front(`${f.name} 中转站推荐排行榜（每日更新）`, summaryOf(f.md), `/relay/${f.slug}/`),
    `# ${f.name} 中转站推荐与排行`,
    '',
    `> ${summaryOf(f.md)}`,
    '',
    `数据更新：${updatedOf(f.md)}（北京时间） · 数据来自 [TokenPrice](${SITE}${f.path})`,
    '',
    ...(picksUnder(f.md) ? [`## ${f.name} 中转站精选推荐`, '', '可用性 99% 以上、收录满 30 天、模型 10 个以上、价格在中位数 20%–100% 之间，按倍率排（按公开数据筛选，不是付费实测）。', '', picksUnder(f.md), ''] : []),
    ...(f.md.includes('## 每百万词元价格') ? ['## 每百万词元价格（人民币）', '', tableUnder(f.md, '每百万词元价格'), ''] : []),
    `## 倍率最低的前 ${TOP_PAGE} 名`,
    '',
    tableUnder(f.md, '榜单', TOP_PAGE),
    '',
    `完整榜单：[${SITE}${f.path}](${SITE}${f.path})`,
    '',
    '实际倍率 = 充值倍率 × 分组倍率，即官方每 1 美元的用量在这家付多少人民币。标“官方合作”的固定排第 1，不参与排名。倍率低不代表是真模型，先小额测试。',
    '',
    '其他榜单：' + [...tools, ...relays].filter(x => x !== f).map(x => `[${x.name}](../${x.slug}/)`).join(' · ') + ' · [返回首页](../../)',
    '',
  ].join('\n');
  await writeFile(`docs/relay/${f.slug}.md`, page);
}
// Claude Code、Codex 专项榜：常用模型价格、精选推荐、按主力模型单价排的前几名
for (const t of tools) {
  const priceTable = t.md.includes(`## ${t.name} 常用模型`) ? tableUnder(t.md, `${t.name} 常用模型`) : '';
  const page = [
    front(`${t.name} 中转站推荐（每日更新）`, summaryOf(t.md), `/relay/${t.slug}/`),
    `# ${t.name} 中转站推荐与价格榜`,
    '',
    `> ${summaryOf(t.md)}`,
    '',
    `数据更新：${updatedOf(t.md)}（北京时间） · 数据来自 [TokenPrice](${SITE}${t.path})`,
    '',
    ...(priceTable ? [`## ${t.name} 常用模型每百万词元价格（人民币）`, '', priceTable, ''] : []),
    ...(picksUnder(t.md) ? [`## ${t.name} 中转站精选推荐`, '', picksUnder(t.md), ''] : []),
    `## 价格最低的前 ${TOP_PAGE} 名`,
    '',
    tableUnder(t.md, '按 ', TOP_PAGE),
    '',
    `完整榜单：[${SITE}${t.path}](${SITE}${t.path})`,
    '',
    '其他榜单：' + [...tools, ...relays].filter(x => x !== t).map(x => `[${x.name}](../${x.slug}/)`).join(' · ') + ' · [返回首页](../../)',
    '',
  ].join('\n');
  await writeFile(`docs/relay/${t.slug}.md`, page);
}
console.log(`ok：${updated}，${relays.length} 个系列`);

