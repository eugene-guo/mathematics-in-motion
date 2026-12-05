import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CapturedTrial, VisualState } from '../../../shared/contracts';
import { evaluateMotionAtTime, getEffectiveModel, getEqualTimeStrobeDots } from '../data/demoTrials';

interface HelixStage3DProps {
  trial: CapturedTrial;
  visualState: VisualState;
}

export const HelixStage3D: React.FC<HelixStage3DProps> = ({ trial, visualState }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ trial, visualState });
  stateRef.current = { trial, visualState };

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const setPresetView = (view: 'iso' | 'front' | 'side') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (view === 'iso') {
      cam.position.set(5.4, 2.7, 5.2);
      ctrl.target.set(0.3, 0, -2.5);
    } else if (view === 'front') {
      cam.position.set(0, 0.2, 6.2);
      ctrl.target.set(0, 0, -2.5);
    } else {
      cam.position.set(8.2, 0.2, -2.5);
      ctrl.target.set(0, 0, -2.5);
    }
    ctrl.update();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b14');

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(5.4, 2.7, 5.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0.3, 0, -2.5);
    controls.update();
    controlsRef.current = controls;

    // Subtle studio lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.9));
    const dirLight = new THREE.DirectionalLight(0x38bdf8, 1.2);
    dirLight.position.set(5, 8, 6);
    scene.add(dirLight);

    // Subtle floor grid along time axis (Z from 0 to -6)
    const grid = new THREE.GridHelper(10, 20, 0x1e293b, 0x0f172a);
    grid.position.set(0, -2.1, -3);
    scene.add(grid);

    // Translucent side projection wall (where the emerald sine wave is projected!)
    const wallX = -2.25;
    const wallGeo = new THREE.PlaneGeometry(6.4, 4.2);
    const wallMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.rotation.y = Math.PI / 2;
    wallMesh.position.set(wallX, 0, -3.0);
    scene.add(wallMesh);

    const wallBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(wallGeo),
      new THREE.LineBasicMaterial({ color: 0x334155 })
    );
    wallBorder.rotation.y = Math.PI / 2;
    wallBorder.position.copy(wallMesh.position);
    scene.add(wallBorder);

    // Dynamic geometry group rebuilt when trial/params change
    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    // Live animated actors
    const sphereGeo = new THREE.SphereGeometry(0.11, 20, 20);
    const frontBall = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0891b2, emissiveIntensity: 0.9 })
    );
    const helixBall = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.95 })
    );
    const wallBall = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.95 })
    );
    scene.add(frontBall, helixBall, wallBall);

    // Projection beam line from helixBall -> wallBall
    const beamGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const beamLine = new THREE.Line(
      beamGeo,
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85 })
    );
    scene.add(beamLine);

    // Radius arm on front circle
    const radiusGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const radiusLine = new THREE.Line(
      radiusGeo,
      new THREE.LineBasicMaterial({ color: 0x22d3ee })
    );
    scene.add(radiusLine);

    const zSpan = 6.0;
    const tToZ = (t: number, duration: number) => -(t / duration) * zSpan;

    let lastSignature = '';

    const rebuildCurves = () => {
      const { trial: tr, visualState: vs } = stateRef.current;
      const eff = getEffectiveModel(tr, vs);
      const sig = `${tr.id}|${eff.amplitude.toFixed(3)}|${eff.angularSpeed.toFixed(3)}|${eff.verticalShift.toFixed(3)}|${eff.phase.toFixed(3)}|${vs.layers.showBaselineGhostOverlay}|${vs.layers.showStrobeDots}`;
      if (sig === lastSignature) return;
      lastSignature = sig;

      // Clear previous dynamic children (disposing both geometry AND material to prevent GPU leaks)
      while (dynamicGroup.children.length > 0) {
        const child = dynamicGroup.children.pop()!;
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else if (mesh.material) {
          mesh.material.dispose();
        }
      }

      // Normalize physical units (e.g., 10-16 cm) into crisp 3D studio coordinates (~1.15 radius)
      const worldScale = 1.15 / Math.max(0.5, eff.baseline.amplitude);

      // 1. Front circle at z = 0
      const circlePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        circlePts.push(
          new THREE.Vector3(
            eff.amplitude * Math.cos(a) * worldScale,
            (eff.amplitude * Math.sin(a) + eff.verticalShift) * worldScale,
            0
          )
        );
      }
      const circleLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(circlePts),
        new THREE.LineBasicMaterial({ color: 0x22d3ee })
      );
      dynamicGroup.add(circleLine);

      // 2. Main 3D Helix + Side-Projected Emerald Sine Wave
      const helixPts: THREE.Vector3[] = [];
      const wallPts: THREE.Vector3[] = [];
      const steps = 240;
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * tr.durationSec;
        const m = evaluateMotionAtTime(tr, vs, t);
        const z = tToZ(t, tr.durationSec);
        helixPts.push(new THREE.Vector3(m.x * worldScale, m.y * worldScale, z));
        wallPts.push(new THREE.Vector3(wallX + 0.02, m.y * worldScale, z));
      }

      const helixLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(helixPts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8 })
      );
      const wallSineLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(wallPts),
        new THREE.LineBasicMaterial({ color: 0x34d399 })
      );
      dynamicGroup.add(helixLine, wallSineLine);

      // 3. Optional 1× Baseline Ghost Helix & Ghost Side Sine Wave (soft violet)
      if (vs.layers.showBaselineGhostOverlay) {
        const gHelixPts: THREE.Vector3[] = [];
        const gWallPts: THREE.Vector3[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * tr.durationSec;
          const a = eff.baseline.angularSpeed * t + eff.baseline.phase;
          const gx = eff.baseline.amplitude * Math.cos(a) * worldScale;
          const gy = (eff.baseline.amplitude * Math.sin(a) + eff.baseline.verticalShift) * worldScale;
          const z = tToZ(t, tr.durationSec);
          gHelixPts.push(new THREE.Vector3(gx, gy, z));
          gWallPts.push(new THREE.Vector3(wallX + 0.04, gy, z));
        }
        const ghostMat = new THREE.LineBasicMaterial({
          color: 0xa78bfa,
          transparent: true,
          opacity: 0.42,
        });
        dynamicGroup.add(
          new THREE.Line(new THREE.BufferGeometry().setFromPoints(gHelixPts), ghostMat),
          new THREE.Line(new THREE.BufferGeometry().setFromPoints(gWallPts), ghostMat)
        );
      }

      // 4. Equal-time strobe dots along helix & projected wall
      if (vs.layers.showStrobeDots) {
        const dots = getEqualTimeStrobeDots(tr, vs, 12);
        const dotGeo = new THREE.SphereGeometry(0.055, 10, 10);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
        dots.forEach((d) => {
          const z = tToZ(d.t, tr.durationSec);
          const m1 = new THREE.Mesh(dotGeo, dotMat);
          m1.position.set(d.x * worldScale, d.y * worldScale, z);
          const m2 = new THREE.Mesh(dotGeo, dotMat);
          m2.position.set(wallX + 0.03, d.y * worldScale, z);
          dynamicGroup.add(m1, m2);
        });
      }
    };

    let rafId = 0;
    const animate = () => {
      rebuildCurves();

      const { trial: tr, visualState: vs } = stateRef.current;
      const eff = getEffectiveModel(tr, vs);
      const worldScale = 1.15 / Math.max(0.5, eff.baseline.amplitude);
      const m = evaluateMotionAtTime(tr, vs, vs.currentTimeSec);
      const z = tToZ(vs.currentTimeSec, tr.durationSec);

      frontBall.position.set(m.x * worldScale, m.y * worldScale, 0);
      helixBall.position.set(m.x * worldScale, m.y * worldScale, z);
      wallBall.position.set(wallX + 0.03, m.y * worldScale, z);

      // Update projection beam
      const bPos = beamLine.geometry.attributes.position as THREE.BufferAttribute;
      bPos.setXYZ(0, m.x * worldScale, m.y * worldScale, z);
      bPos.setXYZ(1, wallX + 0.03, m.y * worldScale, z);
      bPos.needsUpdate = true;

      // Update radius arm
      const rPos = radiusLine.geometry.attributes.position as THREE.BufferAttribute;
      rPos.setXYZ(0, 0, eff.verticalShift * worldScale, 0);
      rPos.setXYZ(1, m.x * worldScale, m.y * worldScale, 0);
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

      {/* Camera preset pills */}
      <div className="absolute top-4 left-4 flex items-center gap-1.5 studio-glass rounded-xl p-1.5">
        <span className="px-2 text-[11px] font-medium text-slate-400">3D View:</span>
        <button
          onClick={() => setPresetView('iso')}
          className="px-2.5 py-1 rounded-lg text-xs font-medium bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 transition"
        >
          Isometric Helix
        </button>
        <button
          onClick={() => setPresetView('front')}
          className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 transition"
        >
          Front (Circle)
        </button>
        <button
          onClick={() => setPresetView('side')}
          className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-emerald-300 transition"
        >
          Side (Sine Wave)
        </button>
      </div>

      <div className="absolute top-16 left-4 text-[11px] text-slate-400 bg-slate-950/60 px-2.5 py-1 rounded-lg border border-slate-800/60 pointer-events-none">
        Drag to orbit · Scroll to zoom · Side wall shows exact <span className="text-emerald-400 font-mono">y(t)</span> projection
      </div>
    </div>
  );
};
