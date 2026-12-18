import { OverlayFrame } from "./OverlayFrame";

const SHORTCUTS = [
  ["ESC", "关闭面板或返回主世界"],
  ["1–6", "跃迁进入对应实验室"],
  ["S", "在实验室中定格快照存入画廊"],
  ["Shift + 滚轮", "缩放首屏中央核心"],
  ["左键拖拽", "旋转首屏核心或环绕实验视角"],
  ["F", "切换全屏"],
  ["M", "全局声音开关"],
  ["R", "重置当前核心或实验参数"],
  ["空格", "暂停或继续渲染"],
  ["H", "打开或关闭快捷键帮助"],
];

/**
 * 快捷键与交互说明面板，集中列出当前全部已生效的操作方式。
 */
export function HelpPanel() {
  return (
    <OverlayFrame id="help" kicker="交互指令" title="快捷键帮助">
      <ul className="shortcut-list">
        {SHORTCUTS.map(([key, label]) => (
          <li key={key}>
            <kbd>{key}</kbd>
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </OverlayFrame>
  );
}
