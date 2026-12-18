type IconProps = {
  name: "sound" | "mute" | "settings" | "fullscreen" | "close";
};

/**
 * 顶栏使用的小图标，笔画保持统一的 1.4 线宽。
 */
export function Icon({ name }: IconProps) {
  if (name === "sound") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 10h3.2L12 6.2v11.6L7.2 14H4z" />
        <path d="M15.2 9.2a3.6 3.6 0 0 1 0 5.6" />
        <path d="M17.4 7a6.4 6.4 0 0 1 0 10" />
      </svg>
    );
  }
  if (name === "mute") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 10h3.2L12 6.2v11.6L7.2 14H4z" />
        <path d="M16 10l4 4M20 10l-4 4" />
      </svg>
    );
  }
  if (name === "settings") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3.5v2.2M12 18.3v2.2M4.8 6.8l1.6 1.6M17.6 15.6l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.8 17.2l1.6-1.6M17.6 8.4l1.6-1.6" />
      </svg>
    );
  }
  if (name === "close") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 7l10 10M17 7 7 17" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4" />
    </svg>
  );
}
