import { OverlayFrame } from "./OverlayFrame";

const SHORTCUTS = [
  ["ESC", "关闭面板或离开实验室"],
  ["F", "全屏"],
  ["M", "声音开关"],
  ["R", "重置"],
  ["空格", "暂停或继续"],
  ["1–6", "进入对应实验室"],
  ["H", "帮助"],
];

/**
 * 快捷键说明。只展示当前已经生效的按键。
 */
export function HelpPanel() {
  return (
    <OverlayFrame id="help" kicker="按键" title="帮助">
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
