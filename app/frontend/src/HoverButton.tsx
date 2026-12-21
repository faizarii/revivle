import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";

export type RevealKind = "up" | "down" | "spin" | "pop";

const SPRING_REVEAL = { type: "spring", stiffness: 460, damping: 28, mass: 0.65 } as const;
const SPRING_ICON = { type: "spring", stiffness: 520, damping: 18, mass: 0.6 } as const;

export function HoverRevealIcon({
  show,
  kind = "up",
  size = 17,
  gap = 8,
  children,
}: {
  show: boolean;
  kind?: RevealKind;
  size?: number;
  gap?: number;
  children: ReactNode;
}) {
  const initialInner =
    kind === "up"
      ? { y: 5, rotate: 0 }
      : kind === "down"
        ? { y: -5, rotate: 0 }
        : kind === "spin"
          ? { y: 0, rotate: -145 }
          : { y: 2, rotate: 0 };

  const exitInner =
    kind === "up"
      ? { y: -4, rotate: 0 }
      : kind === "down"
        ? { y: 4, rotate: 0 }
        : kind === "spin"
          ? { y: 0, rotate: 45 }
          : { y: -2, rotate: 0 };

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.span
          key="hover-reveal-icon"
          className="hover-reveal-slot"
          initial={{ width: 0, opacity: 0, scale: 0.6, marginRight: 0 }}
          animate={{ width: size, opacity: 1, scale: 1, marginRight: gap }}
          exit={{ width: 0, opacity: 0, scale: 0.6, marginRight: 0 }}
          transition={SPRING_REVEAL}
        >
          <motion.span
            className="inline-flex items-center justify-center"
            initial={initialInner}
            animate={{ y: 0, rotate: 0 }}
            exit={exitInner}
            transition={SPRING_ICON}
          >
            {children}
          </motion.span>
        </motion.span>
      )}
    </AnimatePresence>
  );
}

export function SpringIconMotion({
  active,
  kind = "pop",
  children,
}: {
  active: boolean;
  kind?: "up" | "down" | "spin" | "expand" | "tilt" | "nudge" | "close" | "pop";
  children: ReactNode;
}) {
  const target = !active
    ? { x: 0, y: 0, scale: 1, rotate: 0 }
    : kind === "up"
      ? { x: 0, y: -2.5, scale: 1.06, rotate: 0 }
      : kind === "down"
        ? { x: 0, y: 2.5, scale: 1.06, rotate: 0 }
        : kind === "spin"
          ? { x: 0, y: 0, scale: 1.08, rotate: -180 }
          : kind === "expand"
            ? { x: 0, y: 0, scale: 1.18, rotate: 0 }
            : kind === "tilt"
              ? { x: 0, y: -1, scale: 1.1, rotate: -12 }
              : kind === "nudge"
                ? { x: 1.5, y: -1.5, scale: 1.08, rotate: 0 }
                : kind === "close"
                  ? { x: 0, y: 0, scale: 1.08, rotate: 90 }
                  : { x: 0, y: -1.5, scale: 1.12, rotate: 0 };

  return (
    <motion.span
      className="inline-flex items-center justify-center"
      animate={target}
      transition={SPRING_ICON}
    >
      {children}
    </motion.span>
  );
}
