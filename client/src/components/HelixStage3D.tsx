import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CapturedTrial, VisualState } from '../../../shared/contracts';
import type { VisualThemeMode } from './MotionStage2D';
import { evaluateMotionAtTime, getEffectiveModel, getEqualTimeStrobeDots } from '../data/demoTrials';
import { RECORDED_COACH } from '../copyMode';

interface HelixStage3DProps {
  trial: CapturedTrial;
  visualState: VisualState;
  visualThemeMode: VisualThemeMode;
}

export const HelixStage3D: React.FC<HelixStage3DProps> = ({
  trial,
  visualState,
  visualThemeMode,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ trial, visualState, visualThemeMode });
  stateRef.current = { trial, visualState, visualThemeMode };

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const setPresetView = (view: 'iso' | 'front' | 'side') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (view === 'iso') {
      cam.position.set(5.4, 2.5, 5.2);
      ctrl.target.set(0.15, 0, -2.6);
    } else if (view === 'front') {
      cam.position.set(0, 0.15, 6.2);
      ctrl.target.set(0, 0, -2.6);
    } else {
      cam.position.set(8.2, 0.15, -2.6);
      ctrl.target.set(0, 0, -2.6);
    }
    ctrl.update();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F7F3EA');

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(5.4, 2.5, 5.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0.15, 0, -2.6);
    controls.update();
    controlsRef.current = controls;

    // Warm sunlit architectural lighting
    scene.add(new THREE.AmbientLight(0xfffcf5, 1.35));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
    dirLight.position.set(6, 9, 7);
    scene.add(dirLight);

    // Subtle warm paper floor grid along time axis
    const grid = new THREE.GridHelper(10, 20, 0xcac2b4, 0xe5dfd3);
    grid.position.set(0, -1.65, -3);
    scene.add(grid);

    // Sleek translucent architectural glass projection wall
    const wallX = -2.25;
    const wallGeo = new THREE.PlaneGeometry(6.4, 3.6);
    const wallMat = new THREE.MeshBasicMaterial({
      color: 0xefeae0,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.rotation.y = Math.PI / 2;
    wallMesh.position.set(wallX, 0.05, -3.0);
    scene.add(wallMesh);

    const wallBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(wallGeo),
      new THREE.LineBasicMaterial({ color: 0xb8b0a2 })
    );
    wallBorder.rotation.y = Math.PI / 2;
    wallBorder.position.copy(wallMesh.position);
    scene.add(wallBorder);

    // Dynamic geometry group rebuilt when params change
    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    // Rotating 3D Ferris Wheel assembly at z = 0 (visible in ferris mode!)
    const ferrisWheelGroup = new THREE.Group();
    scene.add(ferrisWheelGroup);

    const ferrisLegGroup = new THREE.Group();
    scene.add(ferrisLegGroup);

    // Upright hero capsule (box-like rounded pill on front wheel) + helix & wall markers
    const heroCapsuleGroup = new THREE.Group();
    const capsuleBody = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.085, 0.09, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0xe63b2e, roughness: 0.35 })
    );
    capsuleBody.rotation.z = Math.PI / 2;
    heroCapsuleGroup.add(capsuleBody);
    scene.add(heroCapsuleGroup);

    const sphereGeo = new THREE.SphereGeometry(0.09, 18, 18);
    const helixBall = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshStandardMaterial({ color: 0xe63b2e, roughness: 0.35 })
    );
    const wallBall = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshStandardMaterial({ color: 0x0d8a65, roughness: 0.35 })
    );
    scene.add(helixBall, wallBall);

    // Horizontal projection laser from helixBall -> wallBall (Riso Vermilion)
    const beamGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const beamLine = new THREE.Line(
      beamGeo,
      new THREE.LineBasicMaterial({ color: 0xe63b2e, transparent: true, opacity: 0.85 })
    );
    scene.add(beamLine);

    // Radius arm on front circle
    const radiusGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const radiusLine = new THREE.Line(
      radiusGeo,
      new THREE.LineBasicMaterial({ color: 0xe63b2e })
    );
    scene.add(radiusLine);

    const zSpan = 6.0;
    const tToZ = (t: number, duration: number) => -(t / Math.max(0.1, duration)) * zSpan;

    const disposeGroup = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const child = grp.children.pop()!;
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else if (mesh.material) {
          mesh.material.dispose();
        }
      }
    };

    let lastSignature = '';

    const rebuildCurves = () => {
      const { trial: tr, visualState: vs, visualThemeMode: mode } = stateRef.current;
      const eff = getEffectiveModel(tr, vs);
      const sig = `${tr.id}|${mode}|${eff.amplitude.toFixed(3)}|${eff.angularSpeed.toFixed(3)}|${eff.verticalShift.toFixed(3)}|${eff.phase.toFixed(3)}|${vs.layers.showBaselineGhostOverlay}|${vs.layers.showStrobeDots}`;
      if (sig === lastSignature) return;
      lastSignature = sig;

      disposeGroup(dynamicGroup);
      disposeGroup(ferrisWheelGroup);
      disposeGroup(ferrisLegGroup);

      const cwSign = -1;
      const worldScale = 1.15 / Math.max(0.5, eff.baseline.amplitude);
      const rScaled = eff.amplitude * worldScale;
      const cyScaled = eff.verticalShift * worldScale;

      // 1. Front circle / Ferris wheel structure at z = 0
      const circlePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        circlePts.push(new THREE.Vector3(rScaled * Math.cos(a), rScaled * Math.sin(a) + cyScaled, 0));
      }
      dynamicGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(circlePts),
          new THREE.LineBasicMaterial({ color: 0x1c4ed8 })
        )
      );

      if (mode === 'ferris') {
        ferrisWheelGroup.position.set(0, cyScaled, 0);

        // Inner structural rim
        const innerPts: THREE.Vector3[] = [];
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          innerPts.push(new THREE.Vector3(rScaled * 0.9 * Math.cos(a), rScaled * 0.9 * Math.sin(a), 0));
        }
        ferrisWheelGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(innerPts),
            new THREE.LineBasicMaterial({ color: 0x1c4ed8, transparent: true, opacity: 0.45 })
          )
        );

        // 12 rotating radial spokes + secondary passenger capsules
        const spokeMat = new THREE.LineBasicMaterial({
          color: 0x1c4ed8,
          transparent: true,
          opacity: 0.35,
        });
        const secCapGeo = new THREE.SphereGeometry(0.055, 10, 10);
        const secCapMat = new THREE.MeshStandardMaterial({ color: 0x6e685f, roughness: 0.5 });

        for (let s = 0; s < 12; s++) {
          const a = (s / 12) * Math.PI * 2;
          const sx = rScaled * Math.cos(a);
          const sy = rScaled * Math.sin(a);
          ferrisWheelGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(0, 0, 0),
                new THREE.Vector3(sx, sy, 0),
              ]),
              spokeMat
            )
          );
          if (s !== 0) {
            const cap = new THREE.Mesh(secCapGeo, secCapMat);
            cap.position.set(sx, sy, 0);
            ferrisWheelGroup.add(cap);
          }
        }

        // Grounded A-frame support legs anchored to floor datum y = -1.65
        const legMat = new THREE.LineBasicMaterial({ color: 0x181613, transparent: true, opacity: 0.45 });
        const footY = -1.65;
        const footSpan = rScaled * 0.65;
        ferrisLegGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(-footSpan, footY, 0.14),
              new THREE.Vector3(0, cyScaled, 0),
              new THREE.Vector3(footSpan, footY, 0.14),
            ]),
            legMat
          ),
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(-footSpan, footY, -0.14),
              new THREE.Vector3(0, cyScaled, 0),
              new THREE.Vector3(footSpan, footY, -0.14),
            ]),
            legMat
          )
        );
      }

      // 2. Main 3D Helix (Riso Cobalt) + Side-Projected Sine Wave (Riso Emerald)
      const helixPts: THREE.Vector3[] = [];
      const wallPts: THREE.Vector3[] = [];
      const steps = 240;
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * tr.durationSec;
        const m = evaluateMotionAtTime(tr, vs, t);
        const z = tToZ(t, tr.durationSec);
        helixPts.push(new THREE.Vector3(cwSign * m.x * worldScale, m.y * worldScale, z));
        wallPts.push(new THREE.Vector3(wallX + 0.02, m.y * worldScale, z));
      }

      dynamicGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(helixPts),
          new THREE.LineBasicMaterial({ color: 0x1c4ed8 })
        ),
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(wallPts),
          new THREE.LineBasicMaterial({ color: 0x0d8a65 })
        )
      );

      // 3. Optional 1× Baseline Ghost Helix & Side Sine Wave (Riso Plum)
      if (vs.layers.showBaselineGhostOverlay) {
        const gHelixPts: THREE.Vector3[] = [];
        const gWallPts: THREE.Vector3[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * tr.durationSec;
          const a = eff.baseline.angularSpeed * t + eff.baseline.phase;
          const gx = cwSign * eff.baseline.amplitude * Math.cos(a) * worldScale;
          const gy = (eff.baseline.amplitude * Math.sin(a) + eff.baseline.verticalShift) * worldScale;
          const z = tToZ(t, tr.durationSec);
          gHelixPts.push(new THREE.Vector3(gx, gy, z));
          gWallPts.push(new THREE.Vector3(wallX + 0.04, gy, z));
        }
        const ghostMat = new THREE.LineBasicMaterial({
          color: 0x7c3aed,
          transparent: true,
          opacity: 0.45,
        });
        dynamicGroup.add(
          new THREE.Line(new THREE.BufferGeometry().setFromPoints(gHelixPts), ghostMat),
          new THREE.Line(new THREE.BufferGeometry().setFromPoints(gWallPts), ghostMat)
        );
      }

      // 4. Equal-time strobe spheres along helix & projected wall (Riso Ochre)
      if (vs.layers.showStrobeDots) {
        const dots = getEqualTimeStrobeDots(tr, vs, 12);
        const dotGeo = new THREE.SphereGeometry(0.05, 10, 10);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0xd98a00 });
        dots.forEach((d) => {
          const z = tToZ(d.t, tr.durationSec);
          const m1 = new THREE.Mesh(dotGeo, dotMat);
          m1.position.set(cwSign * d.x * worldScale, d.y * worldScale, z);
          const m2 = new THREE.Mesh(dotGeo, dotMat);
          m2.position.set(wallX + 0.03, d.y * worldScale, z);
          dynamicGroup.add(m1, m2);
        });
      }
    };

    let rafId = 0;
    const animate = () => {
      rebuildCurves();

      const { trial: tr, visualState: vs, visualThemeMode: mode } = stateRef.current;
      const eff = getEffectiveModel(tr, vs);
      const cwSign = -1;
      const worldScale = 1.15 / Math.max(0.5, eff.baseline.amplitude);
      const m = evaluateMotionAtTime(tr, vs, vs.currentTimeSec);
      const z = tToZ(vs.currentTimeSec, tr.durationSec);

      // Rotate Ferris wheel spokes smoothly clockwise when cwSign === -1
      ferrisWheelGroup.visible = mode === 'ferris';
      ferrisLegGroup.visible = mode === 'ferris';
      ferrisWheelGroup.rotation.z = cwSign * m.angleRad;

      // Hero vermilion capsule stays upright at (cwSign * x(t), y(t), 0)
      heroCapsuleGroup.position.set(cwSign * m.x * worldScale, m.y * worldScale, 0);
      helixBall.position.set(cwSign * m.x * worldScale, m.y * worldScale, z);
      wallBall.position.set(wallX + 0.03, m.y * worldScale, z);

      const bPos = beamLine.geometry.attributes.position as THREE.BufferAttribute;
      bPos.setXYZ(0, cwSign * m.x * worldScale, m.y * worldScale, z);
      bPos.setXYZ(1, wallX + 0.03, m.y * worldScale, z);
      bPos.needsUpdate = true;

      const rPos = radiusLine.geometry.attributes.position as THREE.BufferAttribute;
      rPos.setXYZ(0, 0, eff.verticalShift * worldScale, 0);
      rPos.setXYZ(1, cwSign * m.x * worldScale, m.y * worldScale, 0);
      rPos.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };

    window.addEventListener('resize', handleResize);
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />

      {/* Borderless Editorial 3D Camera Preset Links */}
      <div className="absolute top-4 left-6 flex items-center gap-5 text-[14px]">
        <span className="font-mono text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#4A453E]">
          3D Camera
        </span>
        <button
          onClick={() => setPresetView('iso')}
          className="font-bold text-[#181613] hover:text-[#1C4ED8] border-b-2 border-[#181613] hover:border-[#1C4ED8] pb-0.5 transition cursor-pointer"
        >
          Isometric Helix
        </button>
        <button
          onClick={() => setPresetView('front')}
          className="font-semibold text-[#4A453E] hover:text-[#181613] pb-0.5 transition cursor-pointer"
        >
          Front (Wheel)
        </button>
        <button
          onClick={() => setPresetView('side')}
          className="font-bold text-[#0D8A65] hover:text-[#181613] pb-0.5 transition cursor-pointer"
        >
          Side (Sine Wall)
        </button>
      </div>

      <div className="absolute top-12 left-6 max-w-[440px] pointer-events-none">
        <p className="text-[14.5px] font-bold leading-snug text-[#181613]">
          Try doubling spin speed B, or changing radius A and hub height D — how does each one
          change the wave and period T?
        </p>
        <p className="mt-1 text-[13px] font-bold text-[#E63B2E]">
          {RECORDED_COACH
            ? 'Ask Gemini Coach on the right to hear its recorded answer →'
            : 'Hold [Space] to explain your thinking to Gemini Coach →'}
        </p>
      </div>
    </div>
  );
};
