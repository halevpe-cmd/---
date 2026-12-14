import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CLASSROOM_STUDENTS } from '../data/scenarios';
import { StudentAction, StudentProfile } from '../types/simulation';

interface StudentRig {
  profile: StudentProfile;
  root: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  noteMesh: THREE.Mesh;
  pencilMesh: THREE.Mesh;
  leftEyebrow: THREE.Mesh;
  rightEyebrow: THREE.Mesh;
  mouthMesh: THREE.Mesh;
  currentAction: StudentAction;
  phaseOffset: number;
  highlightRing: THREE.Mesh;
  disruptionCircle: THREE.Mesh;
  studentBodyGroup: THREE.Group;
}

export type DemoTeacherPose =
  | 'scene2_calm_address'
  | 'scene3_board_start'
  | 'scene4_walk_teach'
  | 'scene5_desk_boundary'
  | 'scene6_praise_itai'
  | 'scene7_praise_class'
  | 'scene8_offer_choice'
  | 'scene9_resume_teach';

export interface DemoTeacherState {
  pose: DemoTeacherPose;
  smileIntensity: number;
}

interface DemoTeacherRig {
  root: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  rightForeArmPivot: THREE.Group;
  mouthMesh: THREE.Mesh;
  leftEyebrow: THREE.Mesh;
  rightEyebrow: THREE.Mesh;
}

export interface ClassroomSceneOptions {
  container: HTMLElement;
  students?: StudentProfile[];
  includeEmptyFocusDesk?: boolean;
  enableDemoTeacher?: boolean;
  onWebGLContextLost?: () => void;
  onSelectStudent?: (studentId: string) => void;
}

// Pre-allocated math helpers (zero GC in render loop)
const _lookTarget = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createWoodPlankTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c49a6c';
  ctx.fillRect(0, 0, 512, 512);

  const plankHeight = 64;
  for (let row = 0; row < 8; row++) {
    const y = row * plankHeight;
    const toneShift = (row % 3) * 7 - 7;
    ctx.fillStyle = `rgb(${194 + toneShift}, ${152 + toneShift}, ${106 + toneShift})`;
    ctx.fillRect(0, y, 512, plankHeight - 2);

    // Subtle grain streaks
    ctx.strokeStyle = 'rgba(110, 74, 42, 0.14)';
    ctx.lineWidth = 1.5;
    for (let g = 0; g < 6; g++) {
      ctx.beginPath();
      const gy = y + 8 + g * 9;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + ((row + g) % 2 === 0 ? 3 : -3), 340, gy - 2, 512, gy + 1);
      ctx.stroke();
    }

    // Plank seam
    ctx.fillStyle = 'rgba(72, 46, 25, 0.35)';
    ctx.fillRect(0, y + plankHeight - 2, 512, 2);
    const seamX = ((row * 173 + 90) % 420) + 40;
    ctx.fillRect(seamX, y, 2, plankHeight);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 5);
  texture.anisotropy = anisotropy;
  return texture;
}

function createChalkboardTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Deep slate-green chalkboard with subtle chalk dust
  const grad = ctx.createLinearGradient(0, 0, 1024, 512);
  grad.addColorStop(0, '#1f362c');
  grad.addColorStop(0.5, '#253f33');
  grad.addColorStop(1, '#1d3228');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle chalk smudge clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.arc(80 + (i * 53) % 900, 90 + (i * 79) % 350, 48 + (i % 4) * 18, 0, Math.PI * 2);
    ctx.fill();
  }

  // Top header in Hebrew
  ctx.fillStyle = 'rgba(248, 246, 238, 0.92)';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('בס״ד · שיעור חומש ורש״י — כיתה ה׳', 512, 74);

  // Divider line
  ctx.strokeStyle = 'rgba(248, 246, 238, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(90, 96);
  ctx.lineTo(934, 96);
  ctx.stroke();

  // Left & Right columns of classroom notes
  ctx.textAlign = 'right';
  ctx.font = '28px Georgia, serif';
  ctx.fillStyle = 'rgba(242, 238, 224, 0.88)';
  ctx.fillText('א. פסוק י״ב — פירוש רש״י', 900, 160);
  ctx.font = '24px Georgia, serif';
  ctx.fillStyle = 'rgba(222, 235, 225, 0.78)';
  ctx.fillText('מה קשה לרש״י בפסוק?', 900, 210);
  ctx.fillText('תירוץ א׳: כפילות הלשון', 900, 255);
  ctx.fillText('תירוץ ב׳: סמיכות הפרשיות', 900, 300);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(250, 232, 180, 0.9)';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('דרך ארץ וריכוז בשיעור', 410, 160);
  ctx.font = '23px Georgia, serif';
  ctx.fillStyle = 'rgba(235, 242, 238, 0.84)';
  ctx.fillText('1. עיניים בתוך הספר', 410, 210);
  ctx.fillText('2. הקשבה לחברותא ולרבי', 410, 252);
  ctx.fillText('3. הצבעה מסודרת לפני תשובה', 410, 294);
  ctx.fillText('4. דיבור בנחת ובכבוד', 410, 336);

  // Diagram box on board
  ctx.strokeStyle = 'rgba(250, 232, 180, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(360, 355, 300, 92);
  ctx.textAlign = 'center';
  ctx.font = '22px Georgia, serif';
  ctx.fillStyle = 'rgba(250, 232, 180, 0.9)';
  ctx.fillText('פסוק  ←  שאלה  ←  רש״י', 510, 410);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

function createSeferPageTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fbf7ec';
  ctx.fillRect(0, 0, 256, 256);

  // Center text block + Rashi commentary lines
  ctx.fillStyle = '#2d261e';
  for (let y = 24; y < 228; y += 11) {
    const inset = y < 120 ? 36 : 20;
    const width = 256 - inset * 2;
    ctx.fillRect(inset, y, width, 4);
  }
  ctx.strokeStyle = '#d8cfb8';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 240, 240);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

export class ClassroomScene {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  private studentRigs: StudentRig[] = [];
  private studentMap = new Map<string, StudentRig>();

  // Teacher proximity state: 5.0 ft (front seat) -> 1.0 ft (back of classroom / toward student)
  private targetProximityFeet = 5.0;
  private currentCameraZ = -4.55;
  private currentCameraX = 0;
  private currentLookX = 0;
  private focusRow = 3;
  private focusCenterX = 0;
  private focusCenterZ = 2.2;
  private manualLookYaw = 0;
  private manualLookPitch = -0.08;
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private focusStudentIds = new Set<string>();
  private studentsList: StudentProfile[];
  private includeEmptyFocusDesk: boolean;
  private focusDeskPosition = { x: 2.65, z: -3.35 };

