/**
 * Export `domMax` synchronously so `LazyMotion` initializes immediately without
 * async delay and supports `layoutId` sliding indicators across dashboard shells.
 */
export { domMax as motionFeatures } from "motion/react";
