"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../../lib/utils";
import { ANIMATION_DURATION, EASING } from "@/lib/animations";
import { useReducedMotion } from "@/hooks/useReducedMotion";

const badgeVariants = cva(
  "inline-flex items-center border rounded-md px-2.5 py-0.5 text-xs font-semibold focus:outline-none backdrop-blur-sm",
  {
    variants: {
      variant: {
        default:
          "bg-white/10 border-white/20 text-white shadow",
        secondary:
          "bg-white/10 border-white/20 text-white/80",
        destructive:
          "bg-red-500/20 border-red-500/30 text-red-300 shadow",
        outline: "bg-white/5 border-white/20 text-white/80",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends
    Omit<
      React.HTMLAttributes<HTMLDivElement>,
      "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart" | "onAnimationEnd"
    >,
    VariantProps<typeof badgeVariants> {}

const subscribeNoop = () => () => {};

function Badge({ className, variant, ...props }: BadgeProps) {
  const prefersReducedMotion = useReducedMotion();
  // False on the server and while hydrating, true for client-only mounts, so the
  // SSR markup and the hydration render both start from the settled state.
  const isClientOnlyMount = React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  // Fixed at mount: `initial` must not change on re-render (virtualized lists).
  const [animateOnMount] = React.useState(isClientOnlyMount);
  const shouldAnimate = animateOnMount && !prefersReducedMotion;

  return (
    <motion.div
      className={cn(badgeVariants({ variant }), className)}
      initial={shouldAnimate ? { scale: 0.9, opacity: 0.8 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{
        duration: ANIMATION_DURATION.fast,
        ease: EASING.bounce,
      }}
      {...(props as any)}
    />
  );
}

export { Badge, badgeVariants };