  // Optional 3D Model Teacher (used during Lesson Flow Scenes 2-9 Demonstration)
  private demoTeacher: DemoTeacherRig | null = null;
  private demoTeacherMode: 'demo' | 'practice' = 'practice';
  private demoTeacherState: DemoTeacherState = {
    pose: 'scene2_calm_address',
    smileIntensity: 0.45,
  };
  private demoTeacherPosX = 0;
  private demoTeacherPosZ = -3.35;
  private demoTeacherRotY = 0;
  private currentCameraY = 1.56;
  private currentLookY = 0.94;
  private currentLookZ = 2.2;

  private disposables: Array<{ dispose: () => void }> = [];
  private onSelectStudent?: (studentId: string) => void;

  constructor(options: ClassroomSceneOptions) {
    this.container = options.container;
    this.studentsList = options.students ?? CLASSROOM_STUDENTS;
    this.includeEmptyFocusDesk = Boolean(options.includeEmptyFocusDesk);
    this.onSelectStudent = options.onSelectStudent;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xefe9dc);
    this.scene.fog = new THREE.FogExp2(0xefe9dc, 0.032);

    const width = Math.max(320, this.container.clientWidth || 800);
    const height = Math.max(240, this.container.clientHeight || 520);

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 45);
    this.camera.position.set(0, 1.54, this.currentCameraZ);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    this.container.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      options.onWebGLContextLost?.();
    });

    // Studio/Interior RoomEnvironment for natural PBR reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.disposables.push(envTex);
    pmrem.dispose();

    this.setupLighting();
    this.buildClassroomArchitecture();
    if (options.enableDemoTeacher) {
      this.buildDemoTeacher();
    }
    this.buildStudents();
    this.bindInteractions(canvas);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.startLoop();
  }

  private setupLighting() {
    // Cool-warm interior fill
    const hemi = new THREE.HemisphereLight(0xfef9ee, 0x8b6f4e, 0.72);
    hemi.position.set(0, 5, 0);
    this.scene.add(hemi);

    // Warm morning sun from left tall windows
    const sunKey = new THREE.DirectionalLight(0xfff1d6, 1.45);
    sunKey.position.set(-7.5, 5.2, -1.5);
    sunKey.castShadow = !this.isSoftwareGl;
    sunKey.shadow.mapSize.width = 1024;
    sunKey.shadow.mapSize.height = 1024;
    sunKey.shadow.camera.near = 1;
    sunKey.shadow.camera.far = 22;
    sunKey.shadow.camera.left = -6.5;
    sunKey.shadow.camera.right = 6.5;
    sunKey.shadow.camera.top = 6.5;
    sunKey.shadow.camera.bottom = -6.5;
    sunKey.shadow.bias = -0.0005;
    sunKey.shadow.normalBias = 0.02;
    this.scene.add(sunKey);

    // Soft opposite interior bounce light
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.42);
    fill.position.set(6, 3.8, 3);
    this.scene.add(fill);
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildClassroomArchitecture() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const woodTex = this.track(createWoodPlankTexture(maxAniso));
    const boardTex = this.track(createChalkboardTexture(maxAniso));

    // Floor
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: woodTex,
        roughness: 0.76,
        metalness: 0.04,
      })
    );
    const floor = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 14)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Ceiling
    const ceilingMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.92, metalness: 0 })
    );
    const ceiling = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 14)), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.85;
    this.scene.add(ceiling);

    // Walls
    const wallMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf1eadb, roughness: 0.9, metalness: 0 })
    );
    const wainscotMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x8d633d, roughness: 0.68, metalness: 0.04 })
    );

    // Front wall (behind students' gaze, actually at +Z = +4.8m? Wait: let's orient the classroom!)
    // IMPORTANT: Let's verify camera orientation!
    // Teacher starts at front (z = -4.6) looking toward +Z (at students facing -Z toward teacher)!
    // That way, as teacher gets closer to computer, camera walks from z = -4.6 toward z = +2.1 (back of class)!
    // So the BACK WALL is at z = +4.6, and the FRONT CHALKBOARD WALL is at z = -6.2 (behind the teacher's front seat).
    // Students face -Z (toward the teacher & front lectern), so from z = -4.6 you see ALL 12 boys' faces clearly!
    // And as you walk down the center aisle toward z = +1.9, you pass Row 1 (-2.2), Row 2 (0.0), and arrive right by Row 3 (+2.2)!

    // Back wall (+Z = 4.6)
    const backWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 4)), wallMat);
    backWall.position.set(0, 1.9, 4.6);
    backWall.rotation.y = Math.PI;
    backWall.receiveShadow = true;
    this.scene.add(backWall);

    // Back wall wooden wainscoting
    const backWainscot = new THREE.Mesh(this.track(new THREE.BoxGeometry(11, 1.05, 0.08)), wainscotMat);
    backWainscot.position.set(0, 0.525, 4.56);
    this.scene.add(backWainscot);

    // Back wall bulletin board / Hebrew middos poster
    const posterMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.78 })
    );
    const backBoard = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.2, 1.2, 0.05)), posterMat);
    backBoard.position.set(0, 2.05, 4.54);
    this.scene.add(backBoard);

    const frameMat = this.track(new THREE.MeshStandardMaterial({ color: 0x6c492c, roughness: 0.6 }));
    const boardFrame = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.34, 1.34, 0.03)), frameMat);
    boardFrame.position.set(0, 2.05, 4.55);
    this.scene.add(boardFrame);

    // Front wall (-Z = -6.3) behind teacher lectern (visible if user orbits around!)
    const frontWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 4)), wallMat);
    frontWall.position.set(0, 1.9, -6.3);
    this.scene.add(frontWall);

    const chalkboard = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(4.6, 1.9)),
      this.track(new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.85 }))
    );
    chalkboard.position.set(0, 2.05, -6.26);
    this.scene.add(chalkboard);

    // Left wall (-X = -4.6) with 3 sunlit classroom windows
    const leftWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11.5, 4)), wallMat);
    leftWall.position.set(-4.6, 1.9, -0.8);
    leftWall.rotation.y = Math.PI / 2;
    this.scene.add(leftWall);

    const leftWainscot = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.08, 1.05, 11.5)), wainscotMat);
    leftWainscot.position.set(-4.56, 0.525, -0.8);
    this.scene.add(leftWainscot);

    const windowGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff8e7,
        emissive: 0xffefc8,
        emissiveIntensity: 0.55,
        roughness: 0.2,
      })
    );

    [-2.4, 0.2, 2.8].forEach((wz) => {
      const winFrame = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.1, 1.75, 1.5)), frameMat);
      winFrame.position.set(-4.55, 2.15, wz);
      this.scene.add(winFrame);

      const pane = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.12, 1.55, 1.32)), windowGlassMat);
      pane.position.set(-4.54, 2.15, wz);
      this.scene.add(pane);
    });

    // Right wall (+X = +4.6) with Aron Seforim (bookcases filled with Talmud/Chumash volumes)
    const rightWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11.5, 4)), wallMat);
    rightWall.position.set(4.6, 1.9, -0.8);
    rightWall.rotation.y = -Math.PI / 2;
    this.scene.add(rightWall);

    const rightWainscot = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.08, 1.05, 11.5)), wainscotMat);
    rightWainscot.position.set(4.56, 0.525, -0.8);
    this.scene.add(rightWainscot);

    // Build two wooden Seforim bookcases along right wall
    const bookColors = [0x2a1b18, 0x1c2c4c, 0x4c1d24, 0x26382b, 0x3b2a1e];
    const bookMats = bookColors.map((c) =>
      this.track(new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, metalness: 0.05 }))
    );

    [-1.4, 1.4].forEach((bz) => {
      const caseGroup = new THREE.Group();
      caseGroup.position.set(4.25, 0, bz);

      const backPanel = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.45, 2.35, 1.9)), wainscotMat);
      backPanel.position.set(0.1, 1.175, 0);
      backPanel.castShadow = true;
      backPanel.receiveShadow = true;
      caseGroup.add(backPanel);

      for (let shelf = 0; shelf < 4; shelf++) {
        const sy = 0.48 + shelf * 0.52;
        const plank = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.48, 0.04, 1.88)), frameMat);
        plank.position.set(0.08, sy, 0);
        caseGroup.add(plank);

        // Seforim volumes on shelf
        for (let b = 0; b < 11; b++) {
          const bh = 0.28 + ((b + shelf) % 3) * 0.04;
          const book = new THREE.Mesh(
            this.track(new THREE.BoxGeometry(0.24, bh, 0.11)),
            bookMats[(b + shelf) % bookMats.length]
          );
          book.position.set(0.02, sy + 0.02 + bh / 2, -0.78 + b * 0.15);
          caseGroup.add(book);
        }
      }

      this.scene.add(caseGroup);
    });

    // Overhead warm ceiling light fixtures
    const fixtureMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xfff5dc,
        emissiveIntensity: 0.65,
        roughness: 0.3,
      })
    );
    [-1.6, 1.4].forEach((fz) => {
      [-1.7, 1.7].forEach((fx) => {
        const panel = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.1, 0.06, 0.36)), fixtureMat);
        panel.position.set(fx, 3.81, fz);
        this.scene.add(panel);
      });
    });

    // Teacher's wooden lectern / Shtender at front-left (-1.2, 0, -4.1)
    const shtender = new THREE.Group();
    shtender.position.set(-1.35, 0, -4.0);
    const shtBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.65, 0.06, 0.5)), wainscotMat);
    shtBase.position.y = 0.03;
    const shtPost = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.14, 1.05, 0.14)), wainscotMat);
    shtPost.position.y = 0.55;
    const shtTop = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.72, 0.05, 0.52)), frameMat);
    shtTop.position.y = 1.08;
    shtTop.rotation.x = 0.22;
    shtender.add(shtBase, shtPost, shtTop);
    this.scene.add(shtender);
  }

  private buildDemoTeacher() {
    const root = new THREE.Group();
    root.position.set(0, 0, -3.35);
    root.visible = false;

    const coatMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.78 })
    );
    const shirtMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xfafaf8, roughness: 0.84 })
    );
    const skinMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf1c7a5, roughness: 0.72 })
    );
    const beardMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.88 })
    );
    const kippahMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.94 })
    );
    const eyeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x171310, roughness: 0.25 })
    );

    [-0.1, 0.1].forEach((lx) => {
      const leg = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.13, 0.82, 0.14)), coatMat);
      leg.position.set(lx, 0.42, 0);
      leg.castShadow = true;
      root.add(leg);
    });

    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.84, 0);
    root.add(torsoPivot);

    const coat = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.44, 0.62, 0.24)), coatMat);
    coat.position.set(0, 0.31, 0);
    coat.castShadow = true;
    torsoPivot.add(coat);

    const shirtFront = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.14, 0.38, 0.25)), shirtMat);
    shirtFront.position.set(0, 0.41, 0.004);
    torsoPivot.add(shirtFront);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.64, 0);
    torsoPivot.add(headPivot);

    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.145, 18, 16)), skinMat);
    head.position.set(0, 0.14, 0);
    head.scale.set(0.92, 1.06, 0.96);
    head.castShadow = true;
    headPivot.add(head);

    const beard = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.16, 0.13, 0.11)), beardMat);
    beard.position.set(0, 0.04, 0.085);
    headPivot.add(beard);

    const kippah = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.138, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.38)),
      kippahMat
    );
    kippah.position.set(0, 0.185, -0.02);
    kippah.rotation.x = -0.25;
    headPivot.add(kippah);

    [-0.046, 0.046].forEach((ex) => {
      const eye = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.014, 8, 8)), eyeMat);
      eye.position.set(ex, 0.155, 0.132);
      headPivot.add(eye);
    });

    const browGeo = this.track(new THREE.BoxGeometry(0.036, 0.009, 0.01));
    const leftEyebrow = new THREE.Mesh(browGeo, beardMat);
    leftEyebrow.position.set(-0.046, 0.182, 0.135);
    const rightEyebrow = new THREE.Mesh(browGeo, beardMat);
    rightEyebrow.position.set(0.046, 0.182, 0.135);
    headPivot.add(leftEyebrow, rightEyebrow);

    const mouthMesh = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.048, 0.011, 0.012)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xa85549, roughness: 0.6 }))
    );
    mouthMesh.position.set(0, 0.095, 0.138);
    headPivot.add(mouthMesh);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(0.26, 0.56, 0);
    const lUpper = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.1, 0.28, 0.1)), coatMat);
    lUpper.position.set(0, -0.13, 0);
    lUpper.castShadow = true;
    const lFore = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.09, 0.26, 0.09)), coatMat);
    lFore.position.set(0, -0.37, 0.03);
    const lHand = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.045, 10, 10)), skinMat);
    lHand.position.set(0, -0.51, 0.05);
    leftArmPivot.add(lUpper, lFore, lHand);
    torsoPivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(-0.26, 0.56, 0);
    torsoPivot.add(rightArmPivot);

    const rUpper = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.1, 0.26, 0.1)), coatMat);
    rUpper.position.set(0, -0.12, 0);
    rUpper.castShadow = true;
    rightArmPivot.add(rUpper);

    const rightForeArmPivot = new THREE.Group();
    rightForeArmPivot.position.set(0, -0.25, 0);
    rightArmPivot.add(rightForeArmPivot);

    const rFore = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.09, 0.25, 0.09)), coatMat);
    rFore.position.set(0, -0.12, 0);
    rFore.castShadow = true;
    rightForeArmPivot.add(rFore);

    const rHand = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.045, 10, 10)), skinMat);
    rHand.position.set(0, -0.26, 0.02);
    rightForeArmPivot.add(rHand);

    this.scene.add(root);
    this.demoTeacher = {
      root,
      torsoPivot,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      rightForeArmPivot,
      mouthMesh,
      leftEyebrow,
      rightEyebrow,
    };
  }

  private buildStudents() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const pageTex = this.track(createSeferPageTexture(maxAniso));

    const deskWoodMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xb7834e, roughness: 0.62, metalness: 0.04 })
    );
    const deskLegMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3f3a36, roughness: 0.45, metalness: 0.55 })
    );
    const trousersMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.85, metalness: 0.02 })
    );
    const kippahMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.94, metalness: 0.02 })
    );
    const tzitzitMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.9 })
    );
    const skinMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf1c7a5, roughness: 0.72, metalness: 0.02 })
    );
    const eyeMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1c1714, roughness: 0.3 }));
    const seferCoverMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x4b1f22, roughness: 0.65, metalness: 0.08 })
    );
    const pageMat = this.track(
      new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.9 })
    );
    const pencilMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.55 })
    );
    const noteMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xfefce8, roughness: 0.9 })
    );

    const deskTopGeo = this.track(new THREE.BoxGeometry(0.92, 0.045, 0.56));
    const deskLegGeo = this.track(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8));
    const seatGeo = this.track(new THREE.BoxGeometry(0.74, 0.04, 0.38));
    const seatBackGeo = this.track(new THREE.BoxGeometry(0.72, 0.34, 0.035));

    if (this.includeEmptyFocusDesk) {
      const focusDeskRoot = new THREE.Group();
      focusDeskRoot.position.set(this.focusDeskPosition.x, 0, this.focusDeskPosition.z);
      const fdTop = new THREE.Mesh(deskTopGeo, deskWoodMat);
      fdTop.position.set(0, 0.73, -0.32);
      fdTop.castShadow = true;
      fdTop.receiveShadow = true;
      focusDeskRoot.add(fdTop);
      [
        [-0.38, -0.54],
        [0.38, -0.54],
        [-0.38, -0.1],
        [0.38, -0.1],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(deskLegGeo, deskLegMat);
        leg.position.set(lx, 0.36, lz);
        leg.castShadow = true;
        focusDeskRoot.add(leg);
      });
      const fdSeat = new THREE.Mesh(seatGeo, deskWoodMat);
      fdSeat.position.set(0, 0.42, 0.18);
      fdSeat.castShadow = true;
      const fdBack = new THREE.Mesh(seatBackGeo, deskWoodMat);
      fdBack.position.set(0, 0.68, 0.36);
      fdBack.castShadow = true;
      const fdRing = new THREE.Mesh(
        this.track(new THREE.RingGeometry(0.48, 0.54, 32)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: 0x1e3a8a,
            transparent: true,
            opacity: 0.28,
            side: THREE.DoubleSide,
          })
        )
      );
      fdRing.rotation.x = -Math.PI / 2;
      fdRing.position.set(0, 0.015, 0.05);
      focusDeskRoot.add(fdSeat, fdBack, fdRing);
      this.scene.add(focusDeskRoot);
    }

    this.studentsList.forEach((profile, index) => {
      const root = new THREE.Group();
      root.position.set(profile.x, 0, profile.z);
      // Students face -Z (toward the front teacher lectern)
      root.userData = { studentId: profile.id };

      // 1. Wooden Desk (positioned slightly in front of student, toward -Z)
      const deskZ = -0.32;
      const deskTop = new THREE.Mesh(deskTopGeo, deskWoodMat);
      deskTop.position.set(0, 0.73, deskZ);
      deskTop.castShadow = true;
      deskTop.receiveShadow = true;
      root.add(deskTop);

      [
        [-0.38, deskZ - 0.22],
        [0.38, deskZ - 0.22],
        [-0.38, deskZ + 0.22],
        [0.38, deskZ + 0.22],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(deskLegGeo, deskLegMat);
        leg.position.set(lx, 0.36, lz);
        leg.castShadow = true;
        root.add(leg);
      });

      // Chair behind desk (+Z relative to desk)
      const chairSeat = new THREE.Mesh(seatGeo, deskWoodMat);
      chairSeat.position.set(0, 0.42, 0.18);
      chairSeat.castShadow = true;
      chairSeat.receiveShadow = true;
      root.add(chairSeat);

      const chairBack = new THREE.Mesh(seatBackGeo, deskWoodMat);
      chairBack.position.set(0, 0.68, 0.36);
      chairBack.castShadow = true;
      root.add(chairBack);

      // Open Sefer on desk
      const seferGroup = new THREE.Group();
      seferGroup.position.set(-0.04, 0.76, deskZ);
      const cover = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.42, 0.018, 0.29)), seferCoverMat);
      const leftPage = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.18, 0.014, 0.26)), pageMat);
      leftPage.position.set(-0.1, 0.015, 0);
      leftPage.rotation.z = 0.08;
      const rightPage = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.18, 0.014, 0.26)), pageMat);
      rightPage.position.set(0.1, 0.015, 0);
      rightPage.rotation.z = -0.08;
      seferGroup.add(cover, leftPage, rightPage);
      root.add(seferGroup);

      // Pencil on desk
      const pencilMesh = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.008, 0.008, 0.17, 6)),
        pencilMat
      );
      pencilMesh.rotation.z = Math.PI / 2;
      pencilMesh.rotation.y = 0.35;
      pencilMesh.position.set(0.28, 0.76, deskZ + 0.06);
      root.add(pencilMesh);

      // Folded note prop (visible during passing_note)
      const noteMesh = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.11, 0.012, 0.08)), noteMat);
      noteMesh.position.set(-0.31, 0.765, deskZ + 0.04);
      noteMesh.visible = false;
      root.add(noteMesh);

      // Subtle floor ring under desk (turns red when disrupting)
      const highlightRing = new THREE.Mesh(
        this.track(new THREE.RingGeometry(0.46, 0.53, 32)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: 0xdc2626,
            transparent: true,
            opacity: 0.0,
            side: THREE.DoubleSide,
          })
        )
      );
      highlightRing.rotation.x = -Math.PI / 2;
      highlightRing.position.set(0, 0.015, 0.05);
      root.add(highlightRing);

      const studentBodyGroup = new THREE.Group();
      root.add(studentBodyGroup);

      // Clear billboarded RED CIRCLE around the disrupting boy (always visible over front desks)
      const disruptionCircle = new THREE.Mesh(
        this.track(new THREE.RingGeometry(0.28, 0.335, 40)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: 0xef4444,
            transparent: true,
            opacity: 0.0,
            side: THREE.DoubleSide,
            depthTest: false,
          })
        )
      );
      disruptionCircle.position.set(0, 1.0, 0.14);
      disruptionCircle.renderOrder = 25;
      studentBodyGroup.add(disruptionCircle);

      // 2. Seated Grade 5 Boy (multi-part articulated group)
      const shirtMat = this.track(
        new THREE.MeshStandardMaterial({ color: profile.shirtTone, roughness: 0.84, metalness: 0.01 })
      );
      const hairMat = this.track(
        new THREE.MeshStandardMaterial({ color: profile.hairColor, roughness: 0.88 })
      );

      // Seated pelvis & legs
      const pelvis = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.32, 0.12, 0.24)), trousersMat);
      pelvis.position.set(0, 0.48, 0.16);
      studentBodyGroup.add(pelvis);

      [-0.09, 0.09].forEach((lx) => {
        const thigh = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.11, 0.1, 0.28)), trousersMat);
        thigh.position.set(lx, 0.46, 0.02);
        const shin = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.1, 0.36, 0.1)), trousersMat);
        shin.position.set(lx, 0.24, -0.09);
        studentBodyGroup.add(thigh, shin);
      });

      // Torso Pivot at waist
      const torsoPivot = new THREE.Group();
      torsoPivot.position.set(0, 0.53, 0.17);
      studentBodyGroup.add(torsoPivot);

      const chest = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.34, 0.4, 0.2)), shirtMat);
      chest.position.set(0, 0.21, 0);
      chest.castShadow = true;
      torsoPivot.add(chest);

      // Subtle collar
      const collar = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.08, 0.095, 0.05, 10)), shirtMat);
      collar.position.set(0, 0.42, 0);
      torsoPivot.add(collar);

      // Tzitzit strings visible at sides of waist
      [-0.16, 0.16].forEach((tx) => {
        const tz = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.006, 0.004, 0.17, 5)), tzitzitMat);
        tz.position.set(tx, 0.01, -0.08);
        torsoPivot.add(tz);
      });

      // Head Pivot
      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.44, 0);
      torsoPivot.add(headPivot);

      const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.125, 16, 14)), skinMat);
      head.position.set(0, 0.12, 0);
      head.scale.set(0.94, 1.04, 0.98);
      head.castShadow = true;
      headPivot.add(head);

      // Hair cap + side Payos curls
      const hairCap = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(0.129, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)),
        hairMat
      );
      hairCap.position.set(0, 0.135, 0.008);
      hairCap.rotation.x = 0.2;
      headPivot.add(hairCap);

      [-0.114, 0.114].forEach((px) => {
        const payo = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.016, 0.012, 0.11, 7)), hairMat);
        payo.position.set(px, 0.075, -0.025);
        payo.rotation.z = px < 0 ? 0.12 : -0.12;
        headPivot.add(payo);
      });

      // Black velvet Yarmulke / Kippah on crown
      const kippah = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.38)),
        kippahMat
      );
      kippah.position.set(0, 0.158, 0.028);
      kippah.rotation.x = 0.35;
      kippah.castShadow = true;
      headPivot.add(kippah);

      // Eyes, Eyebrows & Mouth (facing -Z toward front of class!)
      [-0.042, 0.042].forEach((ex) => {
        const eye = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.013, 8, 8)), eyeMat);
        eye.position.set(ex, 0.128, -0.112);
        headPivot.add(eye);
      });

      const browGeo = this.track(new THREE.BoxGeometry(0.032, 0.008, 0.01));
      const leftEyebrow = new THREE.Mesh(browGeo, hairMat);
      leftEyebrow.position.set(-0.042, 0.152, -0.114);
      const rightEyebrow = new THREE.Mesh(browGeo, hairMat);
      rightEyebrow.position.set(0.042, 0.152, -0.114);
      headPivot.add(leftEyebrow, rightEyebrow);

      const mouthMesh = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.038, 0.009, 0.01)),
        this.track(new THREE.MeshStandardMaterial({ color: 0xa35a4b, roughness: 0.7 }))
      );
      mouthMesh.position.set(0, 0.072, -0.115);
      headPivot.add(mouthMesh);

      // Left & Right Arms (white sleeves + hands)
      const createArm = (side: -1 | 1) => {
        const armPivot = new THREE.Group();
        armPivot.position.set(side * 0.2, 0.37, 0);
        const upperArm = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.078, 0.22, 0.082)), shirtMat);
        upperArm.position.set(0, -0.09, -0.04);
        upperArm.rotation.x = 0.55;
        upperArm.castShadow = true;

        const foreArm = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.068, 0.22, 0.072)), shirtMat);
        foreArm.position.set(0, -0.17, -0.18);
        foreArm.rotation.x = 1.25;
        foreArm.castShadow = true;

        const hand = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.036, 8, 8)), skinMat);
        hand.position.set(0, -0.2, -0.3);

        armPivot.add(upperArm, foreArm, hand);
        torsoPivot.add(armPivot);
        return armPivot;
      };

      const leftArmPivot = createArm(-1);
      const rightArmPivot = createArm(1);

      // Tag interactive raycast layer on torso & head for clicking a student
      torsoPivot.traverse((obj) => {
        obj.layers.enable(1);
        obj.userData.studentId = profile.id;
      });

      this.scene.add(root);

      const rig: StudentRig = {
        profile,
        root,
        torsoPivot,
        headPivot,
        leftArmPivot,
        rightArmPivot,
        noteMesh,
        pencilMesh,
        leftEyebrow,
        rightEyebrow,
        mouthMesh,
        currentAction: 'attentive',
        phaseOffset: index * 1.17,
        highlightRing,
        disruptionCircle,
        studentBodyGroup,
      };
      this.studentRigs.push(rig);
      this.studentMap.set(profile.id, rig);
    });
  }

  private bindInteractions(canvas: HTMLCanvasElement) {
    const onPointerDown = (e: PointerEvent) => {
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.manualLookYaw = THREE.MathUtils.clamp(this.manualLookYaw - dx * 0.0032, -0.75, 0.75);
      this.manualLookPitch = THREE.MathUtils.clamp(this.manualLookPitch - dy * 0.0025, -0.35, 0.25);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (
        this.isDragging &&
        Math.abs(e.clientX - this.dragStartX) < 4 &&
        Math.abs(e.clientY - this.dragStartY) < 4 &&
        this.onSelectStudent
      ) {
        const rect = canvas.getBoundingClientRect();
        _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        _raycaster.layers.set(1);
        _raycaster.setFromCamera(_pointer, this.camera);
        const hits = _raycaster.intersectObjects(this.scene.children, true);
        if (hits.length > 0) {
          const sid = hits[0].object.userData?.studentId;
          if (sid) this.onSelectStudent(sid);
        }
      }
      this.isDragging = false;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.resize())
        : null;
    resizeObserver?.observe(this.container);

    // Save cleanup reference
    this.disposables.push({
      dispose: () => {
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('resize', onResize);
        resizeObserver?.disconnect();
      },
    });
  }

  public resize() {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || 800);
    const height = Math.max(240, this.container.clientHeight || 520);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  /**
   * Maps teacher physical distance from computer (5.0 ft -> 1.0 ft)
   * into virtual classroom aisle position (Front Lectern -> Back Row).
   */
  public setTeacherProximityFeet(feet: number) {
    this.targetProximityFeet = THREE.MathUtils.clamp(feet, 1.0, 5.0);
  }

  public setFocusRow(row: 1 | 2 | 3) {
    this.focusRow = row;
  }

  public setFocusStudents(ids: string[]) {
    this.focusStudentIds = new Set(ids);
    const matching = this.studentsList.filter((s) => this.focusStudentIds.has(s.id));
    if (matching.length > 0) {
      this.focusCenterX = matching.reduce((acc, s) => acc + s.x, 0) / matching.length;
      this.focusCenterZ = matching.reduce((acc, s) => acc + s.z, 0) / matching.length;
    } else {
      this.focusCenterX = 0;
      this.focusCenterZ = 2.2;
    }
  }

  public setDemoTeacherMode(mode: 'demo' | 'practice') {
    this.demoTeacherMode = mode;
    this.manualLookYaw = 0;
    this.manualLookPitch = mode === 'demo' ? -0.02 : -0.08;
    if (this.demoTeacher) {
      this.demoTeacher.root.visible = mode === 'demo';
    }
  }

  public setDemoTeacherState(state: DemoTeacherState) {
    this.demoTeacherState = { ...state };
  }

  public resetCameraAngle() {
    this.manualLookYaw = 0;
    this.manualLookPitch = this.demoTeacherMode === 'demo' ? -0.02 : -0.08;
  }

  public applyStudentActions(actions: Record<string, StudentAction>) {
    for (const [id, action] of Object.entries(actions)) {
      const rig = this.studentMap.get(id);
      if (rig) {
        rig.currentAction = action;
      }
    }
  }

  public setStudentAtFocusDesk(studentId: string | null) {
    for (const rig of this.studentRigs) {
      if (studentId && rig.profile.id === studentId && this.includeEmptyFocusDesk) {
        rig.studentBodyGroup.position.set(
          this.focusDeskPosition.x - rig.profile.x,
          0,
          this.focusDeskPosition.z - rig.profile.z
        );
      } else {
        rig.studentBodyGroup.position.set(0, 0, 0);
      }
    }
  }

  public getCurrentCameraZ(): number {
    return this.currentCameraZ;
  }

  private startLoop() {
    const afterDraw = (cb: () => void) => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;
      const delta = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.getElapsedTime();

      this.updateCamera(delta);
      this.updateDemoTeacher(delta, elapsed);
      this.updateStudents(delta, elapsed);

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private updateCamera(delta: number) {
    const yawOffset = Math.sin(this.manualLookYaw) * 2.4;
    const pitchOffset = Math.sin(this.manualLookPitch) * 2.0;

    if (this.demoTeacherMode === 'demo' && this.demoTeacher) {
      const pose = this.demoTeacherState.pose;
      let targetCamX = 0.22;
      let targetCamY = 1.62;
      let targetCamZ = 1.55;
      let desiredLookX = 0.0;
      let desiredLookY = 1.24;
      let desiredLookZ = -3.3;

      if (
        pose === 'scene4_walk_teach' ||
        pose === 'scene5_desk_boundary' ||
        pose === 'scene6_praise_itai'
      ) {
        // Angle from center-left aisle so both Model Teacher beside Itai's Row 2 desk (+1.15, 0.0) and Itai are visible
        targetCamX = -1.55;
        targetCamY = 1.72;
        targetCamZ = 2.25;
        desiredLookX = 0.72;
        desiredLookY = 1.02;
        desiredLookZ = -0.25;
      } else if (pose === 'scene8_offer_choice') {
        // Wide view capturing teacher, Row 2 Itai (+1.15, 0.0), and the empty quiet focus desk (+2.65, -3.35)
        targetCamX = -1.35;
        targetCamY = 1.78;
        targetCamZ = 2.15;
        desiredLookX = 0.85;
        desiredLookY = 1.08;
        desiredLookZ = -1.65;
      }

      this.currentCameraX = THREE.MathUtils.damp(this.currentCameraX, targetCamX, 4.0, delta);
      this.currentCameraY = THREE.MathUtils.damp(this.currentCameraY, targetCamY, 4.0, delta);
      this.currentCameraZ = THREE.MathUtils.damp(this.currentCameraZ, targetCamZ, 4.0, delta);
      this.currentLookX = THREE.MathUtils.damp(this.currentLookX, desiredLookX, 4.0, delta);
      this.currentLookY = THREE.MathUtils.damp(this.currentLookY, desiredLookY, 4.0, delta);
      this.currentLookZ = THREE.MathUtils.damp(this.currentLookZ, desiredLookZ, 4.0, delta);

      this.camera.position.set(this.currentCameraX, this.currentCameraY, this.currentCameraZ);
      _lookTarget.set(
        this.currentLookX + yawOffset,
        this.currentLookY + pitchOffset,
        this.currentLookZ
      );
      this.camera.lookAt(_lookTarget);
      return;
    }

    // 5.0 ft away from screen => Front lectern (z = -4.55)
    // 1.0 ft close to screen => Right beside the disrupting student's row/desk
    const walkProgress = THREE.MathUtils.clamp((5.0 - this.targetProximityFeet) / 4.0, 0, 1);
    const maxApproachZ = Math.min(1.65, Math.max(-0.55, this.focusCenterZ - 0.75));
    const targetZ = THREE.MathUtils.lerp(-4.55, maxApproachZ, walkProgress);
    // Gently shift along the aisle toward the disrupting student's side as teacher approaches
    const targetX = THREE.MathUtils.lerp(0, THREE.MathUtils.clamp(this.focusCenterX * 0.24, -0.45, 0.45), walkProgress);

    this.currentCameraZ = THREE.MathUtils.damp(this.currentCameraZ, targetZ, 5.2, delta);
    this.currentCameraX = THREE.MathUtils.damp(this.currentCameraX, targetX, 4.5, delta);

    const targetY = THREE.MathUtils.lerp(1.56, 1.44, walkProgress);
    this.currentCameraY = THREE.MathUtils.damp(this.currentCameraY, targetY, 5.0, delta);
    this.camera.position.set(this.currentCameraX, this.currentCameraY, this.currentCameraZ);

    // Smoothly turn gaze toward the disrupting student's desk as the teacher walks closer
    const desiredLookX = THREE.MathUtils.lerp(0, this.focusCenterX * 0.55, walkProgress);
    this.currentLookX = THREE.MathUtils.damp(this.currentLookX, desiredLookX, 4.5, delta);

    const baseLookZ = Math.max(this.currentCameraZ + 1.5, this.focusCenterZ);

    _lookTarget.set(this.currentLookX + yawOffset, 0.94 + pitchOffset, baseLookZ);
    this.camera.lookAt(_lookTarget);
  }

  private updateDemoTeacher(delta: number, elapsed: number) {
    const tRig = this.demoTeacher;
    if (!tRig || !tRig.root.visible) return;

    const { pose, smileIntensity } = this.demoTeacherState;

    let targetX = 0;
    let targetZ = -3.35;
    let targetRotY = 0;
    let torsoLeanX = 0;
    let headYaw = 0;
    let headPitch = 0;
    let rArmX = 0.05;
    let rArmZ = 0.08;
    let rForeX = -0.25;
    let lArmX = 0.08;
    let lArmZ = -0.08;

    if (pose === 'scene2_calm_address') {
      // Quiet calm standing at front, looking & gesturing subtly toward Itai (Row 2 right: x = +1.15, z = 0.0)
      targetX = 0.0;
      targetZ = -3.35;
      targetRotY = 0.26;
      headYaw = 0.18;
      lArmX = -0.42;
      lArmZ = -0.14;
    } else if (pose === 'scene3_board_start') {
      // At the chalkboard, pointing cleanly to the board and class notebooks
      targetX = 0.28;
      targetZ = -4.15;
      targetRotY = -0.45;
      rArmX = -1.15;
      rArmZ = -0.1;
      rForeX = -0.25;
      lArmX = -0.48;
      lArmZ = -0.2;
    } else if (pose === 'scene4_walk_teach') {
      // Teaching smoothly while walking down the center aisle toward Itai (Row 2 right: +1.15, 0.0)
      targetX = 0.26;
      targetZ = -0.78;
      targetRotY = 0.22;
      torsoLeanX = 0.03;
      headYaw = 0.18;
      lArmX = -0.46 + Math.sin(elapsed * 2.4) * 0.08;
      lArmZ = -0.22;
      rArmX = -0.38;
      rForeX = -0.4;
    } else if (pose === 'scene5_desk_boundary') {
      // Stopping beside Itai's Row 2 desk (+1.15, 0.0) and pointing calmly at his notebook
      targetX = 0.46;
      targetZ = -0.18;
      targetRotY = 1.30; // facing +X,+Z directly toward Itai's desk (+1.15, 0.0)
      torsoLeanX = 0.14;
      headPitch = 0.24;
      rArmX = -0.95;
      rArmZ = 0.08;
      rForeX = -0.32;
    } else if (pose === 'scene6_praise_itai') {
      // Immediate warm praise beside Itai with gentle nod and small smile
      targetX = 0.46;
      targetZ = -0.18;
      targetRotY = 1.22;
      torsoLeanX = 0.05;
      headPitch = 0.12 + Math.sin(elapsed * 3.5) * 0.05;
      lArmX = -0.42;
      lArmZ = -0.18;
      rArmX = -0.36;
      rForeX = -0.35;
    } else if (pose === 'scene7_praise_class') {
      // Back at front center with open encouraging gestures for whole class
      targetX = 0.0;
      targetZ = -3.25;
      targetRotY = 0;
      headYaw = Math.sin(elapsed * 1.2) * 0.22;
      lArmX = -0.58;
      lArmZ = -0.28;
      rArmX = -0.58;
      rArmZ = 0.28;
      rForeX = -0.3;
    } else if (pose === 'scene8_offer_choice') {
      // Calm two-choice gesture (stay at Row 2 seat +1.15 vs. empty quiet focus desk +2.65, -3.35)
      targetX = -0.12;
      targetZ = -2.45;
      targetRotY = 0.24;
      headYaw = 0.14;
      lArmX = -0.68;
      lArmZ = -0.38;
      rArmX = -0.65;
      rArmZ = 0.34;
      rForeX = -0.28;
    } else if (pose === 'scene9_resume_teach') {
      // Immediately back to teaching the class from the board
      targetX = 0.15;
      targetZ = -3.65;
      targetRotY = 0.12;
      rArmX = -1.02;
      rArmZ = 0.1;
      rForeX = -0.25;
      lArmX = -0.42;
      lArmZ = -0.18;
    }

    this.demoTeacherPosX = THREE.MathUtils.damp(this.demoTeacherPosX, targetX, 3.8, delta);
    this.demoTeacherPosZ = THREE.MathUtils.damp(this.demoTeacherPosZ, targetZ, 3.8, delta);
    this.demoTeacherRotY = THREE.MathUtils.damp(this.demoTeacherRotY, targetRotY, 4.8, delta);

    tRig.root.position.set(this.demoTeacherPosX, 0, this.demoTeacherPosZ);
    tRig.root.rotation.y = this.demoTeacherRotY;

    tRig.torsoPivot.rotation.x = THREE.MathUtils.damp(tRig.torsoPivot.rotation.x, torsoLeanX, 6, delta);
    tRig.headPivot.rotation.y = THREE.MathUtils.damp(tRig.headPivot.rotation.y, headYaw, 6, delta);
    tRig.headPivot.rotation.x = THREE.MathUtils.damp(tRig.headPivot.rotation.x, headPitch, 6, delta);

    tRig.leftArmPivot.rotation.x = THREE.MathUtils.damp(tRig.leftArmPivot.rotation.x, lArmX, 7, delta);
    tRig.leftArmPivot.rotation.z = THREE.MathUtils.damp(tRig.leftArmPivot.rotation.z, lArmZ, 7, delta);

    tRig.rightArmPivot.rotation.x = THREE.MathUtils.damp(tRig.rightArmPivot.rotation.x, rArmX, 7, delta);
    tRig.rightArmPivot.rotation.z = THREE.MathUtils.damp(tRig.rightArmPivot.rotation.z, rArmZ, 7, delta);
    tRig.rightForeArmPivot.rotation.x = THREE.MathUtils.damp(
      tRig.rightForeArmPivot.rotation.x,
      rForeX,
      7,
      delta
    );

    const mouthWidth = 1.0 + smileIntensity * 0.35;
    const mouthOpenY = 1.0 + Math.abs(Math.sin(elapsed * 8.5)) * 0.75;
    tRig.mouthMesh.scale.set(mouthWidth, mouthOpenY, 1);

    const browLift = smileIntensity * 0.008;
    tRig.leftEyebrow.position.y = 0.182 + browLift;
    tRig.rightEyebrow.position.y = 0.182 + browLift;
  }

  private updateStudents(delta: number, elapsed: number) {
    for (const rig of this.studentRigs) {
      const t = elapsed + rig.phaseOffset;
      const action = rig.currentAction;
      const teacherZ =
        this.demoTeacherMode === 'demo' ? this.demoTeacherPosZ : this.currentCameraZ;
      const isTeacherNear = Math.abs(teacherZ - rig.profile.z) < 1.35;
      const isLeft = rig.profile.seatIndex < 2;
      const neighborDir = rig.profile.seatIndex % 2 === 0 ? 1 : -1;

      // Default targets
      let torsoRotX = 0.08;
      let torsoRotY = 0;
      let torsoRotZ = 0;
      let headRotX = 0.22; // looking down at sefer
      let headRotY = 0;
      let leftArmRotX = 0.05;
      let rightArmRotX = 0.05;
      let rightArmRotZ = 0;
      let mouthScaleY = 1;
      let showNote = false;
      let pencilTapY = 0;

      if (action === 'attentive' || action === 'calming') {
        torsoRotX = 0.1 + Math.sin(t * 2.2) * 0.025; // gentle shokel/study rhythm
        headRotX = 0.26 + Math.sin(t * 2.2) * 0.03;
        headRotY = isTeacherNear ? (isLeft ? -0.12 : 0.12) : 0;
      } else if (action === 'whispering') {
        const suppress = isTeacherNear ? 0.35 : 1.0;
        torsoRotZ = neighborDir * 0.2 * suppress;
        torsoRotY = neighborDir * 0.3 * suppress;
        headRotY = neighborDir * 0.45 * suppress;
        headRotX = isTeacherNear ? 0.25 : 0.08;
        if (neighborDir > 0) rightArmRotX = -0.7 * suppress;
        else leftArmRotX = -0.7 * suppress;
        mouthScaleY = 1 + Math.abs(Math.sin(t * 9)) * 0.8 * suppress;
      } else if (action === 'tapping') {
        const suppress = isTeacherNear ? 0.25 : 1.0;
        torsoRotX = Math.sin(t * 6) * 0.04 * suppress;
        headRotX = 0.12;
        headRotY = Math.sin(t * 1.8) * 0.22;
        const tap = Math.abs(Math.sin(t * 11)) * 0.32 * suppress;
        rightArmRotX = -0.25 + tap;
        pencilTapY = tap * 0.08;
      } else if (action === 'chatting') {
        const suppress = isTeacherNear ? 0.4 : 1.0;
        torsoRotY = (isLeft ? 0.42 : -0.42) * suppress;
        headRotY = (isLeft ? 0.48 : -0.48) * suppress;
        headRotX = 0.02;
        rightArmRotX = (-0.4 + Math.sin(t * 5) * 0.25) * suppress;
        leftArmRotX = (-0.3 + Math.cos(t * 4.5) * 0.2) * suppress;
        mouthScaleY = 1 + Math.abs(Math.sin(t * 10)) * 1.1 * suppress;
      } else if (action === 'passing_note') {
        const suppress = isTeacherNear ? 0.2 : 1.0;
        showNote = !isTeacherNear;
        torsoRotZ = (isLeft ? 0.22 : -0.22) * suppress;
        headRotY = (isLeft ? 0.35 : -0.35) * suppress;
        leftArmRotX = -0.5 * suppress;
        rightArmRotX = -0.45 * suppress;
      } else if (action === 'raising_hand') {
        torsoRotX = 0.02;
        headRotX = -0.05;
        rightArmRotX = -2.25;
        rightArmRotZ = -0.18;
      } else if (action === 'defensive') {
        torsoRotX = -0.14;
        headRotX = 0.32;
        headRotY = isLeft ? -0.15 : 0.15;
        leftArmRotX = -0.45;
        rightArmRotX = -0.45;
      } else if (action === 'fidgeting') {
        torsoRotY = Math.sin(t * 2.4) * 0.18;
        headRotY = Math.sin(t * 1.9) * 0.35;
        headRotX = 0.08;
        leftArmRotX = -0.15 + Math.sin(t * 4) * 0.12;
      }

      rig.torsoPivot.rotation.x = THREE.MathUtils.damp(rig.torsoPivot.rotation.x, torsoRotX, 6, delta);
      rig.torsoPivot.rotation.y = THREE.MathUtils.damp(rig.torsoPivot.rotation.y, torsoRotY, 6, delta);
      rig.torsoPivot.rotation.z = THREE.MathUtils.damp(rig.torsoPivot.rotation.z, torsoRotZ, 6, delta);

      rig.headPivot.rotation.x = THREE.MathUtils.damp(rig.headPivot.rotation.x, headRotX, 7, delta);
      rig.headPivot.rotation.y = THREE.MathUtils.damp(rig.headPivot.rotation.y, headRotY, 7, delta);

      rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, leftArmRotX, 8, delta);
      rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, rightArmRotX, 8, delta);
      rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, rightArmRotZ, 8, delta);

      rig.mouthMesh.scale.y = mouthScaleY;
      rig.noteMesh.visible = showNote;
      rig.pencilMesh.position.y = 0.76 + pencilTapY;

      // Vivid red circle around actively disrupting boys (fades away once they calm down)
      const isDisrupting =
        action === 'whispering' ||
        action === 'tapping' ||
        action === 'chatting' ||
        action === 'passing_note' ||
        action === 'defensive' ||
        (action === 'fidgeting' && this.focusStudentIds.has(rig.profile.id));

      const ringMat = rig.highlightRing.material as THREE.MeshBasicMaterial;
      const targetFloorOpacity = isDisrupting ? 0.55 : 0.0;
      ringMat.opacity = THREE.MathUtils.damp(ringMat.opacity, targetFloorOpacity, 6, delta);

      const circleMat = rig.disruptionCircle.material as THREE.MeshBasicMaterial;
      const targetCircleOpacity = isDisrupting ? 0.92 : 0.0;
      circleMat.opacity = THREE.MathUtils.damp(circleMat.opacity, targetCircleOpacity, 7, delta);
      rig.disruptionCircle.visible = circleMat.opacity > 0.02;
      if (rig.disruptionCircle.visible) {
        rig.disruptionCircle.lookAt(this.camera.position);
        const pulseScale = 1.0 + Math.sin(t * 4.0) * 0.04;
        rig.disruptionCircle.scale.setScalar(pulseScale);
      }
    }
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables = [];

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
