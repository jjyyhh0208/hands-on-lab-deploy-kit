/*
 * The part of three.js (r187, MIT — https://github.com/mrdoob/three.js) the whack-a-mole quiz uses. tools/game/build-whack-three.mjs bundles and minifies
 * it into labs/ch-copilot-quiz-whack/game/three-lib.js (a classic script: it defines the global THREE with just these names — no CDN, no network).
 * Keep the list below to what labs/ch-copilot-quiz-whack/game/whack-scene.js really calls: every name added here makes the file bigger
 * (the repository allows 1,000,000 bytes per file).
 */
export {
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  SRGBColorSpace,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
