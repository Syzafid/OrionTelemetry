/**
 * Lazy-loaded Motion feature bundle (`domMax`) so `layoutId` sliding indicators
 * work without inflating the initial synchronous JS bundle.
 */
export const loadMotionFeatures = () => import("motion/react").then((mod) => mod.domMax);
