
import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { GameStatus, Target, CombatText } from './types';
import { audioService } from './services/audioService';

const App: React.FC = () => {
  // UI State
  const [status, setStatus] = useState<GameStatus>(GameStatus.LOADING);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [fps, setFps] = useState(0);
  const [combatTexts, setCombatTexts] = useState<CombatText[]>([]);
  const [isThumbClose, setIsThumbClose] = useState(false);
  
  // Refs for logic
  const statusRef = useRef<GameStatus>(GameStatus.LOADING);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  
  // Game Logic Refs
  const targets = useRef<Target[]>([]);
  const lastDetectionTime = useRef<number>(0);
  const calibrationStartTime = useRef<number | null>(null);
  const lastComboHit = useRef<number>(0);
  const isFiringRef = useRef(false);
  
  // Aim Smoothing Refs
  const rawAimPos = useRef(new THREE.Vector2(0.5, 0.5));
  const filteredAimPos = useRef(new THREE.Vector2(0.5, 0.5));
  const crosshairRef = useRef<THREE.Mesh | null>(null);
  const laserRef = useRef<THREE.Line | null>(null);

  // Constants
  const TARGET_COUNT = 4;
  const MYSTERY_CHANCE = 0.15;
  const COMBO_WINDOW = 1500;
  const SMOOTHING_NORMAL = 0.22; // Tăng một chút để mượt hơn
  const SMOOTHING_FIRING = 0.08;

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const spawnCombatText = useCallback((text: string, x: number, y: number, color: string) => {
    const id = Math.random().toString(36).substr(2, 9);
    setCombatTexts(prev => [...prev, { id, text, x, y, life: 1, color }]);
    setTimeout(() => {
      setCombatTexts(prev => prev.filter(t => t.id !== id));
    }, 1000);
  }, []);

  const createTarget = useCallback((): Target => {
    const isMystery = Math.random() < MYSTERY_CHANCE;
    const group = new THREE.Group();
    const geo = isMystery 
      ? new THREE.OctahedronGeometry(0.35, 0)
      : new THREE.TorusGeometry(0.3, 0.1, 16, 32); // Tăng kích thước mục tiêu một chút
    
    const color = isMystery ? new THREE.Color(0xffff00) : new THREE.Color(0x00ffff);
    const mat = new THREE.MeshPhongMaterial({ 
      color, 
      emissive: color, 
      emissiveIntensity: 0.6,
      wireframe: true 
    });
    
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    
    const side = Math.floor(Math.random() * 4);
    let x = 0, y = 0;
    const range = 4.5;
    if (side === 0) { x = -range; y = (Math.random() - 0.5) * range; }
    if (side === 1) { x = range; y = (Math.random() - 0.5) * range; }
    if (side === 2) { x = (Math.random() - 0.5) * range; y = range; }
    if (side === 3) { x = (Math.random() - 0.5) * range; y = -range; }
    
    const pos = new THREE.Vector3(x, y, -2 - Math.random() * 3);
    group.position.copy(pos);
    sceneRef.current?.add(group);

    const vel = new THREE.Vector3().subVectors(new THREE.Vector3(0,0, -2), pos).normalize().multiplyScalar(isMystery ? 0.045 : 0.025);
    
    return {
      id: Math.random().toString(),
      position: pos,
      velocity: vel,
      isMystery,
      health: 1,
      color,
      mesh: group,
      rotationSpeed: (Math.random() - 0.5) * 0.12
    };
  }, []);

  const handleShoot = useCallback(() => {
    if (statusRef.current !== GameStatus.READY) return;
    
    audioService.playPew();
    isFiringRef.current = true;
    const flash = document.getElementById('fire-flash');
    flash?.classList.add('active');
    setTimeout(() => {
      flash?.classList.remove('active');
      isFiringRef.current = false;
    }, 120);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(
      (filteredAimPos.current.x * 2) - 1,
      -(filteredAimPos.current.y * 2) + 1
    );
    raycaster.setFromCamera(pointer, cameraRef.current!);

    const intersects = raycaster.intersectObjects(targets.current.map(t => t.mesh), true);
    
    if (intersects.length > 0) {
      const hitMesh = intersects[0].object.parent;
      const targetIndex = targets.current.findIndex(t => t.mesh === hitMesh);
      
      if (targetIndex !== -1) {
        const target = targets.current[targetIndex];
        const hitScore = target.isMystery ? 500 : 100;
        
        audioService.playExplosion(target.isMystery);
        spawnCombatText(`+${hitScore}`, filteredAimPos.current.x * window.innerWidth, filteredAimPos.current.y * window.innerHeight, target.isMystery ? '#facc15' : '#22d3ee');
        
        setScore(s => s + hitScore);
        setCombo(c => c + 1);
        lastComboHit.current = Date.now();

        if (target.isMystery) {
          const originalPos = cameraRef.current!.position.clone();
          let shakeInt = 0.15;
          const shake = setInterval(() => {
            cameraRef.current!.position.x = originalPos.x + (Math.random() - 0.5) * shakeInt;
            cameraRef.current!.position.y = originalPos.y + (Math.random() - 0.5) * shakeInt;
            shakeInt *= 0.82;
          }, 16);
          setTimeout(() => {
            clearInterval(shake);
            cameraRef.current!.position.copy(originalPos);
          }, 350);
        }

        sceneRef.current?.remove(target.mesh);
        targets.current.splice(targetIndex, 1);
        targets.current.push(createTarget());
      }
    } else {
      audioService.playMiss();
      setCombo(0);
      spawnCombatText('MISS', filteredAimPos.current.x * window.innerWidth, filteredAimPos.current.y * window.innerHeight, '#ef4444');
    }
  }, [spawnCombatText, createTarget]);

  const onResults = useCallback((results: any) => {
    const trackingCanvas = document.getElementById('tracking_canvas') as HTMLCanvasElement;
    if (trackingCanvas) {
      const ctx = trackingCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.clearRect(0, 0, trackingCanvas.width, trackingCanvas.height);
        ctx.scale(-1, 1);
        ctx.translate(-trackingCanvas.width, 0);
        ctx.drawImage(results.image, 0, 0, trackingCanvas.width, trackingCanvas.height);
        if (results.multiHandLandmarks) {
          for (const landmarks of results.multiHandLandmarks) {
            ctx.fillStyle = "#00ffff";
            for (const landmark of landmarks) {
              ctx.beginPath();
              ctx.arc(landmark.x * trackingCanvas.width, landmark.y * trackingCanvas.height, 2, 0, 2 * Math.PI);
              ctx.fill();
            }
          }
        }
        ctx.restore();
      }
    }

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      const landmarks = results.multiHandLandmarks[0];
      const indexTip = landmarks[8];
      const indexMcp = landmarks[5];
      const thumbTip = landmarks[4];

      const aimX = 1 - indexTip.x;
      const aimY = indexTip.y;
      rawAimPos.current.set(aimX, aimY);

      let bestMagneticShift = new THREE.Vector2(0, 0);
      let minTargetDist = 0.16; // Tăng phạm vi hút mục tiêu (Aim Assist)
      
      targets.current.forEach(t => {
        const screenPos = t.position.clone().project(cameraRef.current!);
        const tx = (screenPos.x + 1) / 2;
        const ty = 1 - ((screenPos.y + 1) / 2);
        const d = rawAimPos.current.distanceTo(new THREE.Vector2(tx, ty));
        if (d < minTargetDist) {
          minTargetDist = d;
          bestMagneticShift.set(tx - aimX, ty - aimY).multiplyScalar(0.65); // Hút mạnh hơn
        }
      });
      rawAimPos.current.add(bestMagneticShift);

      const thumbToMcpDist = Math.hypot(thumbTip.x - indexMcp.x, thumbTip.y - indexMcp.y);
      const isFireGesture = thumbToMcpDist < 0.085;
      setIsThumbClose(thumbToMcpDist < 0.13);

      if (isFireGesture && !isFiringRef.current) {
        handleShoot();
      }

      // Logic Calibration mượt hơn
      if (statusRef.current === GameStatus.LOADING || statusRef.current === GameStatus.CALIBRATING) {
        if (!calibrationStartTime.current) calibrationStartTime.current = Date.now();
        // Giảm thời gian chờ xuống 0.5 giây để vào game nhanh hơn
        if (Date.now() - calibrationStartTime.current > 500) {
          setStatus(GameStatus.READY);
        } else if (statusRef.current === GameStatus.LOADING) {
          setStatus(GameStatus.CALIBRATING);
        }
      }
    } else {
      // Thay vì reset ngay, ta có thể giữ calibrationStartTime một chút nếu bị mất frame
      // Nhưng để đơn giản, ta chỉ chuyển trạng thái nếu đang trong game
      if (statusRef.current === GameStatus.READY) {
          setStatus(GameStatus.CALIBRATING);
          calibrationStartTime.current = null;
      }
      setIsThumbClose(false);
    }
    lastDetectionTime.current = Date.now();
  }, [handleShoot]);

  // Three.js and Render Loop
  useEffect(() => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    document.body.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const point = new THREE.PointLight(0x00ffff, 3, 100);
    point.position.set(0, 5, 5);
    scene.add(point);

    // Tăng kích thước Tâm bắn (Crosshair)
    const chGeo = new THREE.RingGeometry(0.08, 0.1, 32); // To gấp đôi cũ
    const chMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8 });
    const crosshair = new THREE.Mesh(chGeo, chMat);
    scene.add(crosshair);
    crosshairRef.current = crosshair;

    // Laser Beam
    const laserMat = new THREE.LineBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.5 });
    const laserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0), new THREE.Vector3(0,0,0)]);
    const laser = new THREE.Line(laserGeo, laserMat);
    scene.add(laser);
    laserRef.current = laser;

    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;
    camera.position.z = 5;

    for (let i = 0; i < TARGET_COUNT; i++) {
      targets.current.push(createTarget());
    }

    let frameCount = 0;
    let lastTime = performance.now();
    let animId: number;

    const loop = () => {
      const now = performance.now();
      frameCount++;
      if (now - lastTime >= 1000) {
        setFps(frameCount);
        frameCount = 0;
        lastTime = now;
      }

      if (combo > 0 && Date.now() - lastComboHit.current > COMBO_WINDOW) {
        setCombo(0);
      }

      const alpha = isFiringRef.current ? SMOOTHING_FIRING : SMOOTHING_NORMAL;
      filteredAimPos.current.x = filteredAimPos.current.x * (1 - alpha) + rawAimPos.current.x * alpha;
      filteredAimPos.current.y = filteredAimPos.current.y * (1 - alpha) + rawAimPos.current.y * alpha;

      if (crosshairRef.current && cameraRef.current && laserRef.current) {
        const vec = new THREE.Vector3((filteredAimPos.current.x * 2) - 1, -(filteredAimPos.current.y * 2) + 1, 0.5);
        vec.unproject(cameraRef.current);
        const dir = vec.sub(cameraRef.current.position).normalize();
        const distance = -cameraRef.current.position.z / dir.z;
        const pos = cameraRef.current.position.clone().add(dir.multiplyScalar(distance - 1));
        
        crosshairRef.current.position.copy(pos);
        crosshairRef.current.lookAt(cameraRef.current.position);
        
        const laserPositions = laserRef.current.geometry.attributes.position;
        const muzzlePos = cameraRef.current.position.clone().add(new THREE.Vector3(0.5, -0.5, -1));
        laserPositions.setXYZ(0, muzzlePos.x, muzzlePos.y, muzzlePos.z);
        laserPositions.setXYZ(1, pos.x, pos.y, pos.z);
        laserPositions.needsUpdate = true;
        laserRef.current.visible = statusRef.current === GameStatus.READY;
      }

      targets.current.forEach(t => {
        t.mesh.position.add(t.velocity);
        t.mesh.position.x += Math.sin(Date.now() * 0.002 + parseFloat(t.id)) * 0.005;
        t.mesh.position.y += Math.cos(Date.now() * 0.003 + parseFloat(t.id)) * 0.005;
        t.mesh.rotation.y += t.rotationSpeed;
        if (t.isMystery) {
          const mesh = t.mesh.children[0] as THREE.Mesh;
          const material = mesh.material as THREE.MeshPhongMaterial;
          material.color.setHSL((Date.now() % 2000) / 2000, 1, 0.5);
          material.emissive.setHSL((Date.now() % 2000) / 2000, 1, 0.5);
        }
        if (t.mesh.position.z > 2 || t.mesh.position.length() > 10) {
          sceneRef.current?.remove(t.mesh);
          Object.assign(t, createTarget());
        }
      });

      renderer.render(scene, camera);
      animId = requestAnimationFrame(loop);
    };

    loop();

    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      if (document.body.contains(renderer.domElement)) {
        document.body.removeChild(renderer.domElement);
      }
    };
  }, [createTarget]);

  useEffect(() => {
    const videoElement = document.getElementById('input_video') as HTMLVideoElement;
    const hands = new (window as any).Hands({
      locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/${file}`
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5, // Giảm xuống 0.5 để nhạy hơn
      minTrackingConfidence: 0.5
    });

    hands.onResults(onResults);

    const camera = new (window as any).Camera(videoElement, {
      onFrame: async () => {
        const now = Date.now();
        if (now - lastDetectionTime.current > 50) { // Tăng tần suất detection lên một chút (~20fps)
          try {
            await hands.send({image: videoElement});
          } catch (e) {
            console.error("MP Frame Error", e);
          }
        }
      },
      width: 640,
      height: 480
    });

    camera.start().catch((err: any) => {
      console.error("Camera denied", err);
      setStatus(GameStatus.ERROR);
    });

    return () => {
      camera.stop();
      hands.close();
    };
  }, [onResults]);

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-between p-6 pointer-events-none select-none">
      
      <div className="w-full flex justify-between items-start">
        <div className="p-4 neon-border bg-black/40 backdrop-blur-md rounded-lg flex flex-col gap-1">
          <div className="text-[10px] text-cyan-400 font-bold uppercase tracking-[0.2em] opacity-70">Sector Score</div>
          <div className="text-4xl text-white font-bold neon-text leading-none">{score.toLocaleString()}</div>
        </div>
        
        {status === GameStatus.READY && (
           <div className="absolute left-1/2 -translate-x-1/2 top-10 flex flex-col items-center gap-2">
              <div className={`px-4 py-1 rounded border text-[10px] font-bold tracking-[0.3em] uppercase transition-all duration-300 ${isThumbClose ? 'bg-red-500/80 border-red-400 text-white animate-pulse' : 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'}`}>
                {isThumbClose ? 'READY TO FIRE' : 'Pull Thumb to Fire'}
              </div>
           </div>
        )}

        <div className="p-4 neon-border bg-black/40 backdrop-blur-md rounded-lg flex flex-col items-end gap-1">
          <div className="text-[10px] text-cyan-400 font-bold uppercase tracking-[0.2em] opacity-70">System Diagnostics</div>
          <div className="text-sm text-cyan-300">COMBO: <span className="text-xl font-bold">{combo}x</span></div>
          <div className="text-[10px] text-cyan-500/50">RENDER: {fps} FPS</div>
        </div>
      </div>

      <div className="absolute inset-0 overflow-hidden">
        {combatTexts.map(ct => (
          <div 
            key={ct.id}
            className="absolute font-bold text-3xl" // Tăng font size hit text
            style={{ 
              left: ct.x, 
              top: ct.y - 120 * (1 - ct.life), 
              opacity: ct.life,
              color: ct.color,
              transform: 'translate(-50%, -50%)',
              textShadow: `0 0 20px ${ct.color}`
            }}
          >
            {ct.text}
          </div>
        ))}
      </div>

      <div className="absolute bottom-6 right-6 p-1 neon-border bg-black/60 rounded-lg overflow-hidden pointer-events-auto shadow-2xl">
        <div className="bg-cyan-900/40 text-[9px] font-bold text-cyan-300 px-2 py-0.5 border-b border-cyan-500/30 flex justify-between uppercase tracking-widest">
           <span>System: Tracking</span>
           <span className="animate-pulse">● Live</span>
        </div>
        <canvas id="tracking_canvas" width="160" height="120" className="block bg-black"></canvas>
        <div className="text-[8px] text-center text-cyan-500/70 p-1 font-bold tracking-widest uppercase">Pistol Gesture Detection</div>
      </div>

      {status !== GameStatus.READY && (
        <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center z-50 pointer-events-auto backdrop-blur-sm">
          <div className="text-5xl text-cyan-400 animate-pulse font-bold mb-6 neon-text tracking-tighter uppercase text-center">
            {status === GameStatus.LOADING ? 'Initializing Neural Link' : 
             status === GameStatus.CALIBRATING ? 'Synchronizing Gestures' : 
             status === GameStatus.ERROR ? 'Hardware Failure' : ''}
          </div>
          {status === GameStatus.CALIBRATING && (
            <div className="text-cyan-300/80 max-w-sm text-center text-sm space-y-4">
              <p className="animate-bounce">Hold hand like a <span className="text-white font-bold">PISTOL</span></p>
              <div className="bg-cyan-500/10 py-4 px-8 border border-cyan-500/30 rounded-md text-white font-medium space-y-3">
                <p className="text-xs flex items-center gap-2"><span className="w-2 h-2 bg-cyan-400 rounded-full"></span> Ngón trỏ chỉ thẳng để Ngắm</p>
                <p className="text-xs flex items-center gap-2"><span className="w-2 h-2 bg-red-400 rounded-full"></span> Gập ngón cái để Bắn</p>
              </div>
            </div>
          )}
          {status === GameStatus.ERROR && (
            <button 
              onClick={() => window.location.reload()}
              className="mt-8 px-10 py-4 bg-cyan-500 text-black font-bold rounded-sm hover:bg-cyan-400 transition-all uppercase tracking-widest"
            >
              Reboot Core
            </button>
          )}
        </div>
      )}

      <div className="flex flex-col items-center gap-3 mb-4">
        <div className="h-6">
           {combo > 5 && <div className="text-pink-500 font-bold italic neon-text animate-pulse text-2xl">OVERDRIVE ACTIVE!</div>}
        </div>
        <a 
          href="https://aiinsight.vn" 
          target="_blank" 
          rel="noopener noreferrer"
          className="text-cyan-400/30 text-[10px] tracking-[0.5em] uppercase pointer-events-auto hover:text-cyan-400 transition-colors py-2 px-4 border border-transparent hover:border-cyan-400/20 rounded-full"
        >
          aiinsight.vn
        </a>
      </div>
    </div>
  );
};

export default App;
