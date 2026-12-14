import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { StudentAction } from '../types/simulation';

export interface RoutineStudentProfile {
  id: string;
  name: string;
  row: 1 | 2 | 3;
  seatIndex: number;
  x: number;
  z: number;
  hairColor: number;
  shirtTone: number;
}

export const TWO_WEEK_STUDENTS: RoutineStudentProfile[] = [
  // Row 1 (front) — features David, Yossi, Moshe, Shimmy prominently in view
  { id: 'david', name: 'דוד', row: 1, seatIndex: 0, x: -2.55, z: -1.35, hairColor: 0x2b1d14, shirtTone: 0xffffff },
  { id: 'yossi', name: 'יוסי', row: 1, seatIndex: 1, x: -1.35, z: -1.35, hairColor: 0x1c1410, shirtTone: 0xf8f9fa },
  { id: 'moshe', name: 'משה', row: 1, seatIndex: 2, x: 1.35, z: -1.35, hairColor: 0x3b2818, shirtTone: 0xffffff },
  { id: 'shimmy', name: 'שימי', row: 1, seatIndex: 3, x: 2.55, z: -1.35, hairColor: 0x241710, shirtTone: 0xf6f7f9 },

  // Row 2 (middle)
  { id: 'yosef', name: 'יוסף', row: 2, seatIndex: 0, x: -2.55, z: 0.45, hairColor: 0x3a261a, shirtTone: 0xffffff },
  { id: 'mendel', name: 'מנדל', row: 2, seatIndex: 1, x: -1.35, z: 0.45, hairColor: 0x1a120d, shirtTone: 0xf7f8fa },
  { id: 'chaim', name: 'חיים', row: 2, seatIndex: 2, x: 1.35, z: 0.45, hairColor: 0x452d1d, shirtTone: 0xffffff },
  { id: 'avi', name: 'אבי', row: 2, seatIndex: 3, x: 2.55, z: 0.45, hairColor: 0x231710, shirtTone: 0xf8f9fa },

  // Row 3 (back)
  { id: 'sruli', name: 'שרולי', row: 3, seatIndex: 0, x: -2.55, z: 2.25, hairColor: 0x2e1f15, shirtTone: 0xffffff },
  { id: 'eli', name: 'אלי', row: 3, seatIndex: 1, x: -1.35, z: 2.25, hairColor: 0x1e140e, shirtTone: 0xf5f6f8 },
  { id: 'naftali', name: 'נפתלי', row: 3, seatIndex: 2, x: 1.35, z: 2.25, hairColor: 0x3c2718, shirtTone: 0xffffff },
  { id: 'pinchas', name: 'פנחס', row: 3, seatIndex: 3, x: 2.55, z: 2.25, hairColor: 0x241912, shirtTone: 0xf9fafb },
];

export type ModelTeacherPose =
  | 'entering'
  | 'writing_lesson'
  | 'halt_countdown'
  | 'praising'
  | 'writing_bonus'
  | 'pressing_timer'
  | 'scanning_praise'
  | 'idle_front';

export interface ModelTeacherState {
  pose: ModelTeacherPose;
  /** Number of fingers STILL OPEN (5 = full open halt palm, 0 = fist closed after thumb->index->middle->ring->pinky drop) */
  fingersOpen: number;
  smileIntensity: number; // 0.25 authoritative neutral -> 1.0 warm praising smile
  scanTargetId?: string;
}

export interface BoardDisplayState {
  lessonWritten: boolean;
  bonusMinutes: number; // 0, 2, or 3
  timerActive: boolean;
}

interface StudentRig {
  profile: RoutineStudentProfile;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftThighPivot: THREE.Group;
  rightThighPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftPage: THREE.Mesh;
  rightPage: THREE.Mesh;
  coverMesh: THREE.Mesh;
  mouthMesh: THREE.Mesh;
  highlightRing: THREE.Mesh;
  action: StudentAction;
  targetSeated: boolean;
  targetBookOpen: boolean;
  seatedAmount: number; // 0 = standing out of seat, 1 = seated neatly
  bookAmount: number; // 0 = closed, 1 = open on desk
  phaseOffset: number;
}

interface TeacherRig {
  root: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  rightForeArmPivot: THREE.Group;
  handGroup: THREE.Group;
  /** Ordered: 0=thumb, 1=index, 2=middle, 3=ring, 4=pinky */
  fingerPivots: THREE.Group[];
  mouthMesh: THREE.Mesh;
  leftEyebrow: THREE.Mesh;
  rightEyebrow: THREE.Mesh;
}

export interface TwoWeekRoutineSceneOptions {
  container: HTMLElement;
  onWebGLContextLost?: () => void;
}

const _lookVec = new THREE.Vector3();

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

export class TwoWeekRoutineScene {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private disposables: Array<{ dispose: () => void }> = [];

  private mode: 'demo' | 'practice' = 'demo';
  private modelTeacher: TeacherRig | null = null;
  private teacherState: ModelTeacherState = {
    pose: 'entering',
    fingersOpen: 5,
    smileIntensity: 0.45,
  };
  private teacherPosX = -2.2;
  private teacherPosZ = -3.4;
  private teacherRotY = 0;

  private studentRigs: StudentRig[] = [];
  private studentMap = new Map<string, StudentRig>();

  private boardCanvas: HTMLCanvasElement;
  private boardCtx: CanvasRenderingContext2D;
  private boardTexture: THREE.CanvasTexture;
  private boardState: BoardDisplayState = {
    lessonWritten: false,
    bonusMinutes: 0,
    timerActive: false,
  };

  private timerLedMat!: THREE.MeshStandardMaterial;
  private timerButtonMesh!: THREE.Mesh;
  private timerPressAnim = 0;

  // Practice-mode delayed settlement animation timers, chatter stage & seat queue
  private classQuietStage: 'noisy' | 'partly_quiet' | 'totally_quiet' = 'noisy';
  private settlementTimers: number[] = [];
  private scheduledSeatIds = new Set<string>();
  private nextSeatAtMs = 0;

