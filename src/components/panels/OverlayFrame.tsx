import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { OverlayId } from "../../types/nexus";
import { Icon } from "../navigation/icons";

type OverlayFrameProps = {
  id: Exclude<OverlayId, "none">;
  kicker: string;
  title: string;
  children: ReactNode;
};

/**
 * 统一的浮层外壳。关闭按钮、遮罩和出现动画都走这一处。
 */
export function OverlayFrame({ id, kicker, title, children }: OverlayFrameProps) {
  const open = useNexusStore((state) => state.activeOverlay === id);
  const reduced = useReducedMotion();
  const close = () => useNexusStore.getState().setOverlay("none");
  const transition = reduced ? { duration: 0 } : { duration: 0.42, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="overlay" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transition}>
          <button className="overlay-backdrop" type="button" aria-label="Close" onClick={close} />
          <motion.section
            className="overlay-panel"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={reduced ? false : { y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { y: 10, opacity: 0 }}
            transition={transition}
          >
            <header className="overlay-head">
              <div>
                <p className="kicker">{kicker}</p>
                <h2>{title}</h2>
              </div>
              <button className="icon-button" type="button" aria-label="Close panel" onClick={close}>
                <Icon name="close" />
              </button>
            </header>
            {children}
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
