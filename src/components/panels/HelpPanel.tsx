import { OverlayFrame } from "./OverlayFrame";

const SHORTCUTS = [
  ["ESC", "Close or leave the lab"],
  ["F", "Fullscreen"],
  ["M", "Sound"],
  ["R", "Reset"],
  ["SPACE", "Pause"],
  ["1–6", "Open a lab"],
  ["H", "Help"],
];

/**
 * 快捷键说明。只展示当前已经生效的按键。
 */
export function HelpPanel() {
  return (
    <OverlayFrame id="help" kicker="KEYS" title="HELP">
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
