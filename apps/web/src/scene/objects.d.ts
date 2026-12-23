import type { BufferGeometry, Group, Material, Mesh, MeshPhysicalMaterial, Object3D } from "three";

type Draw = (context: CanvasRenderingContext2D, width: number, height: number) => void;
type Point = [number, number, number];

export const OBJECTS: Record<
  | "wallet" | "esp32" | "esp8266" | "arduino" | "raspberry" | "coin" | "battery" | "coinbox" | "ticket"
  | "charger" | "barrier" | "blocks" | "contract",
  () => Group
>;
export function shop(sign?: string, goods?: () => Object3D): Group;
export const M: Record<
  "black" | "rubber" | "dark" | "slate" | "stone" | "white" | "steel" | "shield" | "gold" | "green" | "leaf" | "rust" | "glow" | "amber" | "resin",
  MeshPhysicalMaterial
>;
export const mat: (color: number, options?: object) => MeshPhysicalMaterial;
export const add: (g: Object3D, geometry: BufferGeometry, m: Material, x?: number, y?: number, z?: number) => Mesh;
export const box: (g: Object3D, w: number, h: number, d: number, m: Material, x?: number, y?: number, z?: number, r?: number) => Mesh;
export const cyl: (g: Object3D, r: number, h: number, m: Material, x?: number, y?: number, z?: number, r2?: number) => Mesh;
export const lathe: (g: Object3D, points: Array<[number, number]>, m: Material, x?: number, y?: number, z?: number) => Mesh;
export const tube: (g: Object3D, points: Point[], r: number, m: Material) => Mesh;
export const paint: (w: number, h: number, draw: Draw, options?: object) => MeshPhysicalMaterial;
export const pcb: (g: Object3D, w: number, d: number, color: number, silk: Draw, holes?: Array<[number, number]>) => void;
export const decalFront: (g: Object3D, w: number, h: number, m: Material, x: number, y: number, z: number) => Mesh;
export const decalTop: (g: Object3D, w: number, d: number, m: Material, x: number, y: number, z: number) => Mesh;
