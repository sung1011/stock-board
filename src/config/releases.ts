export interface ReleaseNote {
  version: string;
  date: string;
  /** Concise one-sentence summary of what changed in this update */
  summary: string;
}

/**
 * Newest-first changelog entries.
 * Whenever a new user-facing update ships, prepend a single-sentence entry here
 * so the Notification Bell displays an unread red dot until opened.
 */
export const APP_RELEASES: ReleaseNote[] = [
  {
    version: 'v1.36',
    date: '2026-12-30',
    summary: '支持直接自定义 L1~L4 四档买点价：修改已买档位即时重算 T 均价与 S 止盈卖单，同步 K 线与分时报警，卖出复位后自动清空恢复新买点。',
  },
  {
    version: 'v1.35',
    date: '2026-12-30',
    summary: '重塑 L1~L4 买卖交互：新增 5 档一键切换条、档位行直点记买、止盈框原地改 T 均价，成交弹窗精简为价格优先（股数税费折叠可选）。',
  },
  {
    version: 'v1.34',
    date: '2026-12-30',
    summary: '策略名正式升级为「S7棘轮」，同步更新页面标题、挂单报告、说明书与底层引擎标识，原有 S6/S5 持仓与同步口令无感兼容。',
  },
  {
    version: 'v1.33',
    date: '2026-12-29',
    summary: '策略名正式升级为「S6棘轮」，同步更新页面标题、挂单报告、说明书与底层引擎标识，原有持仓与同步口令无感兼容。',
  },
  {
    version: 'v1.32',
    date: '2026-12-28',
    summary: '修复板块日内等按需模块偶发动态导入失败：优化 SW 静态资源缓存、增加断网自动重试、真正可恢复的「重试」与发版后自动无感刷新。',
  },
  {
    version: 'v1.31',
    date: '2026-12-27',
    summary: '共享现金池支持直接照抄券商 App「总资产」或「可用资金」自动换算（联动下方持仓实时扣减），并在策略页新增 50% 保护红线一键建议。',
  },
  {
    version: 'v1.30',
    date: '2026-12-27',
    summary: '彻底拆分个人配置与策略配置：设置弹窗改为「策略规则 | 同步与数据」纯双页签，个人持仓弹窗移除策略锚点，右侧栏拆为两张独立色系卡片。',
  },
  {
    version: 'v1.29',
    date: '2026-12-27',
    summary: '新增「快速对账持仓」同屏录入，填券商总股数自动拆 T 仓反推 L0~L4 档位与估算均价，并用蓝/琥珀色清晰区分个人配置与策略配置。',
  },
  {
    version: 'v1.28',
    date: '2026-12-27',
    summary: '精简顶部工具栏：外露高频「08:40 挂单」，将回测、沙盘、台账、成本归零、说明书与安装 App 统一收敛至「工具」分组下拉菜单。',
  },
  {
    version: 'v1.27',
    date: '2026-12-27',
    summary: '点击「+」可正常打开选股与搜索弹窗浏览标的，点击具体股票的「+ 添加」或直接添加代码时再弹出付费内容提示。',
  },
  {
    version: 'v1.26',
    date: '2026-12-27',
    summary: '初始主题色改为自动跟随系统深色/浅色模式，并在页面首屏渲染前生效，手动切换后仍会记住个人偏好。',
  },
  {
    version: 'v1.25',
    date: '2026-12-27',
    summary: '当前版本锁定中国平安与招商银行两只核心持仓，暂不开启标的增删变更；点击「+」新增股票时将弹出付费内容提示。',
  },
  {
    version: 'v1.24',
    date: '2026-12-27',
    summary: '右侧策略栏新增「含息含 T 成本归零」进度条心态锚：自动叠加台账分红与做 T 盈亏、支持底仓成本一键校准，并提供全组合逐年归零全景曲线。',
  },
  {
    version: 'v1.23',
    date: '2026-12-27',
    summary: '回测新增「除息填权」规律统计：拉取近10年历次派息与日线，量化填权率、中位用时、D5/D10贴权深度、T-10~T+30轨迹图与铁律4静默等待天数。',
  },
  {
    version: 'v1.22',
    date: '2026-12-27',
    summary: '主视图新增「性价比」横向排位雷达：五维雷达叠图、估值温度×股息率象限图、四套打分偏好切换、全持仓排位榜与新增资金智能分配模拟器。',
  },
  {
    version: 'v1.21',
    date: '2026-12-27',
    summary: '回测新增「组合联合回测」页签：支持多股共享现金池联合回测、N×N 相关性热力图与同跌共振率、跨股救命子弹预留审计及个股贡献拆解。',
  },
  {
    version: 'v1.20',
    date: '2026-12-27',
    summary: '新增「情景沙盘」推演器：基于真实持仓与共享现金池，支持预设与滑块推演未来阴跌/V反/深熊路径、全组合共振压测、摊薄均价与回本门槛。',
  },
  {
    version: 'v1.19',
    date: '2026-12-27',
    summary: '回测新增「全历史滚动体检」：补拉近10年日线，滚动测试1/2/3/5年期任意开局胜率、年化、夏普与L1~L4频次，支持一键下钻明细。',
  },
  {
    version: 'v1.18',
    date: '2026-12-27',
    summary: '重磅体验升级：图表增量刷新不再重置缩放、新增实盘成交台账（含税费微调与一键撤销）、除息一键调价、跨设备二维码同步、按需懒加载及手机端 PWA 适配。',
  },
  {
    version: 'v1.17',
    date: '2026-12-27',
    summary: '图表右侧补齐卖点提示：T 仓空仓时显示淡蓝「预S (L1+4%)」参考线，并同步标注 R4 过热减仓价（DY<3.2%）与黄金坑价，不挤压 K 线。',
  },
  {
    version: 'v1.16',
    date: '2026-12-27',
    summary: '主界面新增「回测」直达按钮，回测弹框标题支持自由输入起止日期并切换「至今」，默认回测近 1 年且自动持久化起止区间。',
  },
  {
    version: 'v1.15',
    date: '2026-12-27',
    summary: '「板块日内」接入 IndexedDB 持久化缓存（SWR 秒开），休市与周末再次打开直接复用本地分时曲线，零重复拉取分时接口。',
  },
  {
    version: 'v1.14',
    date: '2026-12-27',
    summary: '同步 Colab 最新 S5-Pro × R4-Reserve 策略：升级「干净年度股息率」防 365D 重叠虚高，并新增在途马丁「预留救命子弹」安全审计。',
  },
  {
    version: 'v1.13',
    date: '2026-12-27',
    summary: '设置页新增「初始化」按钮（含二次确认），支持一键清除全部缓存并恢复初始默认持仓与策略参数。',
  },
  {
    version: 'v1.12',
    date: '2026-12-27',
    summary: '新增 IndexedDB 本地行情持久化缓存，同交易日与周末再次打开秒开且零重复拉取历史 K 线，设置页支持一键清空重拉。',
  },
  {
    version: 'v1.11',
    date: '2026-12-27',
    summary: '新增「月线」周期视图，支持 10 年+ 连续月 K 线、5/20/60 月均线、多股同屏月线与点击月 K 回测买点。',
  },
  {
    version: 'v1.10',
    date: '2026-12-27',
    summary: '点击日/周线 K 线或成交量柱弹出菜单，支持「回测买点」一键查看收益成绩、净值对比与完整交易流水。',
  },
  {
    version: 'v1.9',
    date: '2026-12-27',
    summary: '买卖点悬停提示改为在指标行下方悬浮展示，同时保留均线/PB 数值且图表零跳动。',
  },
  {
    version: 'v1.8',
    date: '2026-12-27',
    summary: '分时与 5 日图底栏新增买卖线状态说明，T 仓空仓时明确提示无卖出线原因及生成条件。',
  },
  {
    version: 'v1.7',
    date: '2026-12-27',
    summary: '精简顶部工具栏，移除重复的加股/减股按钮，统一收口在左侧持仓看板操作。',
  },
  {
    version: 'v1.6',
    date: '2026-12-27',
    summary: '新增版本更新红点通知与一句话更新说明，并在持仓看板补齐「减股」移出入口。',
  },
  {
    version: 'v1.5',
    date: '2026-12-27',
    summary: '新增「板块日内」视图，支持申万 31 行业与 22 个红利/风口主题涨幅榜、多线分时对比及 Top 6 缩略墙。',
  },
  {
    version: 'v1.4',
    date: '2026-12-27',
    summary: '优化日/周线悬停体验：悬停 B/S 买卖日时原地替换均线与副图指标行，彻底消除图表跳动。',
  },
  {
    version: 'v1.3',
    date: '2026-12-27',
    summary: '新增分时与 5 日日内线，支持在分时图画出 B/S 挂单线、穿线点位标记与盘中声音/通知报警。',
  },
  {
    version: 'v1.2',
    date: '2026-12-27',
    summary: '副图底部新增股息率/PB/股债利差/估值温度/PE/MACD 切换页签，并升级图标与手机 PWA 支持。',
  },
];

export const LATEST_RELEASE: ReleaseNote = APP_RELEASES[0];

/**
 * Returns true if the user has not yet viewed the latest app release.
 */
export function hasUnseenRelease(seenVersion: string | null): boolean {
  if (!LATEST_RELEASE) return false;
  return seenVersion !== LATEST_RELEASE.version;
}

/**
 * Checks whether a specific release note is newer than the user's last-seen version.
 */
export function isReleaseNew(version: string, seenVersion: string | null): boolean {
  if (!seenVersion) return version === LATEST_RELEASE.version;
  const targetIdx = APP_RELEASES.findIndex((r) => r.version === version);
  const seenIdx = APP_RELEASES.findIndex((r) => r.version === seenVersion);
  if (targetIdx < 0) return false;
  if (seenIdx < 0) return targetIdx === 0;
  return targetIdx < seenIdx;
}
