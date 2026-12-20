/**
 * F2 · T-11：更新日志与开源许可的静态内容。
 * 更新日志在每次发版时同步维护（SOP 增补项）；许可证为依赖清单摘要，
 * 全文以各项目官方仓库为准。
 */

export interface ChangelogEntry {
  version: string;
  date: string;
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2.8.31",
    date: "2026-12-20",
    items: [
      "任务列表支持批量选择与批量编辑，一次修改清单、优先级、截止时间和提醒",
      "循环规则页新增「补齐到期实例」，可手动生成已到期的循环任务",
      "设置新增本地数据库信息面板，显示存储位置、任务与清单数量、结构版本",
      "同步的设备与维护面板新增待上传变更明细与附件同步状态",
      "清理历史版本遗留的无效设置项",
    ],
  },
  {
    version: "2.8.30",
    date: "2026-12-18",
    items: [
      "循环规则卡片显示准确的下次生成时间，并支持立即生成下一次",
      "新增完成并结束后续循环，取消其余待办并停止继续生成",
      "优化循环任务创建预览、暂停态提示和小窗结束流程",
    ],
  },
  {
    version: "2.8.29",
    date: "2026-12-17",
    items: [
      "修复桌面便签透明主题下透出系统标题栏、白边和窗口按钮的问题",
      "修复磨砂便签拖动时颜色变灰或变黑的问题",
      "保持便签标题区点击、拖动、缩放与锁定状态正常",
    ],
  },
  {
    version: "2.8.28",
    date: "2026-12-15",
    items: [
      "修复点击便签后透明窗口变黑的问题",
      "恢复便签点击、激活和拖动结束后的磨砂材质",
      "保留拖动跟手优化并继续隐藏系统标题栏",
      "修复 GitHub 仓库与问题反馈链接无法打开的问题",
      "修复重复消息提示不会自动消失的问题，并优化提示条样式与交互",
    ],
  },
  {
    version: "2.8.27",
    date: "2026-12-14",
    items: [
      "修复磨砂便签快速拖动不跟手、松手位置偏移",
      "修复点击便签后出现标题栏白线、重复窗口按钮和内容遮挡",
      "拖动期间切换轻量实时模糊，松手后恢复原有磨砂效果",
      "优化主窗口标题栏、窗口按钮与 Mica 材质",
    ],
  },
  {
    version: "2.8.26",
    date: "2026-12-13",
    items: [
      "合并未单独发布的 2.8.25 稳定性修复与体验优化",
      "修复桌面便签首次开启、重复启动与窗口恢复问题",
      "新增任务原位删除确认与双击正文打开详情",
      "新增标准/紧凑桌面列表密度，周视图支持折叠",
      "优化通知设置、迷你速记、便签快速添加和日历交互",
    ],
  },
  {
    version: "2.8.24",
    date: "2026-12-12",
    items: [
      "合并未单独发布的 2.8.23 桌面体验改动",
      "修复桌面便签四角裁切、系统边框与磨砂拖动变色",
      "优化便签拖动缩放性能、在线更新界面和同步目录恢复",
      "新增工作日循环，明确循环任务首次日期与锚定语义",
      "精修桌面主题、列表、设置和独立字体配置，内置 HarmonyOS Sans SC",
    ],
  },
  {
    version: "2.8.22",
    date: "2026-12-10",
    items: ["新增任务搜索浮层", "精简桌面导航、任务列表和常用操作入口"],
  },
  {
    version: "2.8.21",
    date: "2026-11-03",
    items: [
      "迷你速记支持「从 X 到 Y」「X 开始」跨天区间",
      "桌面便签新增浅色磨砂主题，并降低磨砂浓度下限",
      "修复开机自启时主窗口闪现",
      "关于页补充 GitHub 仓库与问题反馈入口",
    ],
  },
  {
    version: "2.8.20",
    date: "2026-10-22",
    items: [
      "修复看板任务拖动、键盘落列与失败反馈",
      "修复附件兼容、孤儿附件、幽灵设备和并发同步问题",
      "加固已撤销设备清理、序号冲突重试与同步轮换",
    ],
  },
];

export interface LicenseEntry {
  name: string;
  license: string;
  usage: string;
}

export const LICENSES: LicenseEntry[] = [
  { name: "React", license: "MIT", usage: "界面框架" },
  { name: "Zustand", license: "MIT", usage: "状态管理" },
  { name: "Tailwind CSS", license: "MIT", usage: "样式工具链" },
  { name: "lucide-react", license: "ISC", usage: "图标" },
  { name: "Tauri", license: "MIT / Apache-2.0", usage: "桌面应用壳" },
  { name: "rusqlite", license: "MIT", usage: "本地数据库" },
  { name: "tokio", license: "MIT", usage: "异步运行时" },
  { name: "reqwest", license: "MIT / Apache-2.0", usage: "WebDAV 网络请求" },
  { name: "chrono", license: "MIT / Apache-2.0", usage: "日期与时间" },
  {
    name: "chacha20poly1305 / argon2",
    license: "MIT / Apache-2.0",
    usage: "同步数据加密",
  },
];
