import {
  type BufferGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { isSlanted, resolveCuts } from "@/lib/joints";
import { PANEL_COLORS, panelCorners, panelMaterial } from "@/lib/panels";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { cutGeometry, memberMatrix, panelGeometry, profileGeometry } from "./profile3d";

/** The default direction to look from (towards the camera), the same as the 3D view's "3D" preset. */
const ISO: Vec3 = [0.9, 0.75, 1.25];

/**
 * A picture of the model for paper: the same profiles and cuts as the 3D view, drawn off screen on
 * white and returned as a PNG data URL. `from` is the direction the camera looks from (the user's
 * own 3D angle when there is one); the whole model is always fitted into the picture. Null when the
 * browser cannot draw WebGL.
 */
export function renderModelImage(
  members: MemberDraft[],
  profiles: ProfileLite[],
  { width, height, from, panels = [] }: { width: number; height: number; from?: Vec3 | null; panels?: PanelDraft[] },
): string | null {
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const cuts = resolveCuts(members, byCode);
  const scene = new Scene();
  scene.background = new Color("#ffffff");
  scene.add(new HemisphereLight("#ffffff", "#5a5248", 1.3));
  const sun = new DirectionalLight("#ffffff", 1.7);
  sun.position.set(1, 2, 1.5);
  scene.add(sun);
  const fill = new DirectionalLight("#ffffff", 0.6);
  fill.position.set(-1.5, 0.5, -1);
  scene.add(fill);

  const material = new MeshStandardMaterial({ color: "#c3ccd5", metalness: 0.3, roughness: 0.55 });
  const lines = new LineBasicMaterial({ color: "#46505a" });
  const disposables: BufferGeometry[] = [];
  const shapes = new Map<string, BufferGeometry>();
  const points: Vector3[] = [];
  const model = new Group();

  members.forEach((m, i) => {
    const p = byCode.get(m.profileCode);
    const matrix = memberMatrix(m.a, m.b, m);
    if (!p || !matrix) return;
    let base = shapes.get(p.code);
    if (!base) {
      base = profileGeometry(p);
      shapes.set(p.code, base);
      disposables.push(base);
    }
    const geometry = isSlanted(cuts[i]) ? cutGeometry(base, m.a, m.b, cuts[i], m) : base;
    if (geometry !== base) disposables.push(geometry);
    const edges = new EdgesGeometry(geometry, 25);
    disposables.push(edges);
    const piece = new Group();
    piece.matrixAutoUpdate = false;
    piece.matrix.copy(matrix);
    piece.add(new Mesh(geometry, material), new LineSegments(edges, lines));
    model.add(piece);
    // The corners of each piece's box, so the fit below sees the profile's size too.
    const r = Math.max(p.widthMm, p.heightMm) / 2;
    for (const q of [m.a, m.b])
      for (const dx of [-r, r]) for (const dy of [-r, r]) for (const dz of [-r, r]) points.push(new Vector3(q[0] + dx, q[1] + dy, q[2] + dz));
  });
  // Plates, a little see-through so the frame under them still shows.
  const plateMaterials: MeshStandardMaterial[] = [];
  for (const pnl of panels) {
    const geometry = panelGeometry(pnl);
    const edges = new EdgesGeometry(geometry, 25);
    disposables.push(geometry, edges);
    const kind = panelMaterial(pnl.material).kind;
    const mat = new MeshStandardMaterial({
      color: PANEL_COLORS[kind].fill,
      metalness: kind === "drvo" ? 0 : 0.2,
      roughness: 0.7,
      transparent: true,
      opacity: kind === "polikarbonat" ? 0.35 : 0.75,
      depthWrite: false,
    });
    plateMaterials.push(mat);
    model.add(new Mesh(geometry, mat), new LineSegments(edges, lines));
    for (const q of panelCorners(pnl)) points.push(new Vector3(...q));
  }
  scene.add(model);
  model.updateMatrixWorld(true);

  let renderer: WebGLRenderer | null = null;
  try {
    renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch {
    renderer = null;
  }
  if (!renderer || !points.length) {
    disposables.forEach((g) => g.dispose());
    material.dispose();
    plateMaterials.forEach((m) => m.dispose());
    lines.dispose();
    renderer?.dispose();
    return null;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);

  const camera = new PerspectiveCamera(30, width / height, 1, 1_000_000);
  const dir = new Vector3(...(from ?? ISO)).normalize();
  // Looking straight down needs a different "up" than the usual Y.
  camera.up.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.99) camera.up.set(0, 0, -1);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const q of points) {
    min.min(q);
    max.max(q);
  }
  const target = min.clone().add(max).multiplyScalar(0.5);
  let dist = max.clone().sub(min).length() * 2;
  // Fit tightly: move the camera until the model's projection fills ~92% of the picture, then centre it.
  for (let k = 0; k < 4; k++) {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const q of points) {
      const s = q.clone().project(camera);
      x0 = Math.min(x0, s.x);
      x1 = Math.max(x1, s.x);
      y0 = Math.min(y0, s.y);
      y1 = Math.max(y1, s.y);
    }
    const fill = Math.max((x1 - x0) / 2, (y1 - y0) / 2) / 0.92;
    // Shift the target by the projection's off-centre amount, in world units at the target's depth.
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * dist;
    target.addScaledVector(right, ((x0 + x1) / 2) * halfH * camera.aspect).addScaledVector(up, ((y0 + y1) / 2) * halfH);
    dist *= fill;
  }
  camera.position.copy(target).addScaledVector(dir, dist);
  camera.lookAt(target);

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL("image/png");

  disposables.forEach((g) => g.dispose());
  material.dispose();
  plateMaterials.forEach((m) => m.dispose());
  lines.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return url;
}
