"use client";

import { useEffect, useRef, useState } from "react";

export default function VRShooter() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Paspausk START VR ir įeik į virtualų kambarį.");
  const [arReady, setArReady] = useState(false);
  const [spawnCount, setSpawnCount] = useState(0);

  useEffect(() => {
    let renderer: any;
    const arButton = document.createElement("button");
    arButton.textContent = "SCENA KRAUNAMA...";
    arButton.disabled = true;
    Object.assign(arButton.style, {
      position: "fixed", left: "50%", bottom: "28px", transform: "translateX(-50%)",
      padding: "15px 28px", border: "0", borderRadius: "999px",
      background: "#16a34a", color: "white", font: "800 16px system-ui",
      boxShadow: "0 8px 30px #0006", cursor: "pointer", zIndex: "2147483647",
      touchAction: "manipulation", minWidth: "180px", opacity: "0.8"
    });
    document.body.appendChild(arButton);

    // On-device WebXR diagnostics: visible in Quest without opening devtools.
    const debugPanel = document.createElement("div");
    Object.assign(debugPanel.style, {
      position: "fixed", left: "10px", right: "10px", bottom: "86px",
      maxHeight: "34vh", overflowY: "auto", padding: "10px 12px",
      borderRadius: "12px", border: "1px solid #ffffff55",
      background: "#07111fee", color: "#b9f6ca",
      font: "11px/1.45 ui-monospace, SFMono-Regular, monospace",
      whiteSpace: "pre-wrap", overflowWrap: "anywhere",
      zIndex: "2147483646", pointerEvents: "none"
    });
    debugPanel.textContent = "DEBUG VR\\n00 | Diagnostika paruošta";
    document.body.appendChild(debugPanel);
    const debugLog = (message: string) => {
      const time = new Date().toLocaleTimeString();
      const lines = (debugPanel.textContent || "").split("\\n");
      lines.push(time + " | " + message);
      debugPanel.textContent = lines.slice(-9).join("\\n");
    };
    debugLog("Scena ruošiama");

    let cleanup = () => { arButton.remove(); debugPanel.remove(); };
    let active = true;

    const start = async () => {
      const THREE = await import("three");
      const host = hostRef.current;
      if (!host || !active) return;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 30);
      // A movable rig lets the left VR joystick walk around the virtual room.
      const playerRig = new THREE.Group();
      scene.add(playerRig);
      playerRig.add(camera);
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType("local-floor");
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0x182536, 1);
      host.appendChild(renderer.domElement);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2.0));
      const light = new THREE.DirectionalLight(0xffffff, 2.2);
      light.position.set(1, 4, 2);
      scene.add(light);

      const spawned: any[] = [];
      const props: any[] = [];
      let hasCreatedPropTable = false;
      const grabbed = new Map<any, any>();
      const previousControllerPositions = new Map<any, any>();
      const controllerVelocities = new Map<any, any>();
      const splatterParticles: any[] = [];
      const physicsClock = new THREE.Clock();
      let floorY = 0;
      let libraryTableTop: any = null;
      let detectedSurfacePlanes: any[] = [];
      // Cached horizontal collision surfaces from the generated room (floor, tables, counters, seats, bed, etc.).
      const roomTopSurfaces: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; top: number }> = [];
      const raycaster = new THREE.Raycaster();
      let activeTool = 'grab';
      let paintColor = '#ff3b8d';
      const paintedMeshes = new WeakSet<any>();
      const tempMatrix = new THREE.Matrix4();
      const cameraRight = new THREE.Vector3();
      const cameraForward = new THREE.Vector3();

      // Only show tracked arms and hands; no torso, legs, or shoulders.
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xd99a70, roughness: 0.8, depthTest: false });
      const armMaterial = new THREE.MeshStandardMaterial({ color: 0x2563a6, roughness: 0.8, depthTest: false });
      const armMeshes = [-1, 1].map(() => {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1, 10), armMaterial);
        arm.renderOrder = 20;
        scene.add(arm);
        return arm;
      });
      const updateAvatarArms = (grips: any[]) => {
        const leftGrip = grips.find((grip: any) => grip.userData.handedness === "left");
        const rightGrip = grips.find((grip: any) => grip.userData.handedness === "right");
        const paired = [{ side: -1, grip: leftGrip, index: 0 }, { side: 1, grip: rightGrip, index: 1 }];
        paired.forEach(({ side, grip, index }) => {
          if (!grip) {
            armMeshes[index].visible = false;
            return;
          }
          armMeshes[index].visible = true;
          grip.updateWorldMatrix(true, false);
          const shoulder = camera.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(side * 0.22, -0.22, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())));
          const hand = new THREE.Vector3().setFromMatrixPosition(grip.matrixWorld);
          const delta = hand.clone().sub(shoulder);
          armMeshes[index].position.copy(shoulder).add(hand).multiplyScalar(0.5);
          armMeshes[index].quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
          armMeshes[index].scale.y = Math.max(0.08, delta.length());
        });
      };
      const handMaterial = new THREE.MeshStandardMaterial({ color: 0xd9a078, roughness: 0.85 });
      const makeSimpleHand = (isLeft: boolean) => {
        const hand = new THREE.Group();
        // One continuous hand silhouette: wrist, palm, four fingers and side thumb.
        // This avoids the disconnected "fingers sitting on top of knuckles" look.
        const outline = new THREE.Shape();
        const mirror = isLeft ? 1 : -1;
        outline.moveTo(-0.043, -0.105);
        outline.quadraticCurveTo(-0.052, -0.055, -0.060, 0.005);
        outline.quadraticCurveTo(-0.064, 0.035, -0.087, 0.065);
        outline.quadraticCurveTo(-0.102, 0.085, -0.092, 0.105);
        outline.quadraticCurveTo(-0.081, 0.123, -0.065, 0.110);
        outline.lineTo(-0.040, 0.078);
        // A compact palm base; the four fingers are separate rounded 3D meshes below.
        outline.lineTo(-0.045, 0.105);
        outline.quadraticCurveTo(-0.043, 0.119, -0.026, 0.120);
        outline.lineTo(0.038, 0.120);
        outline.quadraticCurveTo(0.060, 0.118, 0.060, 0.099);
        outline.lineTo(0.053, 0.105);
        outline.quadraticCurveTo(0.063, 0.080, 0.057, 0.055);
        outline.quadraticCurveTo(0.054, 0.025, 0.047, -0.005);
        outline.lineTo(0.043, -0.105);
        outline.quadraticCurveTo(0, -0.122, -0.043, -0.105);
        const handGeometry = new THREE.ExtrudeGeometry(outline, {
          depth: 0.025,
          bevelEnabled: true,
          bevelSegments: 3,
          steps: 1,
          bevelSize: 0.006,
          bevelThickness: 0.005,
          curveSegments: 8,
        });
        const handMesh = new THREE.Mesh(handGeometry, handMaterial);
        // Shape's vertical axis becomes the controller's forward direction.
        handMesh.rotation.x = -Math.PI / 2;
        // Mirror only across the palm width; never flip the fingers toward the wrist.
        handMesh.scale.x = isLeft ? 1 : -1;
        hand.add(handMesh);
        // Four distinct tapered fingers with rounded tips and real 3D volume.
        const fingerSpecs = [
          { x: -0.032, length: 0.112, radius: 0.0105 },
          { x: -0.003, length: 0.132, radius: 0.0108 },
          { x: 0.027, length: 0.119, radius: 0.0105 },
          { x: 0.054, length: 0.096, radius: 0.0095 },
        ];
        fingerSpecs.forEach(({ x, length, radius }) => {
          const finger = new THREE.Group();
          const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(radius * 0.68, radius, length, 12, 1, false),
            handMaterial
          );
          shaft.rotation.x = -Math.PI / 2;
          shaft.position.z = -0.112 - length / 2;
          finger.add(shaft);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.68, 12, 10), handMaterial);
          tip.position.z = -0.112 - length;
          finger.add(tip);
          const knuckle = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), handMaterial);
          knuckle.position.z = -0.112;
          finger.add(knuckle);
          finger.position.x = x * (isLeft ? 1 : -1);
          hand.add(finger);
        });
        const middleFinger = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.105, 5, 10), handMaterial);
        middleFinger.rotation.x = Math.PI / 2;
        middleFinger.position.set(0.012, 0.115, -0.285);
        middleFinger.scale.y = 0.55;
        middleFinger.visible = isLeft;
        hand.add(middleFinger);
        hand.userData.middleFinger = middleFinger;
        return hand;
      };
      const makeStickman = () => {
        const person = new THREE.Group();
        person.userData.health = 300;
        // Humanoids are simulated from rest; the physics loop applies gravity every frame.
        const skin = new THREE.MeshStandardMaterial({ color: 0xc98f6b, roughness: 0.72 });
        const shirt = new THREE.MeshStandardMaterial({ color: 0x354e68, roughness: 0.92 });
        const pants = new THREE.MeshStandardMaterial({ color: 0x252b35, roughness: 0.95 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x171b22, roughness: 0.82 });
        const hair = new THREE.MeshStandardMaterial({ color: 0x30251f, roughness: 0.95 });
        const shoeMat = new THREE.MeshStandardMaterial({ color: 0x242a31, roughness: 0.8 });
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.35 });

        const sphere = (radius: number, material: any, position: [number, number, number]) => {
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 16), material);
          mesh.position.set(...position);
          person.add(mesh);
          return mesh;
        };
        // Articulated skeleton: every limb is split into bones connected by spring-damped pivots.
        const joints: any[] = [];
        const makeJoint = (parent: any, position: [number, number, number], stiffness = 34, damping = 8) => {
          const pivot = new THREE.Group();
          pivot.position.set(...position);
          pivot.userData.jointPhysics = { stiffness, damping, velocity: new THREE.Vector3(), rest: new THREE.Vector3() };
          parent.add(pivot);
          joints.push(pivot);
          return pivot;
        };
        const makeBone = (parent: any, end: [number, number, number], radius: number, material: any) => {
          const vector = new THREE.Vector3(...end);
          const length = vector.length();
          const bone = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.88, radius, length, 14), material);
          bone.position.copy(vector).multiplyScalar(0.5);
          bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vector.clone().normalize());
          parent.add(bone);
          return bone;
        };
        const jointBall = (parent: any, radius: number, material: any) => {
          const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 12), material);
          parent.add(ball);
          return ball;
        };

        // A readable 1.55 m humanoid with independently moving head, arms, elbows, hips and knees.
        const head = sphere(0.118, skin, [0, 1.40, 0]);
        const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.121, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.48), hair);
        hairCap.position.set(0, 1.445, -0.005);
        person.add(hairCap);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.13, 16), skin);
        neck.position.y = 1.22;
        person.add(neck);
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.48, 8, 20), shirt);
        torso.scale.set(1, 1.05, 0.82);
        torso.position.y = 0.91;
        person.add(torso);

        // Visible shoulder girdle bridges the torso to both upper arms.
        const shoulderYoke = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.105, 0.28, 8, 16),
          shirt
        );
        shoulderYoke.rotation.z = Math.PI / 2;
        shoulderYoke.scale.z = 0.82;
        shoulderYoke.position.set(0, 1.075, 0);
        person.add(shoulderYoke);

        for (const side of [-1, 1]) {
          const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.092, 18, 14), shirt);
          shoulderCap.scale.set(1.0, 1.12, 0.92);
          shoulderCap.position.set(side * 0.225, 1.065, 0);
          person.add(shoulderCap);
          const shoulder = makeJoint(person, [side * 0.245, 1.065, 0], 30, 7);
          jointBall(shoulder, 0.068, shirt);
          makeBone(shoulder, [side * 0.11, -0.18, 0.01], 0.052, shirt);
          const elbow = makeJoint(shoulder, [side * 0.11, -0.18, 0.01], 25, 6);
          jointBall(elbow, 0.047, skin);
          makeBone(elbow, [side * 0.11, -0.18, 0.02], 0.043, skin);
          const wrist = makeJoint(elbow, [side * 0.11, -0.18, 0.02], 22, 6);
          jointBall(wrist, 0.035, skin);

          const hip = makeJoint(person, [side * 0.10, 0.69, 0], 38, 9);
          makeBone(hip, [side * 0.015, -0.30, 0], 0.065, pants);
          const knee = makeJoint(hip, [side * 0.015, -0.30, 0], 32, 8);
          jointBall(knee, 0.052, pants);
          makeBone(knee, [side * 0.015, -0.27, 0], 0.050, pants);
          const ankle = makeJoint(knee, [side * 0.015, -0.27, 0], 24, 7);
          const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.085, 0.25), shoeMat);
          shoe.position.set(0, -0.035, 0.10);
          ankle.add(shoe);
        }
        person.userData.joints = joints;
        const earL = sphere(0.025, skin, [-0.115, 1.40, 0]);
        const earR = sphere(0.025, skin, [0.115, 1.40, 0]);
        // More natural face: eye whites, irises, brows, nose bridge and shaped mouth.
        const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf4eee5, roughness: 0.38 });
        const irisMat = new THREE.MeshStandardMaterial({ color: 0x4b786f, roughness: 0.28 });
        const browMat = new THREE.MeshStandardMaterial({ color: 0x382820, roughness: 0.9 });
        for (const x of [-0.047, 0.047]) {
          sphere(0.024, eyeWhite, [x, 1.431, 0.119]);
          sphere(0.012, irisMat, [x, 1.431, 0.139]);
          sphere(0.0065, eyeMat, [x, 1.431, 0.148]);
          const brow = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.018), browMat);
          brow.position.set(x, 1.468, 0.119);
          brow.rotation.z = x < 0 ? 0.10 : -0.10;
          person.add(brow);
        }
        const noseBridge = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 12), skin);
        noseBridge.scale.set(0.72, 1.45, 0.82);
        noseBridge.position.set(0, 1.405, 0.132);
        person.add(noseBridge);
        const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), skin);
        noseTip.scale.set(1.0, 0.72, 0.8);
        noseTip.position.set(0, 1.386, 0.145);
        person.add(noseTip);
        const nostrilMat = new THREE.MeshStandardMaterial({ color: 0x805642, roughness: 0.8 });
        sphere(0.0045, nostrilMat, [-0.011, 1.378, 0.16]);
        sphere(0.0045, nostrilMat, [0.011, 1.378, 0.16]);
        const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.006, 7, 18, Math.PI), new THREE.MeshStandardMaterial({ color: 0x8e514b, roughness: 0.75 }));
        mouth.position.set(0, 1.345, 0.139);
        mouth.rotation.z = Math.PI;
        person.add(mouth);

        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(0.34, 24),
          new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.008;
        person.add(shadow);
        return person;
      };

      const initializeDadAI = (person: any) => {
        person.userData.dadAI = {
          activity: "wander",
          target: null,
          timer: 2 + Math.random() * 3,
          homeActivity: 0,
          facing: person.rotation.y,
        };
      };

      const reticle = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.09, 0.115, 32),
        new THREE.MeshBasicMaterial({ color: 0x55ff9a, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      reticle.add(ring);
      reticle.visible = false;
      scene.add(reticle);

      let hitTestSource: any = null;
      let viewerSpace: any = null;
      let currentHitMatrix: any = null;
      let hasSpawnedFirst = false;
      let hasSpawnedRoom = false;
      let collisionRoom: any = null;
      let fridgeGroup: any = null;
      // Room walls are built at +/-6 m; collision bounds must use that same edge.
      const roomHalfSize = 6.0;
      // Remember the player's current floor to avoid snapping back to ground between stair frames.
      let playerFloorHeight = 0;
      const stairStartZ = 3.75;
      const stairCount = 16;
      const stairRun = 0.36;

      // A 12 x 12 m furnished home layout anchors the sandbox and gives every spawn a clear boundary.
      const makeRoom = (origin: any, right: any, forward: any) => {
        const room = new THREE.Group();
        room.position.copy(origin);
        collisionRoom = room;
        // Subtle procedural plaster and oak textures keep the room from looking like flat game geometry.
        const makePatternTexture = (kind: "plaster" | "wood") => {
          const canvas = document.createElement("canvas");
          canvas.width = 512; canvas.height = 512;
          const ctx = canvas.getContext("2d")!;
          if (kind === "plaster") {
            ctx.fillStyle = "#e9e3d8"; ctx.fillRect(0, 0, 512, 512);
            for (let i = 0; i < 18000; i++) {
              const x = Math.random() * 512, y = Math.random() * 512;
              const alpha = Math.random() * 0.09;
              ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(80,70,55,${alpha})`;
              ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
            }
          } else {
            ctx.fillStyle = "#98683f"; ctx.fillRect(0, 0, 512, 512);
            for (let row = 0; row < 8; row++) {
              const y = row * 64;
              ctx.fillStyle = row % 2 ? "#a8794e" : "#8e603b";
              ctx.fillRect(0, y + 2, 512, 60);
              ctx.strokeStyle = "rgba(48,27,13,0.28)"; ctx.lineWidth = 2;
              ctx.strokeRect(1, y + 2, 510, 60);
              for (let line = 0; line < 18; line++) {
                const yy = y + 5 + Math.random() * 54;
                ctx.strokeStyle = `rgba(54,31,16,${Math.random() * 0.16})`;
                ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yy);
                ctx.bezierCurveTo(150, yy - 5, 340, yy + 5, 512, yy); ctx.stroke();
              }
            }
          }
          const texture = new THREE.CanvasTexture(canvas);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = 4;
          return texture;
        };
        const plasterTexture = makePatternTexture("plaster");
        const woodTexture = makePatternTexture("wood");
        const wallMats = [
          new THREE.MeshStandardMaterial({ color: 0xf2cf45, map: plasterTexture, roughness: 0.96, side: THREE.DoubleSide }),
          new THREE.MeshStandardMaterial({ color: 0x277fc4, map: plasterTexture, roughness: 0.96, side: THREE.DoubleSide }),
          new THREE.MeshStandardMaterial({ color: 0xf0d45d, map: plasterTexture, roughness: 0.96, side: THREE.DoubleSide }),
          new THREE.MeshStandardMaterial({ color: 0x347fb4, map: plasterTexture, roughness: 0.96, side: THREE.DoubleSide })
        ];
        const edgeMat = new THREE.LineBasicMaterial({ color: 0x58c9ff, transparent: true, opacity: 0.25 });
        const floorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTexture, roughness: 0.78 });
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), floorMat);
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = 0;
        room.add(floor);

        // Furnished living-room details: rug, skirting, window, framed art and warm lamps.
        const rug = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.025, 1.65), new THREE.MeshStandardMaterial({ color: 0x8c5360, roughness: 1 }));
        rug.position.set(0, 0.018, 0.35);
        room.add(rug);
        const trimMat = new THREE.MeshStandardMaterial({ color: 0xe4d8c6, roughness: 0.85 });
        for (const [x, z, sx, sz] of [[0, -5.94, 12, 0.08], [0, 5.94, 12, 0.08], [-5.94, 0, 0.08, 12], [5.94, 0, 0.08, 12]] as number[][]) {
          const trim = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.16, sz), trimMat);
          trim.position.set(x, 0.08, z);
          room.add(trim);
        }
        const frameMat = new THREE.MeshStandardMaterial({ color: 0x6a452d, roughness: 0.75 });
        const artMat = new THREE.MeshStandardMaterial({ color: 0x4f8190, roughness: 0.9 });
        const picture = new THREE.Group();
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.72, 0.07), frameMat);
        const art = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.57), artMat);
        art.position.z = 0.041;
        picture.add(frame, art);
        picture.position.set(-2.2, 1.95, -5.88);
        room.add(picture);
        const windowGroup = new THREE.Group();
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.05), new THREE.MeshStandardMaterial({ color: 0x8ec9e8, emissive: 0x24465a, roughness: 0.25 }));
        windowGroup.add(glass);
        const windowFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.18, 0.08), frameMat);
        windowFrame.position.z = -0.035;
        windowGroup.add(windowFrame);
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.08, 0.1), trimMat);
        mullion.position.z = 0.035;
        windowGroup.add(mullion);
        windowGroup.position.set(2.2, 1.85, -5.88);
        room.add(windowGroup);
        // Curtain rails, soft fabric panels and a sill make the window feel built into the wall.
        const curtainMat = new THREE.MeshStandardMaterial({ color: 0xf1e8d8, roughness: 1, side: THREE.DoubleSide });
        const curtainRail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.85, 10), frameMat);
        curtainRail.rotation.z = Math.PI / 2;
        curtainRail.position.set(2.2, 2.48, -5.79);
        room.add(curtainRail);
        for (const side of [-1, 1]) {
          const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.2, 0.055), curtainMat);
          curtain.position.set(2.2 + side * 0.72, 1.83, -5.78);
          room.add(curtain);
        }
        const sill = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.07, 0.18), trimMat);
        sill.position.set(2.2, 1.27, -5.78);
        room.add(sill);
        // A proper interior door with casing, recessed panels and a metal handle.
        const doorGroup = new THREE.Group();
        const doorMat = new THREE.MeshStandardMaterial({ color: 0x805536, roughness: 0.76 });
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.12, 0.09), doorMat);
        door.position.y = 1.06;
        door.visible = false; // Leave the entrance physically open so the player can walk outside.
        doorGroup.add(door);
        const panelMat = new THREE.MeshStandardMaterial({ color: 0x986b47, roughness: 0.8 });
        for (const y of [0.58, 1.55]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.025), panelMat);
          panel.position.set(0, y, 0.058);
          doorGroup.add(panel);
        }
        const handle = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshStandardMaterial({ color: 0xc5a45f, metalness: 0.8, roughness: 0.25 }));
        handle.position.set(0.32, 1.0, 0.12);
        doorGroup.add(handle);
        // Build only the two jambs and header; a solid rectangle here would block the doorway.
        for (const side of [-1, 1]) {
          const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.20, 0.14), trimMat);
          jamb.position.set(side * 0.52, 1.10, -0.035);
          doorGroup.add(jamb);
        }
        const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.12, 0.14), trimMat);
        doorHeader.position.set(0, 2.20, -0.035);
        doorGroup.add(doorHeader);
        doorGroup.position.set(-4.65, 0, -5.82);
        room.add(doorGroup);
        // Exterior front steps descend from the doorway toward the sidewalk.
        const stepMat = new THREE.MeshStandardMaterial({ color: 0xb8b1a5, roughness: 0.95 });
        for (let i = 0; i < 5; i++) {
          const step = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.42), stepMat);
          step.position.set(-4.65, -0.07 - i * 0.14, -6.18 - i * 0.39);
          room.add(step);
        }
        const porch = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.16, 0.62), stepMat);
        porch.position.set(-4.65, 0.02, -5.98);
        room.add(porch);
        // A small front garden, sidewalk, asphalt street and curb.
        const outdoorGround = new THREE.Mesh(new THREE.PlaneGeometry(42, 46), new THREE.MeshStandardMaterial({ color: 0x66834f, roughness: 1 }));
        outdoorGround.rotation.x = -Math.PI / 2;
        outdoorGround.position.set(0, -0.72, -28);
        room.add(outdoorGround);
        const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(42, 0.12, 3.2), new THREE.MeshStandardMaterial({ color: 0xbdb9ae, roughness: 1 }));
        sidewalk.position.set(0, -0.48, -9.0);
        room.add(sidewalk);
        const curb = new THREE.Mesh(new THREE.BoxGeometry(42, 0.20, 0.22), new THREE.MeshStandardMaterial({ color: 0xddd8cd, roughness: 1 }));
        curb.position.set(0, -0.38, -10.65);
        room.add(curb);
        const road = new THREE.Mesh(new THREE.PlaneGeometry(42, 18), new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 1 }));
        road.rotation.x = -Math.PI / 2;
        road.position.set(0, -0.70, -20);
        room.add(road);
        const roadLineMat = new THREE.MeshBasicMaterial({ color: 0xe9dfb8 });
        for (let x = -19; x <= 19; x += 4) {
          const dash = new THREE.Mesh(new THREE.BoxGeometry(2, 0.015, 0.12), roadLineMat);
          dash.position.set(x, -0.685, -20);
          room.add(dash);
        }
        // Neighboring two-storey homes with roofs, windows, doors and small gardens.
        const makeStreetHouse = (x: number, z: number, wallColor: number, roofColor: number) => {
          const house = new THREE.Group();
          const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.96 });
          const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.92 });
          const glassMat = new THREE.MeshStandardMaterial({ color: 0x8bc4dc, emissive: 0x183746, roughness: 0.3 });
          const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.2, 4.8), wallMat);
          body.position.y = 2.1; house.add(body);
          const roof = new THREE.Mesh(new THREE.ConeGeometry(4.0, 2.2, 4), roofMat);
          roof.rotation.y = Math.PI / 4; roof.position.y = 5.25; house.add(roof);
          for (const wx of [-1.45, 1.45]) for (const wy of [1.65, 3.25]) {
            const window = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.9, 0.08), glassMat);
            window.position.set(wx, wy, 2.44); house.add(window);
            const sill = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.10, 0.16), stepMat);
            sill.position.set(wx, wy - 0.5, 2.48); house.add(sill);
          }
          const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.10), frameMat);
          frontDoor.position.set(0, 0.95, 2.46); house.add(frontDoor);
          house.position.set(x, -0.72, z);
          room.add(house);
          const path = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 3.0), stepMat);
          path.position.set(x, -0.62, z + 4.0); room.add(path);
          const lawn = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.08, 4.0), new THREE.MeshStandardMaterial({ color: 0x537a42, roughness: 1 }));
          lawn.position.set(x, -0.66, z + 6.1); room.add(lawn);
        };
        makeStreetHouse(-10.5, -17.5, 0xe4c9a5, 0x75463b);
        makeStreetHouse(0.5, -17.5, 0xd7dce0, 0x4c5868);
        makeStreetHouse(11.5, -17.5, 0xe6d7b8, 0x8b6744);
        makeStreetHouse(-10.5, -29, 0xd5b9a2, 0x566b7a);
        makeStreetHouse(10.5, -29, 0xe3c7c1, 0x6d514a);
        const sofaMat = new THREE.MeshStandardMaterial({ color: 0x526d7d, roughness: 0.95 });
        const sofa = new THREE.Group();
        const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 0.68), sofaMat);
        seat.position.y = 0.42;
        sofa.add(seat);
        const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 0.2), sofaMat);
        back.position.set(0, 0.78, -0.25);
        sofa.add(back);
        for (const x of [-0.82, 0.82]) {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.52, 0.68), sofaMat);
          arm.position.set(x, 0.62, 0);
          sofa.add(arm);
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8), frameMat);
          foot.position.set(x * 0.82, 0.09, 0.22);
          sofa.add(foot);
        }
        sofa.position.set(0, 0, 4.35);
        room.add(sofa);
        // Individual seat and back cushions, piping and throw pillows.
        const cushionMat = new THREE.MeshStandardMaterial({ color: 0x78909a, roughness: 0.98 });
        for (const x of [-0.52, 0, 0.52]) {
          const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.57), cushionMat);
          cushion.position.set(x, 0.61, 4.34);
          room.add(cushion);
        }
        for (const x of [-0.55, 0.55]) {
          const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.16), new THREE.MeshStandardMaterial({ color: x < 0 ? 0xc9a879 : 0x8eabb0, roughness: 1 }));
          pillow.position.set(x, 0.92, 4.16);
          pillow.rotation.z = x < 0 ? -0.12 : 0.12;
          room.add(pillow);
        }
        // Low coffee table and television console across from the sofa.
        const coffee = new THREE.Group();
        const coffeeWood = new THREE.MeshStandardMaterial({ color: 0x9a6842, roughness: 0.8 });
        const coffeeTop = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 0.72), coffeeWood);
        coffeeTop.position.y = 0.42;
        coffee.add(coffeeTop);
        for (const x of [-0.58, 0.58]) for (const z of [-0.27, 0.27]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.4, 0.055), frameMat);
          leg.position.set(x, 0.2, z);
          coffee.add(leg);
        }
        coffee.position.set(0, 0, 2.8);
        room.add(coffee);
        const cabinetMat = new THREE.MeshStandardMaterial({ color: 0xe7e2d7, roughness: 0.88 });
        const tvConsole = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.42), cabinetMat);
        tvConsole.position.set(0, 0.22, 0.1);
        room.add(tvConsole);
        const tvFrame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.02, 0.09), frameMat);
        tvFrame.position.set(0, 1.12, -0.13);
        room.add(tvFrame);
        const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.89), new THREE.MeshStandardMaterial({ color: 0x101923, emissive: 0x172b3b, emissiveIntensity: 0.18, roughness: 0.22 }));
        tvScreen.position.set(0, 1.12, -0.078);
        room.add(tvScreen);
        const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 16), frameMat);
        lampBase.position.set(4.7, 0.04, 4.2);
        room.add(lampBase);
        const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.25, 10), frameMat);
        lampStem.position.set(4.7, 0.68, 4.2);
        room.add(lampStem);
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 0.32, 16), new THREE.MeshStandardMaterial({ color: 0xf0d6a0, emissive: 0x6b4218, emissiveIntensity: 0.25 }));
        shade.position.set(4.7, 1.38, 4.2);
        room.add(shade);
        const lampLight = new THREE.PointLight(0xffd49a, 1.1, 4);
        lampLight.position.set(4.7, 1.35, 4.2);
        room.add(lampLight);
        // Real wooden floorboards replace the editor-like grid. Thin seams add depth.
        const floorSeams = new THREE.Group();
        const seamMat = new THREE.MeshStandardMaterial({ color: 0x49301f, roughness: 1 });
        for (let z = -5.5; z <= 5.5; z += 0.5) {
          const seam = new THREE.Mesh(new THREE.BoxGeometry(12, 0.004, 0.008), seamMat);
          seam.position.set(0, 0.006, z);
          floorSeams.add(seam);
        }
        for (let x = -5.5; x <= 5.5; x += 1.5) for (let z = -5.75; z <= 5.75; z += 1.0) {
          const endSeam = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.004, 0.5), seamMat);
          endSeam.position.set(x, 0.006, z);
          floorSeams.add(endSeam);
        }
        room.add(floorSeams);
        // The front wall is intentionally omitted: the entrance opens directly onto the street.
        const wallSpecs = [
          { x: 0, z: 6, ry: 0 },
          { x: -6, z: 0, ry: Math.PI / 2 },
          { x: 6, z: 0, ry: Math.PI / 2 }
        ];
        wallSpecs.forEach((spec, index) => {
          const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), wallMats[index]);
          wall.position.set(spec.x, 3, spec.z);
          wall.rotation.y = spec.ry;
          room.add(wall);
        });
        // Open-plan second storey: a stairwell opening remains clear on the left.
        const upperFloorMat = new THREE.MeshStandardMaterial({ color: 0x9b6b43, map: woodTexture, roughness: 0.82 });
        const upperFloorParts = [
          { x: 0, z: -4.05, sx: 12, sz: 3.9 },
          // Split the front landing around the staircase so the stairs are not buried under the floor.
          { x: -5.6, z: 1.95, sx: 0.8, sz: 8.1 },
          // Keep the stairwell opening only slightly wider than the stairs and handrails.
          { x: 0.6, z: 1.95, sx: 7.2, sz: 8.1 }
        ];
        upperFloorParts.forEach((part) => {
          const slab = new THREE.Mesh(new THREE.BoxGeometry(part.sx, 0.18, part.sz), upperFloorMat);
          slab.position.set(part.x, 2.91, part.z);
          room.add(slab);
        });
        // Walkable staircase, rising from the living room to the upstairs landing.
        const stairWood = new THREE.MeshStandardMaterial({ color: 0x80502f, roughness: 0.84 });
        const stairTrim = new THREE.MeshStandardMaterial({ color: 0xe6d4bb, roughness: 0.78 });
        const stairX = -4.1;
        const stairRise = 3 / stairCount;
        for (let i = 0; i < stairCount; i++) {
          const step = new THREE.Mesh(new THREE.BoxGeometry(1.62, stairRise, stairRun + 0.025), stairWood);
          step.position.set(stairX, stairRise * (i + 0.5), stairStartZ - i * stairRun);
          room.add(step);
          const nosing = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.035, 0.055), stairTrim);
          nosing.position.set(stairX, stairRise * (i + 1) - 0.012, stairStartZ - i * stairRun + stairRun * 0.47);
          room.add(nosing);
        }
        // Handrails follow the stair slope on both sides.
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.10, 5.85), stairTrim);
          rail.position.set(stairX + side * 0.91, 1.62, 0.95);
          rail.rotation.x = -Math.atan2(2.75, 5.85);
          room.add(rail);
          for (let i = 0; i < 7; i++) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.72, 0.065), stairTrim);
            const z = stairStartZ - i * 0.87;
            const y = 0.42 + i * 0.39;
            post.position.set(stairX + side * 0.91, y, z);
            room.add(post);
          }
        }
        // Upstairs bedroom furniture makes the second floor visibly usable.
        const upstairsBed = new THREE.Group();
        const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.42, 2.35), frameMat);
        bedBase.position.y = 0.21;
        upstairsBed.add(bedBase);
        const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.20, 2.25), new THREE.MeshStandardMaterial({ color: 0xe8e3d9, roughness: 0.98 }));
        mattress.position.y = 0.51;
        upstairsBed.add(mattress);
        const duvet = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.12, 1.35), new THREE.MeshStandardMaterial({ color: 0x7796a5, roughness: 1 }));
        duvet.position.set(0, 0.67, 0.36);
        upstairsBed.add(duvet);
        for (const x of [-0.52, 0.52]) {
          const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.42), new THREE.MeshStandardMaterial({ color: 0xf5f0e8, roughness: 1 }));
          pillow.position.set(x, 0.68, -0.78);
          upstairsBed.add(pillow);
        }
        upstairsBed.position.set(1.45, 3, -4.15);
        room.add(upstairsBed);
        // Roof is high enough to leave the upstairs room comfortable.
        const roof = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ color: 0xf1eee5, roughness: 0.96, side: THREE.DoubleSide }));
        roof.rotation.x = Math.PI / 2;
        roof.position.y = 6;
        room.add(roof);
        for (const x of [-3.8, 0, 3.8]) for (const z of [-3.8, 0, 3.8]) {
          const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.055, 20), new THREE.MeshStandardMaterial({ color: 0xfff0c2, emissive: 0xffd66b, emissiveIntensity: 0.65 }));
          fixture.position.set(x, 2.94, z);
          room.add(fixture);
          const spot = new THREE.PointLight(0xffe6b3, 0.55, 5);
          spot.position.set(x, 2.72, z);
          room.add(spot);
        }
        const ceilingLamp = new THREE.Mesh(new THREE.SphereGeometry(0.20, 20, 14), new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd56b, emissiveIntensity: 1.1 }));
        ceilingLamp.position.set(0, 2.72, 0);
        room.add(ceilingLamp);
        const ceilingLight = new THREE.PointLight(0xffdf9e, 1.35, 8);
        ceilingLight.position.set(0, 2.55, 0);
        room.add(ceilingLight);
        // Dining corner and kitchen counter make the larger room read as a home.
        const woodTop = new THREE.MeshStandardMaterial({ color: 0xb77b49, roughness: 0.78 });

        const diningTable = new THREE.Group();
        const diningTop = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.10, 1.0), woodTop);
        diningTop.position.y = 0.78;
        diningTable.add(diningTop);
        for (const x of [-0.78, 0.78]) for (const z of [-0.38, 0.38]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.76, 0.075), frameMat);
          leg.position.set(x, 0.38, z);
          diningTable.add(leg);
        }
        diningTable.position.set(3.1, 0, -1.1);
        room.add(diningTable);
        for (const x of [2.35, 3.85]) {
          const chair = new THREE.Group();
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.10, 0.52), sofaMat);
          seat.position.y = 0.48;
          chair.add(seat);
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.62, 0.09), sofaMat);
          back.position.set(0, 0.80, -0.22);
          chair.add(back);
          chair.position.set(x, 0, -1.1);
          room.add(chair);
        }
        const kitchenBase = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.82, 0.62), cabinetMat);
        kitchenBase.position.set(-3.9, 0.41, -4.9);
        room.add(kitchenBase);
        const kitchenCounter = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.10, 0.72), woodTop);
        kitchenCounter.position.set(-3.9, 0.87, -4.9);
        room.add(kitchenCounter);
        const upperCabinet = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.72, 0.42), cabinetMat);
        upperCabinet.position.set(-3.9, 2.05, -5.45);
        room.add(upperCabinet);
        // Full-size fridge with shelves, a hinged interactive door, and loose groceries.
        fridgeGroup = new THREE.Group();
        fridgeGroup.position.set(-5.15, 0, -4.9);
        const fridgeBodyMat = new THREE.MeshStandardMaterial({ color: 0xcbd4dc, metalness: 0.32, roughness: 0.34 });
        const fridgeInsideMat = new THREE.MeshStandardMaterial({ color: 0x87939b, metalness: 0.12, roughness: 0.65 });
        // Hollow insulated cabinet: leave the front completely open so shelves and food are visible.
        const sidePanelGeometry = new THREE.BoxGeometry(0.07, 2.15, 0.78);
        for (const x of [-0.375, 0.375]) {
          const sidePanel = new THREE.Mesh(sidePanelGeometry, fridgeBodyMat);
          sidePanel.position.set(x, 1.075, 0);
          fridgeGroup.add(sidePanel);
        }
        const topPanel = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 0.78), fridgeBodyMat);
        topPanel.position.set(0, 2.11, 0);
        fridgeGroup.add(topPanel);
        const bottomPanel = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 0.78), fridgeBodyMat);
        bottomPanel.position.set(0, 0.035, 0);
        fridgeGroup.add(bottomPanel);
        const innerBack = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.98, 0.045), fridgeInsideMat);
        innerBack.position.set(0, 1.075, -0.365);
        fridgeGroup.add(innerBack);
        for (const y of [0.48, 0.94, 1.40, 1.84]) {
          const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.035, 0.62), new THREE.MeshStandardMaterial({ color: 0xe6edf0, metalness: 0.12, roughness: 0.35 }));
          shelf.position.set(0, y, 0.02);
          fridgeGroup.add(shelf);
        }
        // Door hinge pivots at the left edge; the controller trigger opens/closes it.
        const fridgeDoor = new THREE.Group();
        fridgeDoor.position.set(-0.43, 1.08, 0.43);
        const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.84, 2.12, 0.10), fridgeBodyMat);
        doorPanel.position.set(0.42, 0, -0.035);
        fridgeDoor.add(doorPanel);
        const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.72, 0.07), new THREE.MeshStandardMaterial({ color: 0x687782, metalness: 0.75, roughness: 0.24 }));
        doorHandle.position.set(0.76, 0.02, 0.045);
        fridgeDoor.add(doorHandle);
        fridgeGroup.add(fridgeDoor);
        fridgeGroup.userData.fridgeDoor = fridgeDoor;
        room.add(fridgeGroup);
        // Colorful food containers and produce are separate grabbable objects inside.
        const addGroceries = (kind: string, x: number, y: number, z: number, color: number) => {
          const grocery = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.72 });
          if (kind === "milk") {
            const carton = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.27, 0.14), new THREE.MeshStandardMaterial({ color: 0xf2f4f1, roughness: 0.8 }));
            carton.position.y = 0.135; grocery.add(carton);
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.035, 12), new THREE.MeshStandardMaterial({ color: 0x3b83c7 }));
            cap.position.set(0, 0.29, 0); grocery.add(cap);
            const label = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.008), new THREE.MeshStandardMaterial({ color: 0x5ca7d8 }));
            label.position.set(0, 0.14, 0.075); grocery.add(label);
          } else if (kind === "bottle") {
            const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.24, 16), mat);
            bottle.position.y = 0.12; grocery.add(bottle);
            const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.035, 0.07, 12), mat);
            neck.position.y = 0.275; grocery.add(neck);
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.035, 12), new THREE.MeshStandardMaterial({ color: 0xf2f2ed }));
            cap.position.y = 0.325; grocery.add(cap);
          } else if (kind === "egg") {
            const egg = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 0.9 }));
            egg.scale.set(0.78, 1.18, 0.78); egg.position.y = 0.07; grocery.add(egg);
          } else {
            const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), mat);
            fruit.scale.set(1, 0.88, 1); fruit.position.y = 0.08; grocery.add(fruit);
            if (kind === "apple") {
              const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.035, 6), new THREE.MeshStandardMaterial({ color: 0x65452c }));
              stem.position.y = 0.16; grocery.add(stem);
            }
          }
          grocery.position.set(x, y, z);
          grocery.userData.kind = "grocery-" + kind;
          grocery.userData.velocity = null;
          room.add(grocery);
          props.push(grocery);
        };
        addGroceries("milk", -5.34, 0.48, -4.80, 0xffffff);
        addGroceries("apple", -5.00, 0.48, -4.80, 0xd93636);
        addGroceries("orange", -5.35, 0.98, -4.80, 0xf28c28);
        addGroceries("bottle", -5.00, 0.98, -4.80, 0x65a8d1);
        addGroceries("egg", -5.30, 1.43, -4.80, 0xf4ead5);
        addGroceries("apple", -5.05, 1.43, -4.80, 0x5eaa55);
        addGroceries("bottle", -5.27, 1.84, -4.80, 0x73ad72);
        const rugBedroom = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.025, 2.0), new THREE.MeshStandardMaterial({ color: 0x647d8e, roughness: 1 }));
        rugBedroom.position.set(-3.4, 0.018, 2.4);
        room.add(rugBedroom);
        const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.34, 2.2), frameMat);
        bedFrame.position.set(-3.4, 0.28, 2.4);
        room.add(bedFrame);
        const downstairsMattress = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.24, 2.08), new THREE.MeshStandardMaterial({ color: 0xe7e8e4, roughness: 0.95 }));
        downstairsMattress.position.set(-3.4, 0.55, 2.4);
        room.add(downstairsMattress);
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.42), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }));
        pillow.position.set(-3.4, 0.72, 1.65);
        room.add(pillow);
        const corners = [
          [-6, 0, -6], [6, 0, -6], [-6, 0, 6], [6, 0, 6],
          [-6, 3, -6], [6, 3, -6], [-6, 3, 6], [6, 3, 6]
        ];
        const edgePairs = [[0,1],[0,2],[1,3],[2,3],[4,5],[4,6],[5,7],[6,7],[0,4],[1,5],[2,6],[3,7]];
        edgePairs.forEach(([a,b]) => {
          const geometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(...corners[a] as [number, number, number]),
            new THREE.Vector3(...corners[b] as [number, number, number])
          ]);
          room.add(new THREE.Line(geometry, edgeMat));
        });
        // Orient the room so its front wall faces the player's view.
        const basis = new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), forward.clone().negate());
        room.quaternion.setFromRotationMatrix(basis);
        scene.add(room);

        // Cache broad, thin, upward-facing geometry as solid landing surfaces.
        roomTopSurfaces.length = 0;
        room.updateWorldMatrix(true, true);
        room.traverse((object: any) => {
          if (!object.isMesh || !object.geometry) return;
          const bounds = new THREE.Box3().setFromObject(object);
          if (bounds.isEmpty()) return;
          const size = bounds.getSize(new THREE.Vector3());
          // Exclude walls, legs, trim and small decorative parts.
          if (size.y > 0.20 || size.x < 0.28 || size.z < 0.22) return;
          roomTopSurfaces.push({
            minX: bounds.min.x, maxX: bounds.max.x,
            minZ: bounds.min.z, maxZ: bounds.max.z,
            top: bounds.max.y
          });
        });
      };

      const makeTableAndProps = (floorPoint: any, right: any, forward: any) => {
        const table = new THREE.Group();
        const wood = new THREE.MeshStandardMaterial({ color: 0x9a6035, roughness: 0.82 });
        const darkWood = new THREE.MeshStandardMaterial({ color: 0x654024, roughness: 0.9 });
        const top = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.09, 0.72), wood);
        top.position.y = 0.76;
        table.add(top);
        for (const x of [-0.52, 0.52]) for (const z of [-0.27, 0.27]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.74, 0.075), darkWood);
          leg.position.set(x, 0.37, z);
          table.add(leg);
        }
        table.position.copy(floorPoint).addScaledVector(right, -0.72).addScaledVector(forward, 0.92);
        libraryTableTop = table.position.clone().add(new THREE.Vector3(0, 0.81, 0));
        scene.add(table);

        const createProp = (kind: string, position: any) => {
          const group = new THREE.Group();
          const woodMat = new THREE.MeshStandardMaterial({ color: 0x986039, roughness: 0.58 });
          const rubberMat = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.94 });
          const metalMat = new THREE.MeshStandardMaterial({ color: 0x9ca8b3, metalness: 0.86, roughness: 0.24 });
          const leatherMat = new THREE.MeshStandardMaterial({ color: 0x7d2630, roughness: 0.72 });
          const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.34, 18), kind === "glove" ? rubberMat : woodMat);
          handle.position.y = 0.17;
          group.add(handle);
          if (kind === "bat") {
            const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.032, 0.48, 24), woodMat);
            barrel.position.y = 0.55;
            group.add(barrel);
            const knob = new THREE.Mesh(new THREE.SphereGeometry(0.047, 16, 12), woodMat);
            knob.position.y = 0.015;
            group.add(knob);
            for (let i = 0; i < 3; i++) {
              const tape = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.006, 6, 16), rubberMat);
              tape.rotation.x = Math.PI / 2;
              tape.position.y = 0.08 + i * 0.045;
              group.add(tape);
            }
          } else if (kind === "hammer") {
            const head = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.14, 0.13), metalMat);
            head.position.y = 0.39;
            group.add(head);
            const face = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 0.145), metalMat);
            face.position.set(0.15, 0.39, 0);
            group.add(face);
            const claw = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.025, 8, 16, Math.PI), metalMat);
            claw.position.set(-0.15, 0.39, 0);
            claw.rotation.z = Math.PI / 2;
            group.add(claw);
          } else {
            const glove = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 18), leatherMat);
            glove.scale.set(1, 0.92, 1.08);
            glove.position.y = 0.42;
            group.add(glove);
            const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.073, 0.073, 0.15, 18), rubberMat);
            cuff.position.y = 0.22;
            group.add(cuff);
            const wristBand = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.009, 8, 20), metalMat);
            wristBand.rotation.x = Math.PI / 2;
            wristBand.position.y = 0.28;
            group.add(wristBand);
          }
          group.position.copy(position);
          group.position.y += 0.81;
          group.userData.velocity = null;
          group.userData.kind = kind;
          scene.add(group);
          props.push(group);
        };
        createProp("bat", table.position.clone().add(new THREE.Vector3(-0.38, 0, -0.12)));
        createProp("hammer", table.position.clone().add(new THREE.Vector3(0, 0, -0.12)));
        createProp("glove", table.position.clone().add(new THREE.Vector3(0.38, 0, -0.12)));
      };

      const libraryItems = [
        ["HUMAN", "person"], ["CUBE", "cube"], ["SPHERE", "sphere"], ["BALL", "ball"],
        ["CRATE", "crate"], ["BARREL", "barrel"], ["CONE", "cone"], ["BOTTLE", "bottle"],
        ["CHAIR", "chair"], ["BOOK", "book"], ["ROBOT", "robot"], ["DUCK", "duck"],
        ["TABLE", "small-table"], ["POT", "pot"], ["STAR", "star"], ["CAPSULE", "capsule"]
      ] as const;
      const spawnLibraryItem = (kind: string, position: any) => {
        if (kind === "person") {
          const person = makeStickman();
          initializeDadAI(person);
          person.position.copy(position);
          person.position.y = position.y;
          scene.add(person);
          spawned.push(person);
          setSpawnCount(spawned.length);
          playGameSound("spawn");
          return person;
        }
        const group = new THREE.Group();
        const mats = [
          0x4c9be8, 0xe9a23b, 0x67bd83, 0xb46ad1, 0xe16d7a, 0x8b9ba8
        ];
        const material = new THREE.MeshStandardMaterial({ color: mats[props.length % mats.length], roughness: 0.72, metalness: kind === "robot" ? 0.45 : 0.05 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.9 });
        const add = (geometry: any, mat: any = material, x=0, y=0.35, z=0) => {
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.position.set(x,y,z);
          group.add(mesh);
          return mesh;
        };
        if (kind === "cube" || kind === "crate") {
          add(new THREE.BoxGeometry(0.42,0.42,0.42), material, 0, 0.21);
          if (kind === "crate") {
            for (const y of [0.08,0.34]) add(new THREE.BoxGeometry(0.44,0.035,0.44), dark, 0, y);
            add(new THREE.BoxGeometry(0.035,0.44,0.44), dark);
          }
        } else if (kind === "sphere" || kind === "ball" || kind === "duck") {
          add(new THREE.SphereGeometry(kind === "duck" ? 0.22 : 0.23,24,18), material, 0, 0.23);
          if (kind === "duck") {
            const beak = new THREE.Mesh(new THREE.ConeGeometry(0.07,0.16,12), new THREE.MeshStandardMaterial({color:0xf5a623}));
            beak.rotation.x = Math.PI/2; beak.position.set(0,0.22,0.2); group.add(beak);
            add(new THREE.SphereGeometry(0.025,10,8), dark, -0.08,0.29,0.17);
            add(new THREE.SphereGeometry(0.025,10,8), dark, 0.08,0.29,0.17);
          }
        } else if (kind === "barrel") {
          add(new THREE.CylinderGeometry(0.22,0.22,0.55,20), material,0,0.28);
          for (const y of [0.08,0.48]) {
            const hoop = add(new THREE.TorusGeometry(0.222,0.018,8,24),dark,0,y);
            hoop.rotation.x = Math.PI/2;
          }
        } else if (kind === "cone") add(new THREE.ConeGeometry(0.24,0.55,20), material,0,0.28);
        else if (kind === "bottle") {
          add(new THREE.CylinderGeometry(0.12,0.15,0.38,18), material,0,0.21);
          add(new THREE.CylinderGeometry(0.065,0.09,0.16,16), material,0,0.48);
          add(new THREE.CylinderGeometry(0.055,0.055,0.06,12), dark,0,0.59);
        } else if (kind === "chair") {
          add(new THREE.BoxGeometry(0.48,0.08,0.45),material,0,0.48);
          add(new THREE.BoxGeometry(0.48,0.52,0.08),material,0,0.76,-0.18);
          for (const x of [-0.19,0.19]) for (const z of [-0.16,0.16]) add(new THREE.BoxGeometry(0.055,0.46,0.055),dark,x,0.23,z);
        } else if (kind === "book") {
          add(new THREE.BoxGeometry(0.34,0.07,0.44),material,0,0.08);
          add(new THREE.BoxGeometry(0.035,0.075,0.44),dark,-0.15,0.08);
        } else if (kind === "robot") {
          add(new THREE.BoxGeometry(0.3,0.36,0.2),material,0,0.48);
          add(new THREE.BoxGeometry(0.24,0.22,0.22),dark,0,0.8);
          for (const x of [-0.1,0.1]) add(new THREE.SphereGeometry(0.035,12,10),new THREE.MeshStandardMaterial({color:0x73e5ff,emissive:0x1b8cb0}),x,0.82,0.12);
          for (const x of [-0.22,0.22]) add(new THREE.CylinderGeometry(0.045,0.045,0.32,12),dark,x,0.48);
        } else if (kind === "small-table") {
          add(new THREE.BoxGeometry(0.65,0.08,0.5),material,0,0.48);
          for (const x of [-0.25,0.25]) for (const z of [-0.18,0.18]) add(new THREE.BoxGeometry(0.05,0.48,0.05),dark,x,0.24,z);
        } else if (kind === "pot") {
          add(new THREE.CylinderGeometry(0.18,0.13,0.28,20),material,0,0.14);
          add(new THREE.TorusGeometry(0.18,0.025,8,20),dark,0,0.28);
        } else if (kind === "star") {
          const shape = new THREE.Shape();
          for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2;const r=i%2===0?0.25:0.11;const x=Math.cos(a)*r;const y=Math.sin(a)*r;if(i===0)shape.moveTo(x,y);else shape.lineTo(x,y);}
          shape.closePath();
          const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth:0.08,bevelEnabled:true,bevelSize:0.02,bevelThickness:0.02,bevelSegments:2}),material);
          star.position.set(0,0.2,0); group.add(star);
        } else add(new THREE.CapsuleGeometry(0.16,0.32,6,12),material,0,0.3);
        group.position.copy(position);
        group.position.y = position.y;
        group.userData.velocity = null;
        group.userData.kind = kind;
        scene.add(group);
        props.push(group);
        playGameSound("spawn");
        return group;
      };

      const damageHumanoid = (humanoid: any, point: any, amount: number) => {
        const now = performance.now();
        if (now - (humanoid.userData.lastDamage || 0) < 650) return false;
        humanoid.userData.lastDamage = now;
        humanoid.userData.health = Math.max(0, (humanoid.userData.health ?? 100) - amount);
        const canvas = document.createElement("canvas");
        canvas.width = 256; canvas.height = 128;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.font = "bold 76px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.lineWidth = 12; ctx.strokeStyle = "#241018"; ctx.fillStyle = "#ff405d";
          ctx.strokeText("-" + amount, 128, 64); ctx.fillText("-" + amount, 128, 64);
        }
        const texture = new THREE.CanvasTexture(canvas);
        const popup = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
        popup.position.copy(point).add(new THREE.Vector3(0, 0.18, 0));
        popup.scale.set(0.42, 0.21, 1);
        popup.userData.life = 1.0;
        scene.add(popup); damagePopups.push(popup);
        // A hit sends a small impulse through the articulated skeleton.
        (humanoid.userData.joints || []).forEach((joint: any, index: number) => {
          const physics = joint.userData.jointPhysics;
          if (physics) {
            physics.velocity.x += (Math.random() - 0.5) * 2.2;
            physics.velocity.z += (index % 2 ? 1 : -1) * Math.min(3.2, amount * 0.055);
          }
        });
        if (humanoid.userData.health <= 0) {
          humanoid.userData.knockedOut = true;
          humanoid.userData.velocity = new THREE.Vector3(0, 0.8, 0);
          setStatus("VEIKĖJAS NUKAUTAS!");
        } else {
          setStatus("Žala: -" + amount + " HP · Liko " + humanoid.userData.health + " HP");
        }
        return true;
      };

      const spawnAtCurrentHit = () => {
        const floorMatrix = currentHitMatrix ? currentHitMatrix.clone() : new THREE.Matrix4().makeTranslation(0, 0, -3);
        const person = makeStickman();
        initializeDadAI(person);
        person.position.setFromMatrixPosition(floorMatrix);
        floorY = person.position.y;
        person.quaternion.setFromRotationMatrix(floorMatrix);
        camera.getWorldDirection(cameraForward);
        cameraForward.y = 0;
        if (cameraForward.lengthSq() < 0.001) cameraForward.set(0, 0, -1);
        cameraForward.normalize();
        cameraRight.set(-cameraForward.z, 0, cameraForward.x);
        // Place the character beside the player, not several metres away.
        person.position.addScaledVector(cameraRight, 0.58);
        person.position.addScaledVector(cameraForward, 0.72);
        if (!hasSpawnedRoom) { makeRoom(floorMatrixPosition(floorMatrix), cameraRight, cameraForward); hasSpawnedRoom = true; }
        scene.add(person);
        spawned.push(person);
        if (!hasCreatedPropTable) {
          makeTableAndProps(floorMatrixPosition(floorMatrix), cameraRight, cameraForward);
          hasCreatedPropTable = true;
        }
        setSpawnCount(spawned.length);
        setStatus("Atsirado 4 × 4 m kambario zona. Veikėjai ir stalas kuriami šios zonos viduje.");
      };

      const floorMatrixPosition = (matrix: any) => new THREE.Vector3().setFromMatrixPosition(matrix);

      const paintMesh = (mesh: any, color: string) => {
        if (!paintedMeshes.has(mesh)) {
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m: any) => m.clone()) : mesh.material.clone();
          paintedMeshes.add(mesh);
        }
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((material: any) => {
          if (material.color) material.color.set(color);
          if (material.emissive) {
            material.emissive.set(color);
            material.emissiveIntensity = activeTool === "spray" ? 0.12 : 0.04;
          }
        });
      };

      const impactMarks: any[] = [];
      const damagePopups: any[] = [];
      let impactAudio: AudioContext | null = null;
      const playImpactSound = (strength: number) => {
        try {
          const AudioContextCtor = (window as any).AudioContext || (window as any).webkitAudioContext;
          if (!AudioContextCtor) return;
          const audioContext: AudioContext = impactAudio || new AudioContextCtor();
          impactAudio = audioContext;
          if (audioContext.state === "suspended") void audioContext.resume();
          const now = audioContext.currentTime;
          const oscillator = audioContext.createOscillator();
          const gain = audioContext.createGain();
          const filter = audioContext.createBiquadFilter();
          oscillator.type = "triangle";
          oscillator.frequency.setValueAtTime(115 + Math.min(strength, 5) * 24, now);
          oscillator.frequency.exponentialRampToValueAtTime(48, now + 0.16);
          filter.type = "lowpass";
          filter.frequency.value = 650;
          gain.gain.setValueAtTime(Math.min(0.28, 0.08 + strength * 0.035), now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          oscillator.connect(filter);
          filter.connect(gain);
          gain.connect(audioContext.destination);
          oscillator.start(now);
          oscillator.stop(now + 0.21);
        } catch (error) {
          console.warn("Impact sound unavailable", error);
        }
      };

      const playGameSound = (type: "spawn" | "grab" | "throw" | "select") => {
        try {
          const AudioContextCtor = (window as any).AudioContext || (window as any).webkitAudioContext;
          if (!AudioContextCtor) return;
          const audioContext: AudioContext = impactAudio || new AudioContextCtor();
          impactAudio = audioContext;
          if (audioContext.state === "suspended") void audioContext.resume();
          const now = audioContext.currentTime;
          const oscillator = audioContext.createOscillator();
          const gain = audioContext.createGain();
          const filter = audioContext.createBiquadFilter();
          oscillator.connect(filter);
          filter.connect(gain);
          gain.connect(audioContext.destination);
          if (type === "spawn") {
            oscillator.type = "sine";
            oscillator.frequency.setValueAtTime(420, now);
            oscillator.frequency.exponentialRampToValueAtTime(880, now + 0.13);
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.16, now + 0.025);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
            oscillator.start(now); oscillator.stop(now + 0.21);
          } else if (type === "throw") {
            oscillator.type = "sawtooth";
            oscillator.frequency.setValueAtTime(260, now);
            oscillator.frequency.exponentialRampToValueAtTime(70, now + 0.18);
            filter.type = "lowpass"; filter.frequency.setValueAtTime(900, now);
            gain.gain.setValueAtTime(0.11, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
            oscillator.start(now); oscillator.stop(now + 0.2);
          } else {
            oscillator.type = "square";
            oscillator.frequency.setValueAtTime(type === "grab" ? 190 : 620, now);
            oscillator.frequency.exponentialRampToValueAtTime(type === "grab" ? 130 : 920, now + 0.055);
            gain.gain.setValueAtTime(0.07, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
            oscillator.start(now); oscillator.stop(now + 0.08);
          }
        } catch (error) {
          console.warn("Game sound unavailable", error);
        }
      };

      const makeSplatter = (origin: any) => {
        // Stylized red particle splash (arcade effect, not realistic gore).
        const material = new THREE.MeshBasicMaterial({ color: 0xd7193f });
        for (let i = 0; i < 16; i++) {
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.018 + Math.random() * 0.018, 6, 5), material.clone());
          mesh.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.18, 0.08 + Math.random() * 0.16, (Math.random() - 0.5) * 0.18));
          scene.add(mesh);
          splatterParticles.push({ mesh, velocity: new THREE.Vector3((Math.random() - 0.5) * 1.8, 0.6 + Math.random() * 1.4, (Math.random() - 0.5) * 1.8), life: 0.55 + Math.random() * 0.35 });
        }
      };

      const shatterDrink = (drink: any) => {
        if (!props.includes(drink) || drink.userData.shattered) return;
        drink.userData.shattered = true;
        const origin = drink.getWorldPosition(new THREE.Vector3());
        const glass = new THREE.MeshStandardMaterial({ color: 0x9ed9e8, transparent: true, opacity: 0.78, roughness: 0.12, metalness: 0.08, side: THREE.DoubleSide });
        for (let i = 0; i < 12; i++) {
          const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(0.035 + Math.random() * 0.045, 0), glass.clone());
          shard.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.16, Math.random() * 0.20, (Math.random() - 0.5) * 0.16));
          scene.add(shard);
          splatterParticles.push({ mesh: shard, velocity: new THREE.Vector3((Math.random() - 0.5) * 3.4, 0.7 + Math.random() * 2.4, (Math.random() - 0.5) * 3.4), life: 1.0 + Math.random() * 0.6 });
        }
        if (drink.parent) drink.parent.remove(drink);
        const index = props.indexOf(drink);
        if (index >= 0) props.splice(index, 1);
        playImpactSound(5);
        setStatus("Sudužo! Stiklo šukės išsibarstė.");
      };

      const onResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        if (!renderer.xr.isPresenting) renderer.setSize(window.innerWidth, window.innerHeight);
      };
      window.addEventListener("resize", onResize);

      const spawnButton = document.createElement("button");
      spawnButton.textContent = "＋ SPAWN STICK MAN";
      Object.assign(spawnButton.style, {
        position: "fixed", left: "50%", bottom: "92px", transform: "translateX(-50%)",
        padding: "12px 20px", border: "1px solid #ffffff66", borderRadius: "999px",
        background: "#172033dd", color: "white", font: "700 14px system-ui",
        cursor: "pointer", zIndex: "30", display: "none"
      });
      spawnButton.addEventListener("click", spawnAtCurrentHit);
      const toolPanel = document.createElement("div");
      Object.assign(toolPanel.style, {
        position: "fixed", left: "50%", bottom: "150px", transform: "translateX(-50%)",
        display: "none", gap: "8px", padding: "10px", borderRadius: "18px",
        background: "#101827ee", border: "1px solid #ffffff44", zIndex: "40",
        alignItems: "center", font: "700 12px system-ui", color: "white"
      });
      const toolButtons: HTMLButtonElement[] = [];
      const addTool = (label: string, value: string) => {
        const button = document.createElement("button");
        button.textContent = label;
        Object.assign(button.style, {
          padding: "10px 12px", borderRadius: "12px", border: "1px solid #ffffff55",
          background: value === activeTool ? "#16a34a" : "#263449", color: "white",
          font: "700 12px system-ui", cursor: "pointer"
        });
        button.addEventListener("click", () => {
          activeTool = value;
          toolButtons.forEach((b) => b.style.background = b === button ? "#16a34a" : "#263449");
          setStatus(value === "grab" ? "Rankos režimas: gaiduku paimk ir mesk veikėją." : "Nukreipk pultelį į veikėją ir spausk gaiduką, kad dažytum.");
        });
        toolButtons.push(button);
        toolPanel.appendChild(button);
      };
      addTool("✋ RANKA", "grab");
      addTool("🖌 TEPTUKAS", "brush");
      addTool("💨 PURŠKIKLIS", "spray");
      addTool("🧽 VOLELIS", "roller");
      const colorPicker = document.createElement("input");
      colorPicker.type = "color";
      colorPicker.value = paintColor;
      colorPicker.title = "Dažų spalva";
      Object.assign(colorPicker.style, { width: "34px", height: "34px", border: "0", background: "transparent", cursor: "pointer" });
      colorPicker.addEventListener("input", () => { paintColor = colorPicker.value; });
      toolPanel.appendChild(colorPicker);


      arButton.addEventListener("click", async () => {
        debugLog("01 | Paspaudimas gautas");
        arButton.textContent = "TIKRINAMA VR...";
        const xr = (navigator as any).xr;
        debugLog("02 | navigator.xr: " + (xr ? "YRA" : "NĖRA"));
        if (!xr) {
          setStatus("VR nepalaikomas. Bandyk Meta Quest Browser.");
          debugLog("STOP | Naršyklė neturi WebXR API");
          arButton.textContent = "VR NEPALAIKOMAS";
          return;
        }
        try {
          debugLog("03 | Tikrinamas immersive-vr palaikymas");
          const supported = await xr.isSessionSupported("immersive-vr");
          debugLog("04 | immersive-vr palaikomas: " + supported);
          if (!supported) {
            setStatus("Šis įrenginys nepalaiko WebXR VR režimo.");
            debugLog("STOP | immersive-vr nepalaikomas");
            arButton.textContent = "VR NEPALAIKOMAS";
            return;
          }
          debugLog("05 | Prašoma VR sesijos (requestSession)");
          const session = await xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor", "bounded-floor"] });
          debugLog("06 | VR sesija gauta");
          debugLog("07 | Prijungiama Three.js XR");
          await renderer.xr.setSession(session);
          debugLog("08 | Three.js XR prijungtas");
          debugLog("09 | Prašoma local-floor reference space");
          const refSpace = await session.requestReferenceSpace("local-floor");
          debugLog("10 | local-floor gautas");
          const controllers = [renderer.xr.getController(0), renderer.xr.getController(1)];
          const grips = [renderer.xr.getControllerGrip(0), renderer.xr.getControllerGrip(1)];
          grips.forEach((grip: any, index: number) => {
            playerRig.add(grip);
            grip.userData.handedness = index === 0 ? "left" : "right";
            if (index === 0) {
              const wristMenu = new THREE.Group();
              wristMenu.visible = false;
              wristMenu.userData.libraryMenu = true;
              wristMenu.position.set(0.02, 0.13, -0.08);
              wristMenu.rotation.x = -0.45;
              const panel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.48, 0.024), new THREE.MeshStandardMaterial({color:0x101b2c, roughness:0.6, metalness:0.2}));
              wristMenu.add(panel);
              const buttons: any[] = [];
              libraryItems.forEach(([label, kind], i) => {
                const col = i % 2, row = Math.floor(i / 2);
                const buttonMesh = new THREE.Mesh(new THREE.BoxGeometry(0.145,0.052,0.04), new THREE.MeshStandardMaterial({color:0x287aaf, emissive:0x09243a}));
                buttonMesh.position.set(col===0?-0.082:0.082,0.19-row*0.054,0.028);
                buttonMesh.userData.spawnKind = kind;
                wristMenu.add(buttonMesh);
                buttons.push(buttonMesh);
                const canvas = document.createElement("canvas");
                canvas.width=256; canvas.height=96;
                const ctx=canvas.getContext("2d");
                if(ctx){ctx.fillStyle="#ffffff";ctx.font="bold 44px sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(label,128,48);}
                const texture = new THREE.CanvasTexture(canvas);
                const textMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.132,0.04),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthTest:false}));
                textMesh.position.copy(buttonMesh.position).add(new THREE.Vector3(0,0,0.022));
                wristMenu.add(textMesh);
              });
              grip.add(wristMenu);
              // Either controller can point at the library on the left wrist.
              controllerMenuButtons[0] = buttons;
              controllerMenuButtons[1] = buttons;
              (renderer as any).userData = { ...(renderer as any).userData, libraryMenu: wristMenu };
            }
          });
          // Use the proven hand meshes and Quest grip placement from metymo-zaidimas.
          const leftHandModel = makeSimpleHand(false);
          const rightHandModel = makeSimpleHand(true);
          grips[0].add(leftHandModel);
          grips[1].add(rightHandModel);
          leftHandModel.position.set(0, -0.025, -0.035);
          rightHandModel.position.set(0, -0.025, -0.035);
          (renderer as any).userData = { ...(renderer as any).userData, libraryMiddleFinger: leftHandModel.userData.middleFinger };
          controllers.forEach((controller: any) => {
            // Target-ray controllers share the same locomotion transform as the camera.
            playerRig.add(controller);

            controller.addEventListener("selectstart", () => {
              tempMatrix.identity().extractRotation(controller.matrixWorld);
              raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
              raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
              const meshes: any[] = [];
              spawned.forEach((person) => person.traverse((obj: any) => { if (obj.isMesh) meshes.push(obj); }));
              props.forEach((prop) => prop.traverse((obj: any) => { if (obj.isMesh) meshes.push(obj); }));
              fridgeGroup.traverse((obj: any) => { if (obj.isMesh) meshes.push(obj); });
              const controllerIndex = controllers.indexOf(controller);
              const menuButtons = controllerMenuButtons[controllerIndex] || [];
              const grips = (renderer as any).userData?.grips || [];
              const menuGrip = grips[controllerIndex];
              // Library items are selected with the controller's visible pointer ray.
              const libraryVisible = !!menuGrip?.parent && !!(renderer as any).userData?.libraryMenu?.visible;
              const libraryHits = libraryVisible ? raycaster.intersectObjects(menuButtons, false) : [];
              const intersections = raycaster.intersectObjects(meshes, false);
              if (intersections.length) {
                let hitRoot: any = intersections[0].object;
                while (hitRoot.parent && hitRoot !== fridgeGroup) hitRoot = hitRoot.parent;
                if (hitRoot === fridgeGroup) {
                  const door = fridgeGroup.userData.fridgeDoor;
                  const isOpen = Math.abs(door.rotation.y) > 0.45;
                  door.rotation.y = isOpen ? 0 : -1.65;
                  setStatus(isOpen ? "Šaldytuvas uždarytas." : "Šaldytuvas atidarytas — gali paimti maistą!");
                  playGameSound("select");
                  return;
                }
              }
              if (libraryHits.length) {
                const itemKind = libraryHits[0].object.userData.spawnKind;
                const dropPoint = libraryTableTop ? libraryTableTop.clone() : camera.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -0.5, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())));
                const itemPosition = dropPoint.clone();
                itemPosition.x += ((props.length % 3) - 1) * 0.16;
                itemPosition.z += (Math.floor(props.length / 3) % 3) * 0.14;
                spawnLibraryItem(itemKind, itemPosition);
                playGameSound("select");
                setStatus("Library: " + itemKind.toUpperCase() + " padėtas ant stalo.");
                return;
              }
              if (intersections.length && activeTool !== "grab") {
                const hit = intersections[0];
                if (spawned.some((person) => { let root = hit.object; while(root.parent && root !== person) root = root.parent; return root === person; })) {
                }
                if (activeTool === "brush") {
                  paintMesh(hit.object, paintColor);
                } else {
                  const radius = activeTool === "spray" ? 0.34 : 0.22;
                  meshes.forEach((mesh: any) => {
                    if (mesh.getWorldPosition(new THREE.Vector3()).distanceTo(hit.point) <= radius) paintMesh(mesh, paintColor);
                  });
                }
                setStatus(activeTool === "spray" ? "Purški dažus!" : activeTool === "roller" ? "Dažai voleliu užtepti!" : "Nudažyta teptuku!");
                return;
              }
              if (intersections.length) {
                let target = intersections[0].object;
                while (target.parent && !spawned.includes(target) && !props.includes(target)) target = target.parent;
                if (spawned.includes(target) || props.includes(target)) {
                  grabbed.set(controller, target);
                  playGameSound("grab");
                  controller.attach(target);
                  target.userData.velocity = new THREE.Vector3();
                  setStatus("Paimtas! Pajudink pultelį ir atleisk gaiduką, kad mestum.");
                }
              }
            });
            controller.addEventListener("selectend", () => {
              const person = grabbed.get(controller);
              if (!person) return;
              scene.attach(person);
              const measuredVelocity = controllerVelocities.get(controller) || new THREE.Vector3();
              person.userData.velocity = measuredVelocity.clone().multiplyScalar(1.35);
              if (person.userData.velocity.length() > 12) person.userData.velocity.setLength(12);
              if (person.userData.velocity.length() < 1.0) person.userData.velocity.set(0, 1.8, -2.2).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
              playGameSound("throw");
              grabbed.delete(controller);
              setStatus("Mesk į aptiktą stalą ar kitą paviršių!");
            });
          });
          (renderer as any).userData = { arReferenceSpace: refSpace, controllers, grips, libraryMenu: grips[0]?.children?.find((child: any) => child.userData?.libraryMenu) || null, libraryMiddleFinger: leftHandModel.userData.middleFinger, wasBPressed: false };
          spawnButton.style.display = "block";
          toolPanel.style.display = "flex";
          debugLog("11 | Valdikliai ir rankos paruošti");
          arButton.style.display = "none";
          debugPanel.style.display = "none";
          currentHitMatrix = new THREE.Matrix4().makeTranslation(0, 0, -3);
          if (!hasSpawnedFirst) { spawnAtCurrentHit(); hasSpawnedFirst = true; }
          setStatus("Virtualus kambarys paruoštas. Visi daiktai atsiranda kambario viduje.");
          session.addEventListener("end", () => {
            hitTestSource?.cancel?.();
            hitTestSource = null;
            arButton.style.display = "block";
            spawnButton.style.display = "none";
            toolPanel.style.display = "none";
            setStatus("AR baigtas. Gali paleisti iš naujo.");
          });
        } catch (error) {
          console.error("AR start failed:", error);
          const detail = error instanceof Error ? error.name + ": " + error.message : String(error);
          debugLog("KLAIDA | " + detail);
          arButton.textContent = "KLAIDA – BANDYK DAR KARTĄ";
          arButton.style.display = "block";
          debugPanel.style.display = "block";
          setStatus("VR paleidimo klaida: " + detail);
        }
      });

      // The button was added before Three.js loaded; enable it when the scene is ready.
      arButton.textContent = "START VR";
      arButton.disabled = false;
      arButton.style.opacity = "1";
      debugLog("00 | Scena paruošta. Laukiama START VR paspaudimo");
      host.appendChild(spawnButton);
      host.appendChild(toolPanel);
      setArReady(true);

      const controllerHitSources: any[] = [];
      const controllerMenuButtons: any[][] = [];
      renderer.setAnimationLoop((_: number, frame: any) => {
        const dt = Math.min(physicsClock.getDelta(), 0.04);
        if (frame) {
          const session = renderer.xr.getSession();
          const referenceSpace = (renderer as any).userData?.arReferenceSpace;
          const controllers = (renderer as any).userData?.controllers || [];
          const grips = (renderer as any).userData?.grips || [];
          // Meta Quest B button toggles the wrist library; open/close only on press edge.
          if (session) {
            const rightSource = Array.from(session.inputSources || []).find((source: any) => source.handedness === "right" && source.gamepad) as any;
            const bPressed = !!rightSource?.gamepad?.buttons?.[5]?.pressed;
            const wasBPressed = !!(renderer as any).userData?.wasBPressed;
            if (bPressed && !wasBPressed) {
              const libraryMenu = (renderer as any).userData?.libraryMenu;
              if (libraryMenu) {
                libraryMenu.visible = !libraryMenu.visible;
                const middleFinger = (renderer as any).userData?.libraryMiddleFinger;
                if (middleFinger) middleFinger.scale.y = libraryMenu.visible ? 1.55 : 0.55;
                setStatus(libraryMenu.visible ? "Library atidaryta — nukreipk pointerį į daiktą ir spausk gaiduką." : "Library uždaryta.");
                playGameSound("select");
              }
            }
            (renderer as any).userData.wasBPressed = bPressed;
          }
          // Meta Quest left thumbstick: move relative to the direction the headset faces.
          if (session) {
            const leftSource = Array.from(session.inputSources || []).find((source: any) => source.handedness === "left" && source.gamepad) as any;
            const axes = leftSource?.gamepad?.axes || [];
            const stickX = Math.abs(axes[2] ?? 0) > Math.abs(axes[0] ?? 0) ? (axes[2] ?? 0) : (axes[0] ?? 0);
            const stickY = Math.abs(axes[3] ?? 0) > Math.abs(axes[1] ?? 0) ? (axes[3] ?? 0) : (axes[1] ?? 0);
            const deadzone = 0.16;
            let moveX = Math.abs(stickX) > deadzone ? stickX : 0;
            let moveY = Math.abs(stickY) > deadzone ? stickY : 0;
            const moveLength = Math.hypot(moveX, moveY);
            if (moveLength > 1) { moveX /= moveLength; moveY /= moveLength; }
            if (moveX !== 0 || moveY !== 0) {
              camera.getWorldDirection(cameraForward);
              cameraForward.y = 0;
              cameraForward.normalize();
              cameraRight.set(-cameraForward.z, 0, cameraForward.x);
              const walkSpeed = 2.2;
              playerRig.position.addScaledVector(cameraRight, moveX * walkSpeed * dt);
              playerRig.position.addScaledVector(cameraForward, -moveY * walkSpeed * dt);
            }
          }
          // Follow the staircase elevation so thumbstick movement can climb to the second floor.
          if (collisionRoom) {
            collisionRoom.updateWorldMatrix(true, false);
            const head = camera.getWorldPosition(new THREE.Vector3());
            const localHead = collisionRoom.worldToLocal(head.clone());
            const onStairs = localHead.x > -5.35 && localHead.x < -2.85 && localHead.z <= stairStartZ + 0.12 && localHead.z >= stairStartZ - stairCount * stairRun - 0.18;
            if (onStairs) {
              const stairProgress = THREE.MathUtils.clamp((stairStartZ - localHead.z) / (stairCount * stairRun), 0, 1);
              playerFloorHeight = stairProgress * 3;
            } else {
              const onUpperLanding = localHead.z < -2.0 || localHead.x > -1.9;
              if (localHead.y > 3.0 && onUpperLanding) playerFloorHeight = 3;
              // Keep the last stair height between frames instead of snapping to zero outside the stair strip.
            }
            const targetFloorY = playerFloorHeight;
            const rigLocal = collisionRoom.worldToLocal(playerRig.getWorldPosition(new THREE.Vector3()));
            const desiredRigWorld = collisionRoom.localToWorld(new THREE.Vector3(rigLocal.x, targetFloorY, rigLocal.z));
            const currentRigWorld = playerRig.getWorldPosition(new THREE.Vector3());
            playerRig.position.y += desiredRigWorld.y - currentRigWorld.y;
          }
          // Keep the player's head/camera inside the room, with a small body-radius margin.
          if (collisionRoom) {
            collisionRoom.updateWorldMatrix(true, false);
            const headWorld = camera.getWorldPosition(new THREE.Vector3());
            const headLocal = collisionRoom.worldToLocal(headWorld.clone());
            const clampedX = THREE.MathUtils.clamp(headLocal.x, -roomHalfSize, roomHalfSize);
            // Allow the player through the front entrance (x ~= -4.65, z < -5.65).
            const usingFrontDoor = headLocal.x > -5.55 && headLocal.x < -3.75 && headLocal.z < -5.55;
            const clampedZ = usingFrontDoor ? Math.max(-42, headLocal.z) : THREE.MathUtils.clamp(headLocal.z, -roomHalfSize, roomHalfSize);
            if (clampedX !== headLocal.x || clampedZ !== headLocal.z) {
              headLocal.x = clampedX;
              headLocal.z = clampedZ;
              const allowedWorld = collisionRoom.localToWorld(headLocal);
              playerRig.position.add(allowedWorld.sub(headWorld));
            }
          }
          controllers.forEach((controller: any) => controller.updateWorldMatrix(true, true));
          grips.forEach((grip: any) => grip.updateWorldMatrix(true, true));
          // Held objects are constrained too; controllers cannot drag them through a wall.
          if (collisionRoom) {
            collisionRoom.updateWorldMatrix(true, false);
            grabbed.forEach((held: any) => {
              held.updateWorldMatrix(true, true);
              const local = collisionRoom.worldToLocal(held.position.clone());
              const x = THREE.MathUtils.clamp(local.x, -roomHalfSize + 0.32, roomHalfSize - 0.32);
              const z = THREE.MathUtils.clamp(local.z, -roomHalfSize + 0.32, roomHalfSize - 0.32);
              if (x !== local.x || z !== local.z) {
                local.x = x; local.z = z;
                const allowed = collisionRoom.localToWorld(local);
                held.position.copy(held.parent.worldToLocal(allowed));
              }
            });
          }
          updateAvatarArms(grips);
          controllers.forEach((controller: any) => {
            const position = new THREE.Vector3().setFromMatrixPosition(controller.matrixWorld);
            const previousPosition = previousControllerPositions.get(controller);
            if (previousPosition) controllerVelocities.set(controller, position.clone().sub(previousPosition).divideScalar(Math.max(dt, 0.001)));
            previousControllerPositions.set(controller, position);
            const held = grabbed.get(controller);
            if (held) {
              held.userData.velocity = new THREE.Vector3();
              // Allow melee hits while the object stays attached to the controller.
              // No need to release/throw a bat, hammer, or other held prop.
              held.updateWorldMatrix(true, true);
              const heldCenter = new THREE.Box3().setFromObject(held).getCenter(new THREE.Vector3());
              const previousHeldCenter = held.userData.previousHeldCenter;
              const heldSpeed = previousHeldCenter ? heldCenter.distanceTo(previousHeldCenter) / Math.max(dt, 0.001) : 0;
              held.userData.previousHeldCenter = heldCenter.clone();
              if (props.includes(held) && heldSpeed > 2.25 && performance.now() - (held.userData.lastSwingHit || 0) > 650) {
                for (const humanoid of spawned) {
                  const bodyStart = humanoid.position.clone().add(new THREE.Vector3(0, 0.16, 0));
                  const bodyEnd = humanoid.position.clone().add(new THREE.Vector3(0, 1.34, 0));
                  const bodyAxis = bodyEnd.clone().sub(bodyStart);
                  const along = THREE.MathUtils.clamp(heldCenter.clone().sub(bodyStart).dot(bodyAxis) / bodyAxis.lengthSq(), 0, 1);
                  const contactPoint = bodyStart.clone().addScaledVector(bodyAxis, along);
                  const distance = heldCenter.distanceTo(contactPoint);
                  if (distance < 0.30) {
                    const damage = Math.min(40, Math.max(5, Math.round((heldSpeed - 1.8) * 5)));
                    if (damageHumanoid(humanoid, contactPoint, damage)) {
                      held.userData.lastSwingHit = performance.now();
                      makeSplatter(contactPoint);
                      playImpactSound(heldSpeed);
                    }
                    break;
                  }
                }
              }
            } else {
              // Reset the swing tracker after the object is released.
              // (The next grab starts with a fresh movement sample.)
            }
          });
          reticle.visible = false;
        }
        // Detect real-world planes such as tabletops and walls when WebXR supports it.
        [...spawned, ...props].forEach((person) => {
          if (Array.from(grabbed.values()).includes(person)) return;

          // Autonomous dad routine: wander, sit on the sofa, visit the dining table,
          // and take a rest by the bed. The existing physics still handles gravity,
          // furniture contact, and room-wall collisions.
          if (spawned.includes(person) && person.userData.dadAI && !person.userData.knockedOut && collisionRoom) {
            const ai = person.userData.dadAI;
            const roomPoint = (x: number, z: number) => collisionRoom.localToWorld(new THREE.Vector3(x, 0, z));
            const activities = [
              { name: "sofa", point: [0, 4.92], duration: 10 + Math.random() * 9 },
              { name: "eat", point: [2.35, -1.85], duration: 8 + Math.random() * 6 },
              { name: "sleep", point: [-3.4, 2.4], duration: 13 + Math.random() * 10 },
              { name: "wander", point: [(Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7], duration: 5 + Math.random() * 6 },
            ];
            const playerPosition = camera.getWorldPosition(new THREE.Vector3());
            const toPlayer = playerPosition.clone().sub(person.position);
            toPlayer.y = 0;
            const distanceToPlayer = toPlayer.length();
            ai.timer -= dt;
            // When the player walks away, leave the "notice" idle state and resume a task.
            if (ai.timer <= 0 || (!ai.target && ai.activity !== "notice" && !ai.arrived) || (ai.activity === "notice" && distanceToPlayer >= 2.1)) {
              const next = activities[Math.floor(Math.random() * activities.length)];
              ai.activity = next.name;
              ai.target = roomPoint(next.point[0], next.point[1]);
              ai.timer = next.duration;
              ai.arrived = false;
            }
            // Notice the player: pause the current task and look toward them.
            if (distanceToPlayer < 2.1) {
              if (ai.activity !== "notice") ai.timer = 1.8;
              ai.activity = "notice";
              ai.target = null;
              ai.arrived = false;
              const desiredYaw = Math.atan2(toPlayer.x, toPlayer.z);
              person.rotation.y += THREE.MathUtils.clamp(THREE.MathUtils.euclideanModulo(desiredYaw - person.rotation.y + Math.PI, Math.PI * 2) - Math.PI, -2.4 * dt, 2.4 * dt);
              person.userData.velocity = person.userData.velocity || new THREE.Vector3();
              person.userData.velocity.x *= 0.75;
              person.userData.velocity.z *= 0.75;
            } else if (ai.activity === "sofa" || ai.activity === "eat" || ai.activity === "sleep" || ai.activity === "wander") {
              if (ai.target) {
                ai.gait = (ai.gait || 0) + dt * 7.5;
                const delta = ai.target.clone().sub(person.position);
                delta.y = 0;
                const distance = delta.length();
                if (distance > 0.28) {
                  const direction = delta.normalize();
                  const speed = ai.activity === "wander" ? 0.48 : 0.68;
                  const desiredVelocity = direction.multiplyScalar(Math.min(speed, distance * 1.4));
                  const current = person.userData.velocity || new THREE.Vector3();
                  current.x += (desiredVelocity.x - current.x) * Math.min(1, dt * 2.8);
                  current.z += (desiredVelocity.z - current.z) * Math.min(1, dt * 2.8);
                  person.userData.velocity = current;
                  const desiredYaw = Math.atan2(desiredVelocity.x, desiredVelocity.z);
                  const yawDelta = THREE.MathUtils.euclideanModulo(desiredYaw - person.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
                  person.rotation.y += THREE.MathUtils.clamp(yawDelta, -1.8 * dt, 1.8 * dt);
                } else {
                  ai.arrived = true;
                  const current = person.userData.velocity || new THREE.Vector3();
                  current.x *= 0.65;
                  current.z *= 0.65;
                  person.userData.velocity = current;
                }
              }
            }
          }
          let velocity = person.userData.velocity;
          // Characters always receive gravity, even when standing still; props only simulate after release.
          if (!velocity && spawned.includes(person)) {
            velocity = new THREE.Vector3();
            person.userData.velocity = velocity;
          }
          if (!velocity) return;
          const previousPosition = person.position.clone();
          const previousBounds = new THREE.Box3().setFromObject(person);
          velocity.y -= 9.81 * dt;
          person.position.addScaledVector(velocity, dt);

          // Solid room boundaries: use WORLD coordinates, then convert into the room's local space.
          // The old code treated person.position as world-space, which fails when the room is rotated.
          if (collisionRoom) {
            collisionRoom.updateWorldMatrix(true, false);
            person.updateWorldMatrix(true, false);
            const worldBounds = new THREE.Box3().setFromObject(person);
            const centerWorld = person.getWorldPosition(new THREE.Vector3());
            const centerLocal = collisionRoom.worldToLocal(centerWorld.clone());
            const boundsCorners = [
              [worldBounds.min.x, worldBounds.min.y, worldBounds.min.z],
              [worldBounds.min.x, worldBounds.min.y, worldBounds.max.z],
              [worldBounds.min.x, worldBounds.max.y, worldBounds.min.z],
              [worldBounds.min.x, worldBounds.max.y, worldBounds.max.z],
              [worldBounds.max.x, worldBounds.min.y, worldBounds.min.z],
              [worldBounds.max.x, worldBounds.min.y, worldBounds.max.z],
              [worldBounds.max.x, worldBounds.max.y, worldBounds.min.z],
              [worldBounds.max.x, worldBounds.max.y, worldBounds.max.z],
            ];
            let halfX = 0;
            let halfZ = 0;
            for (const corner of boundsCorners) {
              const localCorner = collisionRoom.worldToLocal(new THREE.Vector3(corner[0], corner[1], corner[2]));
              halfX = Math.max(halfX, Math.abs(localCorner.x - centerLocal.x));
              halfZ = Math.max(halfZ, Math.abs(localCorner.z - centerLocal.z));
            }
            const limitX = Math.max(0, roomHalfSize - halfX - 0.025);
            const limitZ = Math.max(0, roomHalfSize - halfZ - 0.025);
            const oldX = centerLocal.x;
            const oldZ = centerLocal.z;
            const throughFrontDoor = centerLocal.x > -5.55 && centerLocal.x < -3.75 && centerLocal.z < -5.55;
            centerLocal.x = THREE.MathUtils.clamp(centerLocal.x, -limitX, limitX);
            centerLocal.z = throughFrontDoor ? Math.max(-42, centerLocal.z) : THREE.MathUtils.clamp(centerLocal.z, -limitZ, limitZ);
            const hitWall = oldX !== centerLocal.x || (!throughFrontDoor && oldZ !== centerLocal.z);
            if (hitWall) {
              const allowedWorld = collisionRoom.localToWorld(centerLocal.clone());
              person.position.copy(person.parent ? person.parent.worldToLocal(allowedWorld) : allowedWorld);
              const localVelocity = velocity.clone().applyQuaternion(collisionRoom.quaternion.clone().invert());
              if (oldX < -limitX && localVelocity.x < 0) localVelocity.x = 0;
              if (oldX > limitX && localVelocity.x > 0) localVelocity.x = 0;
              if (oldZ < -limitZ && localVelocity.z < 0) localVelocity.z = 0;
              if (oldZ > limitZ && localVelocity.z > 0) localVelocity.z = 0;
              velocity.copy(localVelocity.applyQuaternion(collisionRoom.quaternion));
              if ((person.userData.kind === "grocery-bottle" || person.userData.kind === "grocery-milk") && velocity.length() > 3.0) {
                shatterDrink(person);
                return;
              }
              velocity.multiplyScalar(0.25);
              playImpactSound(velocity.length());
            }
          }

          // Swept capsule collision: test the entire prop path against the humanoid.
          if (props.includes(person)) {
            for (const humanoid of spawned) {
              if (humanoid.userData.knockedOut) continue;
              const oldCenter = previousPosition.clone().add(new THREE.Vector3(0, 0.38, 0));
              const newCenter = person.position.clone().add(new THREE.Vector3(0, 0.38, 0));
              const move = newCenter.clone().sub(oldCenter);
              const bodyA = humanoid.position.clone().add(new THREE.Vector3(0, 0.18, 0));
              const bodyB = humanoid.position.clone().add(new THREE.Vector3(0, 1.34, 0));
              const body = bodyB.clone().sub(bodyA);
              const offset = oldCenter.clone().sub(bodyA);
              const aa = move.dot(move), bb = move.dot(body), cc = body.dot(body);
              const dd = move.dot(offset), ee = body.dot(offset);
              let tMove = aa > 1e-8 ? THREE.MathUtils.clamp((bb * ee - cc * dd) / Math.max(aa * cc - bb * bb, 1e-8), 0, 1) : 0;
              let tBody = THREE.MathUtils.clamp((bb * tMove + ee) / Math.max(cc, 1e-8), 0, 1);
              tMove = aa > 1e-8 ? THREE.MathUtils.clamp((bb * tBody - dd) / aa, 0, 1) : 0;
              tBody = THREE.MathUtils.clamp((bb * tMove + ee) / Math.max(cc, 1e-8), 0, 1);
              const sweptPoint = oldCenter.clone().addScaledVector(move, tMove);
              const closestBody = bodyA.clone().addScaledVector(body, tBody);
              const separation = sweptPoint.clone().sub(closestBody);
              const propRadius = person.userData.kind === "bat" || person.userData.kind === "hammer" ? 0.20 : 0.23;
              const minDistance = propRadius + 0.22;
              if (separation.length() < minDistance) {
                const normal = separation.lengthSq() > 1e-7 ? separation.normalize() : new THREE.Vector3(1, 0, 0);
                person.position.copy(previousPosition).addScaledVector(move, Math.max(0, tMove - 0.035));
                person.position.addScaledVector(normal, minDistance + 0.015);
                const incoming = velocity.dot(normal);
                if (incoming < 0) velocity.addScaledVector(normal, -1.55 * incoming);
                velocity.multiplyScalar(0.38);
                playImpactSound(velocity.length());
                makeSplatter(closestBody.clone());
                const damage = Math.min(40, Math.max(5, Math.round(Math.abs(incoming) * 12)));
                damageHumanoid(humanoid, closestBody.clone(), damage);
                break;
              }
            }
          }
          // Spring-damper joint solver: limbs lag behind body motion, then settle naturally.
          if (spawned.includes(person)) {
            const joints = person.userData.joints || [];
            const knockedOut = !!person.userData.knockedOut;
            joints.forEach((joint: any, index: number) => {
              const state = joint.userData.jointPhysics;
              if (!state) return;
              const side = index % 2 === 0 ? 1 : -1;
              const armOrLeg = index < 9;
              const aiActivity = person.userData.dadAI?.activity;
              let targetX = knockedOut ? side * 0.24 : 0;
              let targetZ = knockedOut ? side * 0.32 : 0;
              const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
              const walking = !knockedOut && horizontalSpeed > 0.12 && (aiActivity === "wander" || aiActivity === "sofa" || aiActivity === "eat" || aiActivity === "sleep");
              const gait = person.userData.dadAI?.gait || 0;
              const stride = walking ? Math.sin(gait) * Math.min(0.34, horizontalSpeed * 0.48) : 0;
              // Alternate hips and knees, with opposite arm swing, like a normal walking gait.
              if (!knockedOut && walking) {
                if (index === 3) targetX = stride;
                if (index === 9) targetX = -stride;
                if (index === 4) targetX = Math.max(0, -stride) * 1.25;
                if (index === 10) targetX = Math.max(0, stride) * 1.25;
                if (index === 0) targetX = -stride * 0.48;
                if (index === 6) targetX = stride * 0.48;
                if (index === 1 || index === 7) targetX = -0.12;
              }
              // Relaxed arm poses while stopped at the sofa, table, or bed.
              if (!knockedOut && !walking && (aiActivity === "sofa" || aiActivity === "eat" || aiActivity === "sleep")) {
                if (index === 3 || index === 9) targetX = aiActivity === "sleep" ? -0.20 : -0.12;
                if (index === 4 || index === 10) targetX = aiActivity === "sleep" ? 0.28 : 0.08;
                if (aiActivity === "eat" && (index === 0 || index === 6)) targetX = -0.42;
                if (aiActivity === "eat" && (index === 1 || index === 7)) targetX = -0.62;
              }
              state.velocity.x += ((targetX - joint.rotation.x) * state.stiffness - state.velocity.x * state.damping) * dt;
              state.velocity.z += ((targetZ - joint.rotation.z) * state.stiffness - state.velocity.z * state.damping) * dt;
              joint.rotation.x += state.velocity.x * dt;
              joint.rotation.z += state.velocity.z * dt;
              joint.rotation.x = THREE.MathUtils.clamp(joint.rotation.x, -0.72, 0.72);
              joint.rotation.z = THREE.MathUtils.clamp(joint.rotation.z, -0.78, 0.78);
            });
          }
          // Keep the torso upright; the previous per-frame rotation accumulation
          // made the character pitch/roll more and more until he appeared to fly.
          const movingLeanX = THREE.MathUtils.clamp(-velocity.z * 0.035, -0.055, 0.055);
          const movingLeanZ = THREE.MathUtils.clamp(velocity.x * 0.035, -0.055, 0.055);
          person.rotation.x += (movingLeanX - person.rotation.x) * Math.min(1, dt * 5);
          person.rotation.z += (movingLeanZ - person.rotation.z) * Math.min(1, dt * 5);
          // Land on the room floor or any horizontal piece of furniture.
          const currentBounds = new THREE.Box3().setFromObject(person);
          const currentSize = currentBounds.getSize(new THREE.Vector3());
          const halfX = Math.max(0.06, currentSize.x * 0.5);
          const halfZ = Math.max(0.06, currentSize.z * 0.5);
          let landed = false;
          if (velocity.y <= 0) {
            for (const surface of roomTopSurfaces) {
              const overlapsX = person.position.x + halfX > surface.minX && person.position.x - halfX < surface.maxX;
              const overlapsZ = person.position.z + halfZ > surface.minZ && person.position.z - halfZ < surface.maxZ;
              const isRoomFloor = surface.top <= floorY + 0.12;
              // Floor recovery also catches a character that was already slightly below the floor.
              const crossedTop = previousBounds.min.y >= surface.top - 0.08 && currentBounds.min.y <= surface.top + 0.015;
              const fellThroughFloor = isRoomFloor && currentBounds.min.y <= surface.top + 0.015;
              if (!overlapsX || !overlapsZ || (!crossedTop && !fellThroughFloor)) continue;
              person.position.y += surface.top - currentBounds.min.y;
              if ((person.userData.kind === "grocery-bottle" || person.userData.kind === "grocery-milk") && Math.abs(velocity.y) > 3.0) {
                shatterDrink(person);
                return;
              }
              if (Math.abs(velocity.y) > 0.75) playImpactSound(Math.abs(velocity.y));
              velocity.y = Math.abs(velocity.y) > 1.1 ? Math.abs(velocity.y) * 0.10 : 0;
              velocity.x *= 0.72;
              velocity.z *= 0.72;
              landed = true;
              break;
            }
          }
          // If no generated room exists yet, retain a simple tracked-floor fallback.
          if (!landed && roomTopSurfaces.length === 0 && currentBounds.min.y < floorY) {
            person.position.y += floorY - currentBounds.min.y;
            velocity.y = Math.abs(velocity.y) > 1.1 ? Math.abs(velocity.y) * 0.10 : 0;
            velocity.x *= 0.72;
            velocity.z *= 0.72;
            landed = true;
          }
          if (landed && velocity.length() < 0.28) person.userData.velocity = null;
        });
        for (let i = damagePopups.length - 1; i >= 0; i--) {
          const popup = damagePopups[i];
          popup.userData.life -= dt;
          popup.position.y += dt * 0.42;
          popup.material.opacity = Math.max(0, popup.userData.life);
          popup.scale.multiplyScalar(1 + dt * 0.22);
          if (popup.userData.life <= 0) {
            scene.remove(popup);
            popup.material.map?.dispose?.();
            popup.material.dispose();
            damagePopups.splice(i, 1);
          }
        }
        for (let i = splatterParticles.length - 1; i >= 0; i--) {
          const p = splatterParticles[i];
          p.life -= dt;
          p.mesh.position.addScaledVector(p.velocity, dt);
          p.velocity.y -= 2.5 * dt;
          p.mesh.scale.multiplyScalar(0.985);
          if (p.life <= 0) {
            scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            splatterParticles.splice(i, 1);
          }
        }
        renderer.render(scene, camera);
      });

      cleanup = () => {
        window.removeEventListener("resize", onResize);
        arButton.removeEventListener("click", () => {});
        spawnButton.removeEventListener("click", spawnAtCurrentHit);
        renderer.setAnimationLoop(null);
        const session = renderer.xr.getSession();
        if (session) void session.end();
        hitTestSource?.cancel?.();
        renderer.dispose();
        renderer.domElement.remove();
        arButton.remove();
        spawnButton.remove();
        toolPanel.remove();
        scene.traverse((object: any) => {
          object.geometry?.dispose?.();
          if (Array.isArray(object.material)) object.material.forEach((m: any) => m.dispose?.());
          else object.material?.dispose?.();
        });
      };
    };

    start().catch((error) => {
      console.error(error);
      arButton.textContent = "KLAIDA – PERKRAUK PUSLAPĮ";
      arButton.disabled = true;
      arButton.style.background = "#b91c1c";
      setStatus("Nepavyko paruošti 3D scenos. Atidaryk konsolę ir patikrink klaidą.");
    });

    return () => {
      active = false;
      cleanup();
    };
  }, []);

  return (
    <main className="fixed inset-0 z-[100] overflow-hidden bg-transparent text-white">
      <div ref={hostRef} className="absolute inset-0" />
      <div className="pointer-events-none absolute left-4 top-4 right-4 flex items-start justify-between gap-3">
        <div className="rounded-2xl border border-white/20 bg-black/55 px-4 py-3 shadow-xl backdrop-blur">
          <div className="text-xs font-bold uppercase tracking-[.2em] text-green-300">VIRTUAL REALITY</div>
          <h1 className="mt-1 text-xl font-black">STICK MAN SANDBOX</h1>
          <p className="mt-1 text-xs text-white/80">Žaisk pilnai virtualiame kambaryje.</p>
        </div>
        <div className="rounded-2xl border border-white/20 bg-black/55 px-4 py-3 text-right backdrop-blur">
          <div className="text-[10px] font-bold uppercase tracking-wider text-green-300">VEIKĖJAI</div>
          <div className="text-3xl font-black tabular-nums">{spawnCount}</div>
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-5 left-1/2 w-[min(92vw,460px)] -translate-x-1/2 rounded-xl border border-white/15 bg-black/60 px-4 py-3 text-center text-sm text-white/90 backdrop-blur">
        {status}
      </div>
      {!arReady && <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-white/70">Ruošiama AR scena…</div>}
    </main>
  );
}