  // Teacher proximity (5.0 ft front lectern -> 1.0 ft deep down center aisle) & camera look offset
  private targetProximityFeet = 5.0;
  private currentCameraZ = -3.55;
  private manualYaw = 0;
  private manualPitch = 0;
  private isDragging = false;
  private dragX = 0;
  private dragY = 0;

  constructor(options: TwoWeekRoutineSceneOptions) {
    this.container = options.container;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xefe9dc);
    this.scene.fog = new THREE.FogExp2(0xefe9dc, 0.025);

    const width = Math.max(320, this.container.clientWidth || 800);
    const height = Math.max(240, this.container.clientHeight || 520);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 45);
    this.camera.position.set(0, 1.56, 1.35);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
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

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.disposables.push(envTex);
    pmrem.dispose();

    // Dynamic chalkboard canvas texture
    this.boardCanvas = document.createElement('canvas');
    this.boardCanvas.width = 1024;
    this.boardCanvas.height = 512;
    this.boardCtx = this.boardCanvas.getContext('2d')!;
    this.boardTexture = this.track(new THREE.CanvasTexture(this.boardCanvas));
    this.boardTexture.colorSpace = THREE.SRGBColorSpace;
    this.boardTexture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.setupLighting();
    this.buildArchitecture();
    this.buildModelTeacher();
    this.buildStudents();
    this.redrawChalkboard();
    this.bindInteractions(canvas);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.startLoop();
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private setupLighting() {
    const hemi = new THREE.HemisphereLight(0xfef9ee, 0x8b6f4e, 0.8);
    hemi.position.set(0, 5, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff2d8, 1.45);
    key.position.set(-5.5, 5.2, 1.8);
    key.castShadow = !this.isSoftwareGl;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 22;
    key.shadow.camera.left = -6.5;
    key.shadow.camera.right = 6.5;
    key.shadow.camera.top = 6.5;
    key.shadow.camera.bottom = -6.5;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const frontFill = new THREE.DirectionalLight(0xeef5ff, 0.52);
    frontFill.position.set(4.5, 3.6, 2.5);
    this.scene.add(frontFill);
  }

  private buildArchitecture() {
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xc29868, roughness: 0.78, metalness: 0.03 })
    );
    const floor = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 14)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf2ebdc, roughness: 0.9 })
    );
    const woodMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x7c5432, roughness: 0.65 })
    );

    // Front wall with chalkboard at z = -4.85 (faces +Z toward class and viewer!)
    const frontWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 4.2)), wallMat);
    frontWall.position.set(0, 2.0, -4.85);
    frontWall.receiveShadow = true;
    this.scene.add(frontWall);

    const frontWainscot = new THREE.Mesh(this.track(new THREE.BoxGeometry(11, 1.0, 0.08)), woodMat);
    frontWainscot.position.set(0, 0.5, -4.81);
    this.scene.add(frontWainscot);

    const boardFrame = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.1, 2.35, 0.06)), woodMat);
    boardFrame.position.set(0, 2.15, -4.8);
    this.scene.add(boardFrame);

    const boardMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(4.85, 2.12)),
      this.track(new THREE.MeshStandardMaterial({ map: this.boardTexture, roughness: 0.85 }))
    );
    boardMesh.position.set(0, 2.15, -4.76);
    this.scene.add(boardMesh);

    // Back wall (z = +4.4)
    const backWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11, 4.2)), wallMat);
    backWall.position.set(0, 2.0, 4.4);
    backWall.rotation.y = Math.PI;
    this.scene.add(backWall);

    // Side walls
    const leftWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(10, 4.2)), wallMat);
    leftWall.position.set(-4.6, 2.0, -0.2);
    leftWall.rotation.y = Math.PI / 2;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(this.track(new THREE.PlaneGeometry(10, 4.2)), wallMat);
    rightWall.position.set(4.6, 2.0, -0.2);
    rightWall.rotation.y = -Math.PI / 2;
    this.scene.add(rightWall);

    // Ceiling
    const ceiling = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(11, 12)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.92 }))
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.9;
    this.scene.add(ceiling);

    // Teacher's Desk at front-left of center (-1.05, 0, -3.2) with Countdown Timer prop
    const deskGroup = new THREE.Group();
    deskGroup.position.set(-1.05, 0, -3.25);

    const deskTop = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.1, 0.06, 0.62)), woodMat);
    deskTop.position.y = 0.78;
    deskTop.castShadow = true;
    deskTop.receiveShadow = true;
    deskGroup.add(deskTop);

    const deskModesty = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.04, 0.72, 0.05)), woodMat);
    deskModesty.position.set(0, 0.39, 0.25);
    deskGroup.add(deskModesty);

    const legGeo = this.track(new THREE.BoxGeometry(0.06, 0.76, 0.06));
    [
      [-0.48, -0.24],
      [0.48, -0.24],
      [-0.48, 0.24],
      [0.48, 0.24],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.38, lz);
      deskGroup.add(leg);
    });

    // Physical Countdown Timer on teacher's desk (on the right edge near teacher's reach)
    const timerHousing = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.18, 0.11, 0.14)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }))
    );
    timerHousing.position.set(0.32, 0.865, 0.08);
    timerHousing.castShadow = true;
    deskGroup.add(timerHousing);

    this.timerLedMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x64748b,
        emissive: 0x10b981,
        emissiveIntensity: 0.0,
        roughness: 0.3,
      })
    );
    const timerFace = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(0.14, 0.075)),
      this.timerLedMat
    );
    timerFace.position.set(0.32, 0.87, 0.152);
    deskGroup.add(timerFace);

    this.timerButtonMesh = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.025, 0.028, 0.025, 14)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 }))
    );
    this.timerButtonMesh.position.set(0.32, 0.93, 0.08);
    deskGroup.add(this.timerButtonMesh);

    this.scene.add(deskGroup);
  }

  private buildModelTeacher() {
    const root = new THREE.Group();
    root.position.set(0, 0, -3.55);

    const coatMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.82 })
    );
    const shirtMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xfcfcfc, roughness: 0.78 })
    );
    const skinMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xefbfa0, roughness: 0.7 })
    );
    const beardMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.9 })
    );
    const kippahMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.94 })
    );
    const eyeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x171310, roughness: 0.25 })
    );

    // Legs & shoes
    [-0.1, 0.1].forEach((lx) => {
      const leg = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.13, 0.82, 0.14)), coatMat);
      leg.position.set(lx, 0.42, 0);
      leg.castShadow = true;
      root.add(leg);
    });

    // Torso pivot
    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.84, 0);
    root.add(torsoPivot);

    // Dark tailored jacket/vest with crisp white shirt front
    const coat = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.44, 0.62, 0.24)), coatMat);
    coat.position.set(0, 0.31, 0);
    coat.castShadow = true;
    torsoPivot.add(coat);

    const shirtFront = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.14, 0.38, 0.25)), shirtMat);
    shirtFront.position.set(0, 0.41, 0.004);
    torsoPivot.add(shirtFront);

    // Head pivot (faces +Z toward viewer & class!)
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.64, 0);
    torsoPivot.add(headPivot);

    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.145, 18, 16)), skinMat);
    head.position.set(0, 0.14, 0);
    head.scale.set(0.92, 1.06, 0.96);
    head.castShadow = true;
    headPivot.add(head);

    // Beard & Payos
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

    // Eyes, expressive warm-authoritative brows, and mouth (+Z front face)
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

    // Left Arm (relaxed/natural gesture)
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

    // Right Arm + Articulated 5-Finger Hand facing the class!
    // Positioned at viewer's left (-X in world when teacher faces +Z)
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

    // Wrist & Articulated 5-finger palm at tip of forearm (-0.25)
    // When arm points forward/up, hand faces +Z toward class so every finger drop is crystal clear!
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.27, 0);
    rightForeArmPivot.add(handGroup);

    const palm = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.11, 0.12, 0.036)), skinMat);
    palm.position.set(0, 0.06, 0);
    handGroup.add(palm);

    // 5 individual finger pivots in exact drop order:
    // 0: Thumb (far side), 1: Index, 2: Middle, 3: Ring, 4: Pinky
    const fingerSpecs = [
      { x: 0.064, y: 0.055, w: 0.024, h: 0.078, angleZ: -0.42 }, // Thumb
      { x: 0.038, y: 0.118, w: 0.021, h: 0.095, angleZ: -0.06 }, // Index
      { x: 0.011, y: 0.122, w: 0.022, h: 0.106, angleZ: 0 },     // Middle
      { x: -0.016, y: 0.118, w: 0.021, h: 0.095, angleZ: 0.06 }, // Ring
      { x: -0.042, y: 0.11, w: 0.019, h: 0.076, angleZ: 0.12 },  // Pinky
    ];

    const fingerPivots: THREE.Group[] = [];
    for (const spec of fingerSpecs) {
      const fPivot = new THREE.Group();
      fPivot.position.set(spec.x, spec.y, 0);
      fPivot.rotation.z = spec.angleZ;
      const fMesh = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(spec.w, spec.h, 0.024)),
        skinMat
      );
      fMesh.position.set(0, spec.h / 2, 0);
      fPivot.add(fMesh);
      handGroup.add(fPivot);
      fingerPivots.push(fPivot);
    }

    this.scene.add(root);
    this.modelTeacher = {
      root,
      torsoPivot,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      rightForeArmPivot,
      handGroup,
      fingerPivots,
      mouthMesh,
      leftEyebrow,
      rightEyebrow,
    };
  }

  private buildStudents() {
    const deskWoodMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xb7834e, roughness: 0.64 })
    );
    const legMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3f3a36, roughness: 0.45, metalness: 0.5 })
    );
    const trousersMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.85 })
    );
    const kippahMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.94 })
    );
    const skinMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf1c7a5, roughness: 0.72 })
    );
    const eyeMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1c1714, roughness: 0.3 }));
    const seferCoverMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x4b1f22, roughness: 0.65 })
    );
    const pageMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xfbf7ec, roughness: 0.9 })
    );

    const deskTopGeo = this.track(new THREE.BoxGeometry(0.92, 0.045, 0.56));
    const deskLegGeo = this.track(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8));
    const seatGeo = this.track(new THREE.BoxGeometry(0.74, 0.04, 0.38));
    const seatBackGeo = this.track(new THREE.BoxGeometry(0.72, 0.34, 0.035));

    TWO_WEEK_STUDENTS.forEach((profile, index) => {
      const root = new THREE.Group();
      root.position.set(profile.x, 0, profile.z);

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
        const leg = new THREE.Mesh(deskLegGeo, legMat);
        leg.position.set(lx, 0.36, lz);
        root.add(leg);
      });

      const chairSeat = new THREE.Mesh(seatGeo, deskWoodMat);
      chairSeat.position.set(0, 0.42, 0.18);
      root.add(chairSeat);

      const chairBack = new THREE.Mesh(seatBackGeo, deskWoodMat);
      chairBack.position.set(0, 0.68, 0.36);
      root.add(chairBack);

      // Sefer on desk (closed initially -> flips open when boy opens his book)
      const seferGroup = new THREE.Group();
      seferGroup.position.set(-0.04, 0.76, deskZ);
      const coverMesh = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.42, 0.022, 0.29)),
        seferCoverMat
      );
      const leftPage = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.18, 0.014, 0.26)),
        pageMat
      );
      leftPage.position.set(-0.1, 0.015, 0);
      leftPage.visible = false;
      const rightPage = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.18, 0.014, 0.26)),
        pageMat
      );
      rightPage.position.set(0.1, 0.015, 0);
      rightPage.visible = false;
      seferGroup.add(coverMesh, leftPage, rightPage);
      root.add(seferGroup);

      // Green floor praise ring when individual boy is praised with book open
      const highlightRing = new THREE.Mesh(
        this.track(new THREE.RingGeometry(0.46, 0.54, 28)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: 0x10b981,
            transparent: true,
            opacity: 0.0,
            side: THREE.DoubleSide,
          })
        )
      );
      highlightRing.rotation.x = -Math.PI / 2;
      highlightRing.position.set(0, 0.018, 0.05);
      root.add(highlightRing);

      // Moveable boy body group (can stand out of place behind/beside desk or sit cleanly in seat!)
      const bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      const shirtMat = this.track(
        new THREE.MeshStandardMaterial({ color: profile.shirtTone, roughness: 0.84 })
      );
      const hairMat = this.track(
        new THREE.MeshStandardMaterial({ color: profile.hairColor, roughness: 0.88 })
      );

      const shoeMat = this.track(
        new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.78 })
      );

      const pelvis = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.32, 0.12, 0.22)), trousersMat);
      pelvis.position.set(0, 0.46, 0.16);
      bodyGroup.add(pelvis);

      const createLeg = (lx: number) => {
        const thighPivot = new THREE.Group();
        thighPivot.position.set(lx, 0.46, 0.16);
        bodyGroup.add(thighPivot);

        const thighMesh = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(0.105, 0.28, 0.11)),
          trousersMat
        );
        thighMesh.position.set(0, -0.14, 0);
        thighMesh.castShadow = true;
        thighPivot.add(thighMesh);

        const kneePivot = new THREE.Group();
        kneePivot.position.set(0, -0.28, 0);
        thighPivot.add(kneePivot);

        const shinMesh = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(0.095, 0.36, 0.1)),
          trousersMat
        );
        shinMesh.position.set(0, -0.18, 0);
        shinMesh.castShadow = true;
        kneePivot.add(shinMesh);

        const shoeMesh = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(0.105, 0.06, 0.17)),
          shoeMat
        );
        shoeMesh.position.set(0, -0.39, -0.03);
        shoeMesh.castShadow = true;
        kneePivot.add(shoeMesh);

        return { thighPivot, kneePivot };
      };

      const leftLeg = createLeg(-0.09);
      const rightLeg = createLeg(0.09);

      const torsoPivot = new THREE.Group();
      torsoPivot.position.set(0, 0.51, 0.17);
      bodyGroup.add(torsoPivot);

      const chest = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.34, 0.4, 0.2)), shirtMat);
      chest.position.set(0, 0.21, 0);
      chest.castShadow = true;
      torsoPivot.add(chest);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.44, 0);
      torsoPivot.add(headPivot);

      const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.125, 14, 12)), skinMat);
      head.position.set(0, 0.12, 0);
      headPivot.add(head);

      const kippah = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(0.118, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.38)),
        kippahMat
      );
      kippah.position.set(0, 0.158, 0.028);
      kippah.rotation.x = 0.35;
      headPivot.add(kippah);

      [-0.042, 0.042].forEach((ex) => {
        const eye = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.012, 8, 8)), eyeMat);
        eye.position.set(ex, 0.128, -0.112);
        headPivot.add(eye);
      });

      const mouthMesh = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.036, 0.009, 0.01)),
        this.track(new THREE.MeshStandardMaterial({ color: 0xa35a4b, roughness: 0.7 }))
      );
      mouthMesh.position.set(0, 0.072, -0.115);
      headPivot.add(mouthMesh);

      const createArm = (side: -1 | 1) => {
        const armPivot = new THREE.Group();
        armPivot.position.set(side * 0.2, 0.37, 0);
        const upperArm = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.078, 0.22, 0.082)), shirtMat);
        upperArm.position.set(0, -0.09, -0.04);
        upperArm.rotation.x = 0.55;
        const foreArm = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.068, 0.22, 0.072)), shirtMat);
        foreArm.position.set(0, -0.17, -0.18);
        foreArm.rotation.x = 1.25;
        const hand = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.036, 8, 8)), skinMat);
        hand.position.set(0, -0.2, -0.3);
        armPivot.add(upperArm, foreArm, hand);
        torsoPivot.add(armPivot);
        return armPivot;
      };

      const leftArmPivot = createArm(-1);
      const rightArmPivot = createArm(1);

      this.scene.add(root);

      const rig: StudentRig = {
        profile,
        root,
        bodyGroup,
        torsoPivot,
        headPivot,
        leftArmPivot,
        rightArmPivot,
        leftThighPivot: leftLeg.thighPivot,
        rightThighPivot: rightLeg.thighPivot,
        leftKneePivot: leftLeg.kneePivot,
        rightKneePivot: rightLeg.kneePivot,
        leftPage,
        rightPage,
        coverMesh,
        mouthMesh,
        highlightRing,
        action: 'chatting',
        targetSeated: false,
        targetBookOpen: false,
        seatedAmount: 0,
        bookAmount: 0,
        phaseOffset: index * 1.13,
      };
      this.studentRigs.push(rig);
      this.studentMap.set(profile.id, rig);
    });
  }

  private redrawChalkboard() {
    const ctx = this.boardCtx;
    const grad = ctx.createLinearGradient(0, 0, 1024, 512);
    grad.addColorStop(0, '#1e362b');
    grad.addColorStop(0.5, '#254134');
    grad.addColorStop(1, '#1c3127');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    // Subtle chalk header
    ctx.fillStyle = 'rgba(248, 246, 238, 0.85)';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('בס״ד · כיתה ה׳', 512, 64);

    ctx.strokeStyle = 'rgba(248, 246, 238, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(80, 86);
    ctx.lineTo(944, 86);
    ctx.stroke();

    if (this.boardState.lessonWritten) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 252, 240, 0.96)';
      ctx.font = 'bold 54px Georgia, serif';
      ctx.fillText('שיעור חומש — פרשת יתרו', 540, 200);

      ctx.fillStyle = 'rgba(224, 242, 230, 0.92)';
      ctx.font = '44px Georgia, serif';
      ctx.fillText('ספר שמות · עמוד כ״ד', 540, 275);
    }

    // Corner bonus points box (top-left of board)
    if (this.boardState.bonusMinutes > 0) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
      ctx.lineWidth = 4;
      ctx.strokeRect(56, 114, 210, 148);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 56px Georgia, serif';
      if (this.boardState.bonusMinutes <= 2) {
        ctx.fillText(`+${this.boardState.bonusMinutes}`, 161, 185);
        ctx.font = '24px Georgia, serif';
        ctx.fillText('דקות בונוס', 161, 232);
      } else {
        ctx.font = 'bold 46px Georgia, serif';
        ctx.fillText('+2   +1', 161, 178);
        ctx.font = 'bold 28px Georgia, serif';
        ctx.fillStyle = '#bef264';
        ctx.fillText(`סה״כ +${this.boardState.bonusMinutes} דק׳`, 161, 232);
      }
    }

    this.boardTexture.needsUpdate = true;
  }

  public setMode(mode: 'demo' | 'practice') {
    this.mode = mode;
    this.clearSettlementTimers();
    this.manualYaw = 0;
    this.manualPitch = 0;
    if (this.modelTeacher) {
      this.modelTeacher.root.visible = mode === 'demo';
    }
  }

  public resetToNoisyClass() {
    this.clearSettlementTimers();
    this.classQuietStage = 'noisy';
    this.boardState = { lessonWritten: false, bonusMinutes: 0, timerActive: false };
    this.redrawChalkboard();
    this.timerLedMat.emissiveIntensity = 0;
    this.teacherState = { pose: 'entering', fingersOpen: 5, smileIntensity: 0.45 };
    this.teacherPosX = -2.2;
    this.teacherPosZ = -3.4;

    this.studentRigs.forEach((rig, idx) => {
      rig.targetSeated = false;
      rig.targetBookOpen = false;
      rig.seatedAmount = 0;
      rig.bookAmount = 0;
      rig.action = idx % 3 === 0 ? 'fidgeting' : 'chatting';
      (rig.highlightRing.material as THREE.MeshBasicMaterial).opacity = 0;
    });
  }

  public setModelTeacherState(next: ModelTeacherState) {
    this.teacherState = { ...next };
  }

  public setBoardState(next: Partial<BoardDisplayState>) {
    const prevTimer = this.boardState.timerActive;
    this.boardState = { ...this.boardState, ...next };
    this.redrawChalkboard();
    this.timerLedMat.emissiveIntensity = this.boardState.timerActive ? 1.15 : 0;
    if (!prevTimer && this.boardState.timerActive) {
      this.timerPressAnim = 1.0;
    }
  }

  public setAllStudentsAction(action: StudentAction) {
    for (const rig of this.studentRigs) {
      rig.action = action;
    }
  }

  /**
   * Resumes lively classroom chatter while students continue sitting down & opening books
   * after the timer/book-opening instruction (Round 2 before second hand signal).
   */
  public setResumedChatterState() {
    this.classQuietStage = 'noisy';
    this.studentRigs.forEach((rig) => {
      rig.action = 'chatting';
    });
  }

  /**
   * Hand raised with fingers still open -> class becomes ONLY PARTLY quiet:
   * half calm down, while others keep whispering/fidgeting.
   */
  public setPartialQuietState() {
    this.classQuietStage = 'partly_quiet';
    this.studentRigs.forEach((rig, idx) => {
      rig.action = idx % 2 === 0 ? 'calming' : 'whispering';
    });
  }

  /**
   * Fingers dropped & hand closed -> class becomes TOTALLY quiet (attentive).
   */
  public setTotallyQuietState() {
    this.classQuietStage = 'totally_quiet';
    for (const rig of this.studentRigs) {
      rig.action = 'attentive';
    }
  }

  public setStudentSeated(studentId: string, seated: boolean, bookOpen: boolean, action?: StudentAction) {
    const rig = this.studentMap.get(studentId);
    if (!rig) return;
    rig.targetSeated = seated;
    rig.targetBookOpen = bookOpen;
    if (action) rig.action = action;
  }

  public getPendingOrSeatedCount(): number {
    return this.studentRigs.filter(
      (r) => r.targetSeated || this.scheduledSeatIds.has(r.profile.id)
    ).length;
  }

  /**
   * Queues `count` unseated & unscheduled boys to sit down and open their books
   * one by one without cancelling already-queued boys.
   */
  public enqueueSeatBoys(
    count: number,
    intervalMsBetweenStudents: number,
    onStudentSeated?: (studentName: string, seatedTotal: number, totalBoys: number) => void
  ): number {
    if (count <= 0) return 0;
    const pending = this.studentRigs
      .filter((r) => !r.targetSeated && !this.scheduledSeatIds.has(r.profile.id))
      .slice(0, count);

    if (pending.length === 0) return 0;

    pending.forEach((rig) => {
      this.scheduledSeatIds.add(rig.profile.id);
      const now = Date.now();
      const seatAt = Math.max(now + 450, this.nextSeatAtMs);
      this.nextSeatAtMs = seatAt + intervalMsBetweenStudents;
      const sitDelayMs = Math.max(0, seatAt - now);

      const sitTimer = window.setTimeout(() => {
        if (this.disposed) return;
        rig.targetSeated = true;
        if (this.classQuietStage === 'totally_quiet') {
          rig.action = 'calming';
        } else if (this.classQuietStage === 'partly_quiet') {
          rig.action = 'whispering';
        } else {
          rig.action = 'chatting';
        }

        // Open book cleanly ~550ms after sitting into the chair
        const bookTimer = window.setTimeout(() => {
          if (this.disposed) return;
          rig.targetBookOpen = true;
          if (this.classQuietStage === 'totally_quiet') {
            rig.action = 'attentive';
          } else if (this.classQuietStage === 'partly_quiet') {
            rig.action = 'whispering';
          } else {
            rig.action = 'chatting';
          }
          const seatedTotal = this.studentRigs.filter(
            (r) => r.targetSeated && r.targetBookOpen
          ).length;
          onStudentSeated?.(rig.profile.name, seatedTotal, this.studentRigs.length);
        }, 550);
        this.settlementTimers.push(bookTimer);
      }, sitDelayMs);

      this.settlementTimers.push(sitTimer);
    });

    return pending.length;
  }

  /**
   * Used after user's practice evaluation:
   * Applies feedback-driven pacing so students sit one by one with a few seconds between them:
   * - Good routine -> every ~2.0s one more student sits & opens book cleanly (all 12 settled)
   * - Weak routine -> slow hesitant pacing (~3.8s between students) and unsettled students stand/fidget
   */
  public applyPracticeSettlement(
    seatedTarget: number,
    settleDurationSeconds: number,
    finalActions: Record<string, StudentAction>,
    onStudentSeated?: (studentName: string, totalSeatedNow: number) => void
  ) {
    this.clearSettlementTimers();
    const isStrong = seatedTarget >= 11 && settleDurationSeconds <= 6;
    const perStudentGapMs = isStrong ? 2000 : 3800;

    // If evaluation shows weak routine and too many sat down prematurely, return excess to standing
    this.studentRigs.forEach((rig, idx) => {
      if (idx >= seatedTarget) {
        rig.targetSeated = false;
        rig.targetBookOpen = false;
        rig.action = finalActions[rig.profile.id] || 'fidgeting';
      }
    });

    const toSit = this.studentRigs
      .slice(0, seatedTarget)
      .filter((rig) => !rig.targetSeated || !rig.targetBookOpen);

    let seatedCountSoFar = this.studentRigs.filter((r) => r.targetSeated && r.targetBookOpen).length;

    toSit.forEach((rig, i) => {
      this.scheduledSeatIds.add(rig.profile.id);
      const sitDelayMs = 500 + i * perStudentGapMs;
      const sitTimer = window.setTimeout(() => {
        if (this.disposed) return;
        const targetAction = finalActions[rig.profile.id] || 'attentive';
        rig.targetSeated = true;
        rig.action = targetAction;

        const bookTimer = window.setTimeout(() => {
          if (this.disposed) return;
          rig.targetBookOpen = true;
          seatedCountSoFar++;
          onStudentSeated?.(rig.profile.name, seatedCountSoFar);
        }, 500);
        this.settlementTimers.push(bookTimer);
      }, sitDelayMs);

      this.settlementTimers.push(sitTimer);
    });
  }

  private clearSettlementTimers() {
    for (const id of this.settlementTimers) clearTimeout(id);
    this.settlementTimers = [];
    this.scheduledSeatIds.clear();
    this.nextSeatAtMs = 0;
  }

  private bindInteractions(canvas: HTMLCanvasElement) {
    const onDown = (e: PointerEvent) => {
      this.isDragging = true;
      this.dragX = e.clientX;
      this.dragY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragX;
      const dy = e.clientY - this.dragY;
      this.dragX = e.clientX;
      this.dragY = e.clientY;
      this.manualYaw = THREE.MathUtils.clamp(this.manualYaw - dx * 0.003, -0.55, 0.55);
      this.manualPitch = THREE.MathUtils.clamp(this.manualPitch - dy * 0.002, -0.22, 0.22);
    };
    const onUp = () => {
      this.isDragging = false;
    };
    const onResize = () => this.resize();

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('resize', onResize);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.resize())
        : null;
    resizeObserver?.observe(this.container);

    this.disposables.push({
      dispose: () => {
        canvas.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('resize', onResize);
        resizeObserver?.disconnect();
      },
    });
  }

  public setTeacherProximityFeet(feet: number) {
    this.targetProximityFeet = THREE.MathUtils.clamp(feet, 1.0, 5.0);
  }

  public getCurrentCameraZ(): number {
    return this.currentCameraZ;
  }

  public resize() {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || 800);
    const h = Math.max(240, this.container.clientHeight || 520);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const delta = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.getElapsedTime();

      this.updateCamera(delta);
      this.updateModelTeacher(delta, elapsed);
      this.updateStudents(delta, elapsed);

      // Animate physical timer push button depression
      this.timerPressAnim = THREE.MathUtils.damp(this.timerPressAnim, 0, 8, delta);
      if (this.timerButtonMesh) {
        this.timerButtonMesh.position.y = 0.93 - this.timerPressAnim * 0.015;
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.frameId = window.setTimeout(tick, 65);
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
    if (this.mode === 'demo') {
      // Classroom perspective facing the Model Teacher & Chalkboard down the wide center aisle
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0.0, 5, delta);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 1.54, 5, delta);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, 1.15, 5, delta);

      const yawX = Math.sin(this.manualYaw) * 2.2;
      const pitchY = Math.sin(this.manualPitch) * 1.4;
      _lookVec.set(yawX, 1.42 + pitchY, -3.7);
      this.camera.lookAt(_lookVec);
    } else {
      // Teacher walks smoothly down the center aisle from Front Lectern (5.0 ft -> z = -3.55)
      // closer to the students (1.0 ft -> z = 1.45) via webcam proximity or slider
      const walkProgress = THREE.MathUtils.clamp((5.0 - this.targetProximityFeet) / 4.0, 0, 1);
      const targetZ = THREE.MathUtils.lerp(-3.55, 1.45, walkProgress);
      const targetY = THREE.MathUtils.lerp(1.56, 1.44, walkProgress);
      this.currentCameraZ = THREE.MathUtils.damp(this.currentCameraZ, targetZ, 5.2, delta);

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0.0, 5, delta);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, 5, delta);
      this.camera.position.z = this.currentCameraZ;

      const yawX = Math.sin(this.manualYaw) * 2.4;
      const pitchY = Math.sin(this.manualPitch) * 1.5;
      const lookZ = Math.max(this.currentCameraZ + 1.85, 0.5);
      _lookVec.set(yawX, 0.96 + pitchY, lookZ);
      this.camera.lookAt(_lookVec);
    }
  }

  private updateModelTeacher(delta: number, elapsed: number) {
    const tRig = this.modelTeacher;
    if (!tRig || !tRig.root.visible) return;

    const { pose, fingersOpen, smileIntensity, scanTargetId } = this.teacherState;

    let targetX = 0;
    let targetZ = -3.45;
    let targetRotY = 0;
    let torsoLeanX = 0;
    let headYaw = 0;
    let headPitch = 0;

    // Right arm defaults (relaxed by side)
    let rArmX = 0.05;
    let rArmZ = 0.08;
    let rForeX = -0.25;
    let handRotX = 0;
    let handRotY = 0;

    // Left arm defaults
    let lArmX = 0.08;
    let lArmZ = -0.08;

    if (pose === 'entering') {
      targetX = 0.0;
      targetZ = -3.45;
      torsoLeanX = 0.02;
    } else if (pose === 'writing_lesson') {
      targetX = 0.35;
      targetZ = -4.25;
      targetRotY = Math.PI * 0.82; // turned slightly toward chalkboard
      rArmX = -1.75;
      rArmZ = -0.15;
      rForeX = -0.4;
      rArmZ += Math.sin(elapsed * 8) * 0.08;
    } else if (pose === 'halt_countdown') {
      targetX = 0.0;
      targetZ = -3.35;
      targetRotY = 0;
      // Raise right arm cleanly up with palm facing straight out toward the class (+Z)
      rArmX = -1.38;
      rArmZ = 0.14;
      rForeX = -1.52;
      handRotX = -0.12;
      handRotY = 0;
      headYaw = Math.sin(elapsed * 0.9) * 0.08;
    } else if (pose === 'praising') {
      targetX = 0.0;
      targetZ = -3.35;
      targetRotY = 0;
      lArmX = -0.55;
      lArmZ = -0.25;
      rArmX = -0.48;
      rArmZ = 0.22;
      torsoLeanX = 0.04;
    } else if (pose === 'writing_bonus') {
      targetX = -1.35;
      targetZ = -4.25;
      targetRotY = -Math.PI * 0.82;
      rArmX = -1.8;
      rForeX = -0.35;
      rArmZ = Math.sin(elapsed * 9) * 0.07;
    } else if (pose === 'pressing_timer') {
      targetX = -0.58;
      targetZ = -3.28;
      targetRotY = -0.55;
      rArmX = -0.92;
      rArmZ = 0.12;
      rForeX = -0.35;
      torsoLeanX = 0.1;
    } else if (pose === 'scanning_praise') {
      targetX = 0.0;
      targetZ = -3.15;
      targetRotY = 0;
      const targetStudent = scanTargetId ? this.studentMap.get(scanTargetId) : null;
      if (targetStudent) {
        headYaw = THREE.MathUtils.clamp(-targetStudent.profile.x * 0.16, -0.45, 0.45);
        rArmX = -0.68;
        rArmZ = targetStudent.profile.x < 0 ? 0.18 : -0.12;
        rForeX = -0.3;
      } else {
        headYaw = Math.sin(elapsed * 1.4) * 0.28;
        lArmX = -0.35;
      }
    }

    this.teacherPosX = THREE.MathUtils.damp(this.teacherPosX, targetX, 4.5, delta);
    this.teacherPosZ = THREE.MathUtils.damp(this.teacherPosZ, targetZ, 4.5, delta);
    this.teacherRotY = THREE.MathUtils.damp(this.teacherRotY, targetRotY, 5.5, delta);

    tRig.root.position.set(this.teacherPosX, 0, this.teacherPosZ);
    tRig.root.rotation.y = this.teacherRotY;

    tRig.torsoPivot.rotation.x = THREE.MathUtils.damp(tRig.torsoPivot.rotation.x, torsoLeanX, 6, delta);
    tRig.headPivot.rotation.y = THREE.MathUtils.damp(tRig.headPivot.rotation.y, headYaw, 6, delta);
    tRig.headPivot.rotation.x = THREE.MathUtils.damp(tRig.headPivot.rotation.x, headPitch, 6, delta);

    tRig.leftArmPivot.rotation.x = THREE.MathUtils.damp(tRig.leftArmPivot.rotation.x, lArmX, 7, delta);
    tRig.leftArmPivot.rotation.z = THREE.MathUtils.damp(tRig.leftArmPivot.rotation.z, lArmZ, 7, delta);

    tRig.rightArmPivot.rotation.x = THREE.MathUtils.damp(tRig.rightArmPivot.rotation.x, rArmX, 7, delta);
    tRig.rightArmPivot.rotation.z = THREE.MathUtils.damp(tRig.rightArmPivot.rotation.z, rArmZ, 7, delta);
    tRig.rightForeArmPivot.rotation.x = THREE.MathUtils.damp(tRig.rightForeArmPivot.rotation.x, rForeX, 7, delta);
    tRig.handGroup.rotation.x = THREE.MathUtils.damp(tRig.handGroup.rotation.x, handRotX, 7, delta);
    tRig.handGroup.rotation.y = THREE.MathUtils.damp(tRig.handGroup.rotation.y, handRotY, 7, delta);

    // Individual finger curls:
    // fingersOpen = 5 -> all 5 extended
    // fingersOpen = 4 -> thumb (index 0) folded down
    // fingersOpen = 3 -> thumb + index (0, 1) folded
    // fingersOpen = 2 -> thumb + index + middle (0, 1, 2) folded
    // fingersOpen = 1 -> thumb + index + middle + ring (0..3) folded
    // fingersOpen = 0 -> ALL 5 fingers closed!
    const foldedCount = Math.max(0, Math.min(5, 5 - fingersOpen));
    tRig.fingerPivots.forEach((fPivot, idx) => {
      const isFolded = idx < foldedCount;
      const targetCurlX = isFolded ? 1.55 : 0.0;
      fPivot.rotation.x = THREE.MathUtils.damp(fPivot.rotation.x, targetCurlX, 11, delta);
    });

    // Warm authoritative yet friendly facial expression
    const mouthWidth = 1.0 + smileIntensity * 0.35;
    const isSpeaking = pose === 'praising' || pose === 'scanning_praise';
    const mouthOpenY = isSpeaking ? 1.0 + Math.abs(Math.sin(elapsed * 10)) * 0.9 : 1.0 + smileIntensity * 0.25;
    tRig.mouthMesh.scale.set(mouthWidth, mouthOpenY, 1);

    const browLift = smileIntensity * 0.008;
    tRig.leftEyebrow.position.y = 0.182 + browLift;
    tRig.rightEyebrow.position.y = 0.182 + browLift;
  }

  private updateStudents(delta: number, elapsed: number) {
    const scanId = this.teacherState.pose === 'scanning_praise' ? this.teacherState.scanTargetId : undefined;

    for (const rig of this.studentRigs) {
      const t = elapsed + rig.phaseOffset;

      rig.seatedAmount = THREE.MathUtils.damp(
        rig.seatedAmount,
        rig.targetSeated ? 1 : 0,
        4.2,
        delta
      );
      rig.bookAmount = THREE.MathUtils.damp(
        rig.bookAmount,
        rig.targetBookOpen ? 1 : 0,
        5.5,
        delta
      );

      // Standing grounded on floor in the open aisles & walking while noisy -> smoothly walks back & sits into chair
      const standing = 1 - rig.seatedAmount;
      const aisleDir = rig.profile.seatIndex === 1 || rig.profile.seatIndex === 3 ? 1 : -1;
      const isWalking =
        standing > 0.35 &&
        (rig.action === 'chatting' || rig.action === 'whispering' || rig.action === 'fidgeting');
      const walkCycle = t * 4.6;
      const walkX = isWalking ? Math.sin(t * 0.85) * 0.14 * standing : 0;
      const walkZ = isWalking ? Math.cos(t * 0.72) * 0.24 * standing : 0;

      const standOffsetX = aisleDir * 0.6 * standing + walkX;
      const standOffsetZ = 0.04 * standing + walkZ;
      const standLiftY =
        0.24 * standing + (isWalking ? Math.abs(Math.sin(walkCycle)) * 0.018 * standing : 0);
      const standTurnY =
        (aisleDir * 0.52 + (isWalking ? Math.sin(t * 0.9) * 0.45 : 0)) * standing;

      rig.bodyGroup.position.set(standOffsetX, standLiftY, standOffsetZ);
      rig.bodyGroup.rotation.y = standTurnY;

      // Articulate hip & knee joints: straight + walking stride when standing -> 90° bend when seated
      const strideAmp = isWalking ? 0.32 * standing : 0;
      const lSwing = Math.sin(walkCycle) * strideAmp;
      const rSwing = -lSwing;
      rig.leftThighPivot.rotation.x = rig.seatedAmount * (Math.PI / 2) + lSwing;
      rig.rightThighPivot.rotation.x = rig.seatedAmount * (Math.PI / 2) + rSwing;
      rig.leftKneePivot.rotation.x =
        rig.seatedAmount * (-Math.PI / 2) - Math.max(0, -lSwing) * 0.45;
      rig.rightKneePivot.rotation.x =
        rig.seatedAmount * (-Math.PI / 2) - Math.max(0, -rSwing) * 0.45;

      // Arms relax by sides & swing naturally while walking, then rest on desk when seated
      rig.leftArmPivot.rotation.x = -0.52 * standing + rSwing * 0.65;
      rig.rightArmPivot.rotation.x = -0.52 * standing + lSwing * 0.65;

      // Book pages visibility
      const isBookOpen = rig.bookAmount > 0.35;
      rig.leftPage.visible = isBookOpen;
      rig.rightPage.visible = isBookOpen;
      rig.leftPage.rotation.z = isBookOpen ? 0.1 : 0;
      rig.rightPage.rotation.z = isBookOpen ? -0.1 : 0;
      rig.coverMesh.scale.x = isBookOpen ? 1.05 : 0.6;

      // Student body action
      let torsoRotX = 0.08 * rig.seatedAmount;
      let torsoRotY = 0;
      let headRotX = isBookOpen ? 0.24 : 0.04;
      let headRotY = 0;
      let mouthScaleY = 1;

      if (rig.action === 'chatting' || rig.action === 'whispering') {
        torsoRotY = Math.sin(t * 2.5) * 0.22;
        headRotY = Math.cos(t * 2.1) * 0.36;
        mouthScaleY = 1 + Math.abs(Math.sin(t * 9)) * 0.9;
      } else if (rig.action === 'fidgeting') {
        torsoRotY = Math.sin(t * 3.1) * 0.18;
        headRotY = Math.sin(t * 2.2) * 0.28;
      } else if (rig.action === 'attentive' || rig.action === 'calming') {
        torsoRotX = 0.08 * rig.seatedAmount + Math.sin(t * 2.0) * 0.015;
        headRotX = isBookOpen ? 0.25 : 0.06;
      }

      rig.torsoPivot.rotation.x = THREE.MathUtils.damp(rig.torsoPivot.rotation.x, torsoRotX, 6, delta);
      rig.torsoPivot.rotation.y = THREE.MathUtils.damp(rig.torsoPivot.rotation.y, torsoRotY, 6, delta);
      rig.headPivot.rotation.x = THREE.MathUtils.damp(rig.headPivot.rotation.x, headRotX, 6, delta);
      rig.headPivot.rotation.y = THREE.MathUtils.damp(rig.headPivot.rotation.y, headRotY, 6, delta);
      rig.mouthMesh.scale.y = mouthScaleY;

      // Praise highlight ring when model teacher calls out this boy with book open
      const ringMat = rig.highlightRing.material as THREE.MeshBasicMaterial;
      const shouldGlow = scanId === rig.profile.id || (rig.targetSeated && rig.targetBookOpen && this.mode === 'demo');
      ringMat.opacity = THREE.MathUtils.damp(
        ringMat.opacity,
        scanId === rig.profile.id ? 0.8 : shouldGlow ? 0.28 : 0.0,
        6,
        delta
      );
    }
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clearSettlementTimers();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
