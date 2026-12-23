import type { Group } from "three";

export interface Pose {
  step?: number;
  walk?: number;
  bow?: number;
  jaw?: number;
  look?: number;
  sway?: number;
  light?: number;
  breathe?: number;
}
export function dino(): Group;
