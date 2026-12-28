"use client";

import { useEffect, useRef, useState } from "react";

export default function VRShooter() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Paspausk „Enter VR“ ir pradėk žaidimą.");
  const [vrReady, setVrReady] = useState(false);
  const [score, setScore] = useState(0);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);

  useEffect(() => {
    let renderer: any;
    let animationStarted = false;
    let cleanup = () => {};

    const start = async () => {
      const THREE = await import("three");
      const host = hostRef.current;
      if (!host) return;

      const scene = new THREE.Scene();
      const skyColor = 0x9bc9e8;
      scene.background = new THREE.Color(skyColor);
      scene.fog = new THREE.Fog(skyColor, 32, 92);

      const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 120);
      camera.position.set(0, 1.65, 5);

      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.xr.enabled = true;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.xr.setReferenceSpaceType("local-floor");
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      host.appendChild(renderer.domElement);

      scene.add(new THREE.HemisphereLight(0xdaf0ff, 0x526b37, 1.8));
      const keyLight = new THREE.DirectionalLight(0xfff1d2, 2.5);
      keyLight.position.set(-18, 28, 12);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -35;
      keyLight.shadow.camera.right = 35;
      keyLight.shadow.camera.top = 35;
      keyLight.shadow.camera.bottom = -35;
      scene.add(keyLight);

      // Soft, uneven meadow ground instead of the old neon shooting-range floor.
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(110, 110, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0x557d38, roughness: 1 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.055;
      ground.receiveShadow = true;
      scene.add(ground);

      // Thousands of lightweight instanced blades make knee-high meadow grass.
      const bladeGeometry = new THREE.BufferGeometry();
      bladeGeometry.setAttribute("position", new THREE.Float32BufferAttribute([
        0, 0, 0,
        0.035, 0.52, 0,
        0.008, 1, 0.035,
        -0.035, 0.52, 0,
      ], 3));
      bladeGeometry.setIndex([0, 1, 2, 0, 2, 3]);
      bladeGeometry.computeVertexNormals();
      const grassMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1,
        side: THREE.DoubleSide,
      });
      const grassCount = 6800;
      const grass = new THREE.InstancedMesh(bladeGeometry, grassMaterial, grassCount);
      const grassDummy = new THREE.Object3D();
      const grassColor = new THREE.Color();
      let grassPlaced = 0;
      for (let i = 0; i < grassCount * 1.5 && grassPlaced < grassCount; i++) {
        const x = (Math.random() - 0.5) * 76;
        const z = (Math.random() - 0.5) * 70 - 2;
        // Keep a clear walking lane and a clean line of sight to the targets.
        if (Math.abs(x) < 3.1 && z > -19 && z < 9) continue;
        if (Math.abs(x) < 6.2 && z > -17 && z < -5) continue;
        const height = 0.34 + Math.random() * 0.23;
        grassDummy.position.set(x, -0.045, z);
        grassDummy.rotation.set(0, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.18);
        grassDummy.scale.set(0.75 + Math.random() * 0.65, height, 0.75 + Math.random() * 0.65);
        grassDummy.updateMatrix();
        grass.setMatrixAt(grassPlaced, grassDummy.matrix);
        const shade = 0.78 + Math.random() * 0.42;
        grassColor.setRGB(0.42 * shade, 0.72 * shade, 0.25 * shade);
        grass.setColorAt(grassPlaced, grassColor);
        grassPlaced++;
      }
      grass.count = grassPlaced;
      grass.instanceMatrix.needsUpdate = true;
      if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
      scene.add(grass);

      // Low rolling hills soften the horizon and make the field feel open.
      const hillGeometry = new THREE.SphereGeometry(1, 16, 12);
      const hillMaterial = new THREE.MeshStandardMaterial({ color: 0x789b55, roughness: 1 });
      [
        [-34, -1.7, -34, 24, 5, 13],
        [32, -1.9, -38, 27, 5.5, 15],
        [-39, -1.8, 8, 20, 4.5, 18],
        [40, -1.8, 12, 22, 4.5, 17],
      ].forEach(([x, y, z, sx, sy, sz]) => {
        const hill = new THREE.Mesh(hillGeometry, hillMaterial);
        hill.position.set(x, y, z);
        hill.scale.set(sx, sy, sz);
        scene.add(hill);
      });

      // A loose ring of trees frames the meadow without blocking the play area.
      const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.25, 2.5, 7);
      const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x705038, roughness: 1 });
      const crownGeometry = new THREE.ConeGeometry(1.65, 3.8, 8);
      const crownMaterial = new THREE.MeshStandardMaterial({ color: 0x376b3b, roughness: 1 });
      const crownMaterial2 = new THREE.MeshStandardMaterial({ color: 0x4c8044, roughness: 1 });
      const treeSpots = [
        [-24, -23], [-16, -29], [-5, -34], [9, -32], [22, -28], [31, -19],
        [-31, -5], [-34, 13], [-23, 25], [-11, 30], [5, 32], [19, 27],
        [31, 18], [35, 2], [25, 8], [-27, 9],
      ];
      treeSpots.forEach(([x, z], index) => {
        const scale = 0.8 + Math.random() * 0.55;
        const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
        trunk.position.set(x, 1.05 * scale, z);
        trunk.scale.setScalar(scale);
        scene.add(trunk);
        const crown = new THREE.Mesh(crownGeometry, index % 2 ? crownMaterial : crownMaterial2);
        crown.position.set(x, 3.1 * scale, z);
        crown.scale.set(scale, scale, scale);
        scene.add(crown);
      });

      // Small wildflowers add natural color without expensive particle effects.
      const flowerGeometry = new THREE.SphereGeometry(0.045, 6, 5);
      const flowerMaterial = new THREE.MeshBasicMaterial({ color: 0xffe6a1 });
      const flowers = new THREE.InstancedMesh(flowerGeometry, flowerMaterial, 150);
      const flowerDummy = new THREE.Object3D();
      let flowerPlaced = 0;
      for (let i = 0; i < 150; i++) {
        const x = (Math.random() - 0.5) * 58;
        const z = (Math.random() - 0.5) * 48 - 3;
        if (Math.abs(x) < 3.5 && z > -18 && z < 8) continue;
        flowerDummy.position.set(x, 0.12 + Math.random() * 0.12, z);
        flowerDummy.scale.setScalar(0.65 + Math.random() * 0.8);
        flowerDummy.updateMatrix();
        flowers.setMatrixAt(flowerPlaced++, flowerDummy.matrix);
      }
      flowers.count = flowerPlaced;
      flowers.instanceMatrix.needsUpdate = true;
      scene.add(flowers);

      const onResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      };
      window.addEventListener("resize", onResize);

      // Use the browser's WebXR API directly instead of importing Three.js's VRButton addon.
      const vrButton = document.createElement("button");
      vrButton.type = "button";
      vrButton.textContent = "ENTER VR";
      Object.assign(vrButton.style, {
        position: "fixed",
        left: "50%",
        bottom: "26px",
        transform: "translateX(-50%)",
        padding: "14px 24px",
        border: "1px solid rgba(103,232,249,.7)",
        borderRadius: "999px",
        background: "#0891b2",
        color: "white",
        font: "600 15px system-ui",
        letterSpacing: ".02em",
        cursor: "pointer",
        zIndex: "20",
      });
      const enterVR = async () => {
        const xr = (navigator as any).xr;
        if (!xr) {
          setStatus("Ši naršyklė nepalaiko WebXR. Atidaryk žaidimą Meta Quest Browser.");
          return;
        }
        try {
          const supported = await xr.isSessionSupported("immersive-vr");
          if (!supported) {
            setStatus("VR režimas šiame įrenginyje nepasiekiamas.");
            return;
          }
          const session = await xr.requestSession("immersive-vr", {
            optionalFeatures: ["local-floor", "bounded-floor"],
          });
          await renderer.xr.setSession(session);
        } catch (error) {
          console.error("WebXR session error:", error);
          setStatus("Nepavyko įjungti VR. Patikrink naršyklės VR leidimus.");
        }
      };
      vrButton.addEventListener("click", enterVR);
      host.appendChild(vrButton);
      setVrReady(true);

      renderer.xr.addEventListener("sessionstart", () => setStatus("VR režimas įjungtas. Paimk lazdeles ir grok būgnais!"));
      renderer.xr.addEventListener("sessionend", () => setStatus("VR režimas išjungtas. Gali vėl paspausti „Enter VR“."));

      // A small classic drum kit stands in front of the player.
      // Each drum has a wooden shell, metal rims and a taut playing head.
      const drumParts: any[] = [];
      // The kit is parented to a yaw-only rig that follows the player's headset.
      // This keeps every drum close and directly in front, even while turning.
      const drumRig = new THREE.Group();
      scene.add(drumRig);
      const drumSpecs = [
        { name: "BASS", x: 0, y: 0.46, z: -0.88, radius: 0.58, depth: 0.48, color: 0x6b3924, head: 0xf0e8d8, pitch: 82 },
        { name: "SNARE", x: -0.78, y: 0.63, z: -0.62, radius: 0.38, depth: 0.24, color: 0x9b9b9b, head: 0xf5f0e5, pitch: 185 },
        { name: "TOM", x: 0, y: 0.68, z: -0.48, radius: 0.42, depth: 0.34, color: 0x7b4329, head: 0xf3eadb, pitch: 125 },
        { name: "FLOOR TOM", x: 0.78, y: 0.48, z: -0.66, radius: 0.48, depth: 0.48, color: 0x7b4329, head: 0xf3eadb, pitch: 105 },
      ];
      const chrome = new THREE.MeshStandardMaterial({ color: 0xb9c2c9, metalness: 0.82, roughness: 0.25 });
      drumSpecs.forEach((spec) => {
        const group = new THREE.Group();
        const shell = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.radius, spec.radius, spec.depth, 32, 1, true),
          new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.42, metalness: 0.18 })
        );
        // Cylinder axis stays vertical: the drum lies flat on the ground.
        group.add(shell);
        const head = new THREE.Mesh(
          new THREE.CircleGeometry(spec.radius * 0.94, 32),
          new THREE.MeshStandardMaterial({ color: spec.head, roughness: 0.88, side: THREE.DoubleSide })
        );
        head.rotation.x = -Math.PI / 2;
        head.position.y = spec.depth / 2 + 0.008;
        group.add(head);
        for (const zSide of [-spec.depth / 2, spec.depth / 2]) {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(spec.radius * 0.98, 0.025, 8, 32), chrome);
          rim.rotation.x = -Math.PI / 2;
          rim.position.y = zSide;
          group.add(rim);
        }
        // Short chrome legs keep the floor tom and bass drum standing naturally.
        if (spec.name === "FLOOR TOM" || spec.name === "BASS") {
          for (let leg = 0; leg < 3; leg++) {
            const a = leg * Math.PI * 2 / 3;
            const support = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.55, 8), chrome);
            support.position.set(Math.cos(a) * spec.radius * 0.78, -0.22, Math.sin(a) * spec.radius * 0.78);
            support.rotation.z = Math.cos(a) * 0.18;
            support.rotation.x = Math.sin(a) * 0.18;
            group.add(support);
          }
        }
        group.position.set(spec.x, spec.y, spec.z);
        drumRig.add(group);
        drumParts.push({ group, head, spec, lastHit: 0 });
      });

      // Quest controller grips carry the visible hands, sticks and score display.
      const leftController = renderer.xr.getControllerGrip(0);
      const rightController = renderer.xr.getControllerGrip(1);
      const leftRay = renderer.xr.getController(0);
      const rightRay = renderer.xr.getController(1);
      scene.add(leftController, rightController, leftRay, rightRay);
      const handMaterial = new THREE.MeshStandardMaterial({ color: 0xd9a078, roughness: 0.85 });
      const makeSimpleHand = (isLeft: boolean) => {
        const hand = new THREE.Group();
        // Compact palm and curled fingers wrap around the controller instead of
        // looking like a flat upright cartoon hand.
        const palm = new THREE.Mesh(new THREE.SphereGeometry(0.066, 14, 12), handMaterial);
        palm.scale.set(0.82, 1.05, 0.72);
        palm.position.set(0, -0.015, 0.015);
        hand.add(palm);
        for (let finger = 0; finger < 4; finger++) {
          const x = (finger - 1.5) * 0.026;
          const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.052, 3, 6), handMaterial);
          upper.rotation.x = Math.PI / 2;
          upper.position.set(x, -0.045, -0.055);
          hand.add(upper);
          const curled = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.038, 3, 6), handMaterial);
          curled.rotation.x = Math.PI / 2 - 0.45;
          curled.position.set(x, -0.065, -0.092);
          hand.add(curled);
        }
        const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.062, 3, 6), handMaterial);
        thumb.position.set(isLeft ? -0.067 : 0.067, -0.018, -0.035);
        thumb.rotation.set(0.7, 0, isLeft ? -0.85 : 0.85);
        hand.add(thumb);
        return hand;
      };
      const leftHandModel = makeSimpleHand(true);
      const rightHandModel = makeSimpleHand(false);
      leftController.add(leftHandModel);
      rightController.add(rightHandModel);
      leftHandModel.position.set(0, -0.015, 0.025);
      rightHandModel.position.set(0, -0.015, 0.025);

      // Two light wooden drumsticks are attached to the controller grips.
      const stickMaterial = new THREE.MeshStandardMaterial({ color: 0xc99552, roughness: 0.58 });
      const makeDrumstick = () => {
        const stick = new THREE.Group();
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.48, 10), stickMaterial);
        shaft.rotation.x = Math.PI / 2;
        shaft.position.z = -0.22;
        stick.add(shaft);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.027, 10, 8), new THREE.MeshStandardMaterial({ color: 0xe7c58c, roughness: 0.5 }));
        tip.position.z = -0.465;
        stick.add(tip);
        return stick;
      };
      const leftStick = makeDrumstick();
      const rightStick = makeDrumstick();
      leftController.add(leftStick);
      rightController.add(rightStick);
      leftStick.position.set(0, -0.015, -0.075);
      rightStick.position.set(0, -0.015, -0.075);
      // WebAudio synthesizes punchy acoustic-style kick, snare and tom hits locally.
      let audioContext: AudioContext | null = null;
      const playDrumSound = (pitch: number, kind: string) => {
        try {
          const AudioCtor = window.AudioContext || (window as any).webkitAudioContext;
          if (!AudioCtor) return;
          if (!audioContext) audioContext = new AudioCtor();
          if (audioContext.state === "suspended") void audioContext.resume();
          const ctx = audioContext;
          const now = ctx.currentTime;
          const gain = ctx.createGain();
          gain.connect(ctx.destination);
          gain.gain.setValueAtTime(kind === "SNARE" ? 0.32 : 0.42, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === "SNARE" ? 0.19 : 0.32));
          const osc = ctx.createOscillator();
          osc.type = kind === "SNARE" ? "triangle" : "sine";
          osc.frequency.setValueAtTime(pitch * (kind === "BASS" ? 1.8 : 1.35), now);
          osc.frequency.exponentialRampToValueAtTime(pitch, now + 0.045);
          osc.frequency.exponentialRampToValueAtTime(Math.max(38, pitch * 0.72), now + 0.28);
          osc.connect(gain);
          osc.start(now);
          osc.stop(now + 0.34);
          if (kind === "SNARE") {
            const length = Math.floor(ctx.sampleRate * 0.16);
            const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
            const noise = ctx.createBufferSource();
            noise.buffer = buffer;
            const filter = ctx.createBiquadFilter();
            filter.type = "highpass";
            filter.frequency.value = 1400;
            const snap = ctx.createGain();
            snap.gain.setValueAtTime(0.22, now);
            snap.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
            noise.connect(filter);
            filter.connect(snap);
            snap.connect(ctx.destination);
            noise.start(now);
          }
        } catch (error) {
          console.warn("Drum audio unavailable:", error);
        }
      };
      const stickTips = [new THREE.Vector3(), new THREE.Vector3()];
      const stickPrevious = [new THREE.Vector3(), new THREE.Vector3()];
      const stickSpeed = [0, 0];
      let scoreValue = 0;
      let hitValue = 0;
      let missValue = 0;
      const scoreCanvas = document.createElement("canvas");
      scoreCanvas.width = 768;
      scoreCanvas.height = 384;
      const scoreContext = scoreCanvas.getContext("2d")!;
      const scoreTexture = new THREE.CanvasTexture(scoreCanvas);
      scoreTexture.colorSpace = THREE.SRGBColorSpace;
      const scoreBoard = new THREE.Group();
      const scorePanel = new THREE.Mesh(
        new THREE.PlaneGeometry(0.22, 0.12),
        new THREE.MeshBasicMaterial({ map: scoreTexture, transparent: true, depthTest: false, side: THREE.DoubleSide })
      );
      scoreBoard.add(scorePanel);
      scoreBoard.renderOrder = 20;
      rightController.add(scoreBoard);
      scoreBoard.position.set(0, 0.055, -0.035);
      scoreBoard.rotation.x = -Math.PI / 2;
      const drawScoreBoard = () => {
        scoreContext.clearRect(0, 0, scoreCanvas.width, scoreCanvas.height);
        scoreContext.fillStyle = "rgba(7, 18, 30, 0.88)";
        scoreContext.beginPath();
        scoreContext.roundRect(8, 8, 752, 368, 34);
        scoreContext.fill();
        scoreContext.strokeStyle = "#67e8f9";
        scoreContext.lineWidth = 5;
        scoreContext.stroke();
        scoreContext.textAlign = "center";
        scoreContext.fillStyle = "#67e8f9";
        scoreContext.font = "bold 42px Arial";
        scoreContext.fillText("BUGNAI · SMŪGIAI", 384, 65);
        scoreContext.fillStyle = "#ffffff";
        scoreContext.font = "bold 118px Arial";
        scoreContext.fillText(String(scoreValue), 384, 190);
        scoreContext.font = "bold 29px Arial";
        scoreContext.fillStyle = "#4ade80";
        scoreContext.fillText("SMŪGIAI: " + hitValue, 384, 290);
        scoreTexture.needsUpdate = true;
      };
      const registerDrumHit = (drum: any) => {
        scoreValue += 10;
        hitValue++;
        setScore(scoreValue);
        setHits(hitValue);
        drawScoreBoard();
        playDrumSound(drum.spec.pitch, drum.spec.name);
        setStatus("BUM! " + drum.spec.name + " · +10 taškų");
        drum.head.material.color.setHex(0xffd98a);
        window.setTimeout(() => drum.head.material.color.setHex(0xf3eadb), 90);
      };
      drawScoreBoard();
      const clock = new THREE.Clock();
      const headsetForward = new THREE.Vector3();
      const headsetPosition = new THREE.Vector3();
      renderer.setAnimationLoop(() => {
        const delta = Math.min(clock.getDelta(), 0.05);
        camera.getWorldPosition(headsetPosition);
        camera.getWorldDirection(headsetForward);
        headsetForward.y = 0;
        if (headsetForward.lengthSq() > 0.0001) {
          headsetForward.normalize();
          drumRig.position.set(headsetPosition.x, headsetPosition.y - 1.08, headsetPosition.z);
          drumRig.rotation.y = Math.atan2(-headsetForward.x, -headsetForward.z);
        }
        drumRig.updateMatrixWorld(true);
        leftController.updateMatrixWorld(true);
        rightController.updateMatrixWorld(true);
        const sticks = [leftStick, rightStick];
        sticks.forEach((stick, index) => {
          stickTips[index].copy(stick.localToWorld(new THREE.Vector3(0, 0, -0.465)));
          if (stickPrevious[index].lengthSq() === 0) {
            stickPrevious[index].copy(stickTips[index]);
            return;
          }
          const speed = stickTips[index].distanceTo(stickPrevious[index]) / Math.max(delta, 0.001);
          stickSpeed[index] = speed;
          stickPrevious[index].copy(stickTips[index]);
          if (speed < 1.15) return;
          for (const drum of drumParts) {
            const headWorld = new THREE.Vector3();
            drum.head.getWorldPosition(headWorld);
            const localTip = drum.group.worldToLocal(stickTips[index].clone());
            const withinHead = Math.hypot(localTip.x, localTip.y) < drum.spec.radius * 0.9;
            if (withinHead && Math.abs(localTip.z - drum.spec.depth / 2) < 0.22 && performance.now() - drum.lastHit > 130) {
              drum.lastHit = performance.now();
              registerDrumHit(drum);
              break;
            }
          }
        });
        drumParts.forEach((drum) => {
          const pulse = 1 + Math.sin(clock.elapsedTime * 1.8 + drum.spec.x) * 0.003;
          drum.group.scale.set(pulse, pulse, pulse);
        });
        renderer.render(scene, camera);
      });
      animationStarted = true;

      cleanup = () => {
        window.removeEventListener("resize", onResize);
          vrButton.removeEventListener("click", enterVR);
        renderer.setAnimationLoop(null);
        if (renderer.xr.isPresenting) renderer.xr.getSession()?.end();
        renderer.dispose();
        scoreTexture.dispose();
        renderer.domElement.remove();
        vrButton.remove();
        scene.traverse((object: any) => {
          object.geometry?.dispose?.();
          if (Array.isArray(object.material)) object.material.forEach((m: any) => m.dispose?.());
          else object.material?.dispose?.();
        });
      };
    };

    start().catch((error) => {
      console.error(error);
      setStatus("Nepavyko paleisti 3D scenos. Atidaryk svetainę naujausioje Meta Quest Browser versijoje.");
    });

    return () => {
      if (animationStarted) cleanup();
    };
  }, []);

  return (
    <main className="fixed inset-0 z-[100] overflow-hidden bg-slate-950 text-white">
      <div ref={hostRef} className="absolute inset-0" />
      <div className="pointer-events-none absolute left-4 top-4 right-4 flex items-start justify-between gap-3">
        <div className="rounded-2xl border border-cyan-300/20 bg-slate-950/75 px-4 py-3 shadow-xl backdrop-blur">
          <div className="text-xs font-semibold uppercase tracking-[.22em] text-emerald-300">QUEST 3 · NATURE</div>
          <h1 className="mt-1 text-xl font-black sm:text-2xl">ŽALIA PIEVA</h1>
          <p className="mt-1 max-w-xs text-xs text-slate-300">Rami natūrali aplinka su aukšta žole, medžiais ir kalvomis.</p>
        </div>
        <div className="rounded-2xl border border-white/15 bg-slate-950/80 px-4 py-3 text-right shadow-xl backdrop-blur min-w-[132px]">
          <div className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">REZULTATAS</div>
          <div className="text-3xl font-black tabular-nums">{score}</div>
          <div className="mt-1 text-xs text-emerald-300">Pataikymai: {hits}</div>
          <div className="text-xs text-rose-300">Nepataikymai: {misses}</div>
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-24 left-1/2 w-[min(92vw,480px)] -translate-x-1/2 rounded-xl border border-white/10 bg-slate-950/75 px-4 py-3 text-center text-sm text-slate-200 backdrop-blur">
        {status}
        <div className="mt-1 text-xs text-slate-400">Priešais stovi būgnų komplektas. Mušk būgnus medinėmis lazdelėmis, laikydamas VR pultelius.</div>
      </div>
      {!vrReady && <div className="pointer-events-none absolute bottom-5 left-0 right-0 text-center text-xs text-slate-400">Kraunama VR scena…</div>}
    </main>
  );
}
