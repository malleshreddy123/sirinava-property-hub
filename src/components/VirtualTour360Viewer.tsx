import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Expand,
  Info,
  Loader2,
  Minimize2,
  Move,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FlatConfig, PropertyMediaItem, PropertyRecord } from '../types/property';
import {
  buildVirtualTourScenes,
  getFacingBaseAzimuthDeg,
  VirtualTourHotspot,
} from '../utils/virtualTourScenes';

interface VirtualTour360ViewerProps {
  property: PropertyRecord;
  selectedConfig?: FlatConfig;
  media: PropertyMediaItem[];
}

// Pre-allocated math helpers outside render loop to guarantee zero per-frame GC
const _hotspotVec = new THREE.Vector3();
const _cameraDir = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function yawPitchToVector3(yawDeg: number, pitchDeg: number, radius: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - pitchDeg);
  const theta = THREE.MathUtils.degToRad(yawDeg);
  out.set(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
  return out;
}

function formatCompassHeading(yawDeg: number, baseAzimuthDeg: number): string {
  const heading = (((yawDeg + baseAzimuthDeg) % 360) + 360) % 360;
  const rounded = Math.round(heading);
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(heading / 45) % 8;
  return `${String(rounded).padStart(3, '0')}° ${dirs[idx]}`;
}

export const VirtualTour360Viewer: React.FC<VirtualTour360ViewerProps> = ({
  property,
  selectedConfig,
  media,
}) => {
  const scenes = useMemo(
    () => buildVirtualTourScenes(property, selectedConfig, media),
    [property, selectedConfig, media]
  );

  const [activeSceneId, setActiveSceneId] = useState<string>(scenes[0]?.id || '');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [loadingTexture, setLoadingTexture] = useState(true);
  const [textureError, setTextureError] = useState<string | null>(null);
  const [activeInfoHotspot, setActiveInfoHotspot] =
    useState<VirtualTourHotspot | null>(null);
  const [headingLabel, setHeadingLabel] = useState('090° E');
  const [fovDisplay, setFovDisplay] = useState(75);
  const [fallbackPanPct, setFallbackPanPct] = useState(50);

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const [autoRotate, setAutoRotate] = useState(
    () => !isSoftwareGl && !prefersReducedMotion
  );

  const activeScene = useMemo(
    () => scenes.find((s) => s.id === activeSceneId) || scenes[0],
    [scenes, activeSceneId]
  );

  useEffect(() => {
    if (!scenes.some((s) => s.id === activeSceneId)) {
      setActiveSceneId(scenes[0]?.id || '');
    }
  }, [scenes, activeSceneId]);

  const baseAzimuthDeg = useMemo(
    () => getFacingBaseAzimuthDeg(selectedConfig?.facing),
    [selectedConfig?.facing]
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const hotspotLayerRef = useRef<HTMLDivElement | null>(null);
  const hotspotNodesRef = useRef<Record<string, HTMLButtonElement | null>>({});

  // Mutable Three.js camera/interaction state in refs so React UI updates never re-create WebGLRenderer
  const camStateRef = useRef({
    yaw: 0,
    pitch: 0,
    fov: 75,
    targetYaw: 0,
    targetPitch: 0,
    targetFov: 75,
    isDragging: false,
    pointerStartX: 0,
    pointerStartY: 0,
    yawAtDown: 0,
    pitchAtDown: 0,
  });

  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;

  const activeSceneRef = useRef(activeScene);
  activeSceneRef.current = activeScene;

  const baseAzimuthRef = useRef(baseAzimuthDeg);
  baseAzimuthRef.current = baseAzimuthDeg;

  const requestRenderRef = useRef<() => void>(() => {});
  const textureLoaderRef = useRef<THREE.TextureLoader | null>(null);
  const meshMaterialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const currentTextureRef = useRef<THREE.Texture | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  // Keyboard shortcut 'H' to toggle HUD collapse (standard per 3D skill)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setHudCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Initialize Three.js WebGL scene once on mount
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFallback(true);
      setLoadingTexture(false);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );

    const initWidth = Math.max(mountEl.clientWidth, 320);
    const initHeight = Math.max(mountEl.clientHeight, 240);
    renderer.setSize(initWidth, initHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');

    const camera = new THREE.PerspectiveCamera(
      camStateRef.current.fov,
      initWidth / initHeight,
      0.1,
      1100
    );
    camera.position.set(0, 0, 0);

    // Inverted sphere for equirectangular 360° projection
    const geometry = new THREE.SphereGeometry(500, 64, 40);
    geometry.scale(-1, 1, 1);

    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });
    meshMaterialRef.current = material;

    const sphereMesh = new THREE.Mesh(geometry, material);
    scene.add(sphereMesh);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    textureLoaderRef.current = loader;

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();
    let disposed = false;
    let lastHeadingStr = '';
    let lastFovNum = 75;

    const projectHotspots = () => {
      const container = canvasMountRef.current;
      const sceneDef = activeSceneRef.current;
      if (!container || !sceneDef) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.getWorldDirection(_cameraDir);

      for (const hs of sceneDef.hotspots) {
        const node = hotspotNodesRef.current[hs.id];
        if (!node) continue;

        yawPitchToVector3(hs.yawDeg, hs.pitchDeg, 460, _hotspotVec);
        const dot = _hotspotVec.dot(_cameraDir);
        if (dot <= 0) {
          node.style.opacity = '0';
          node.style.pointerEvents = 'none';
          continue;
        }

        _hotspotVec.project(camera);
        const x = (_hotspotVec.x * 0.5 + 0.5) * w;
        const y = (-_hotspotVec.y * 0.5 + 0.5) * h;

        const inBounds = x >= 24 && x <= w - 24 && y >= 24 && y <= h - 24;
        if (!inBounds) {
          node.style.opacity = '0';
          node.style.pointerEvents = 'none';
        } else {
          node.style.opacity = '1';
          node.style.pointerEvents = 'auto';
          node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const s = camStateRef.current;
        if (autoRotateRef.current && !s.isDragging) {
          s.targetYaw += dt * 7.5;
        }

        if (isSoftwareGl) {
          s.yaw = s.targetYaw;
          s.pitch = THREE.MathUtils.clamp(s.targetPitch, -75, 75);
          s.fov = THREE.MathUtils.clamp(s.targetFov, 42, 95);
        } else {
          s.yaw = THREE.MathUtils.damp(s.yaw, s.targetYaw, 11, dt);
          s.pitch = THREE.MathUtils.damp(
            s.pitch,
            THREE.MathUtils.clamp(s.targetPitch, -75, 75),
            11,
            dt
          );
          s.fov = THREE.MathUtils.damp(
            s.fov,
            THREE.MathUtils.clamp(s.targetFov, 42, 95),
            11,
            dt
          );
        }

        if (Math.abs(camera.fov - s.fov) > 0.05) {
          camera.fov = s.fov;
          camera.updateProjectionMatrix();
        }

        yawPitchToVector3(s.yaw, s.pitch, 500, _hotspotVec);
        camera.lookAt(_hotspotVec);

        renderer.render(scene, camera);
        projectHotspots();

        const nextHeading = formatCompassHeading(s.yaw, baseAzimuthRef.current);
        if (nextHeading !== lastHeadingStr) {
          lastHeadingStr = nextHeading;
          setHeadingLabel(nextHeading);
        }
        const roundedFov = Math.round(s.fov);
        if (roundedFov !== lastFovNum) {
          lastFovNum = roundedFov;
          setFovDisplay(roundedFov);
        }

        const unsettled =
          !isSoftwareGl &&
          (Math.abs(s.yaw - s.targetYaw) > 0.04 ||
            Math.abs(s.pitch - s.targetPitch) > 0.04 ||
            Math.abs(s.fov - s.targetFov) > 0.05);

        const done = () => {
          renderBusy = false;
          if (renderDirty || autoRotateRef.current || unsettled) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };

    requestRenderRef.current = requestRender;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored
    );

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(entry.contentRect.width, 1);
      const h = Math.max(entry.contentRect.height, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(mountEl);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored
      );
      if (currentTextureRef.current) {
        currentTextureRef.current.dispose();
        currentTextureRef.current = null;
      }
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      rendererRef.current = null;
      meshMaterialRef.current = null;
      textureLoaderRef.current = null;
    };
  }, [isSoftwareGl]);

  // Trigger render loop whenever autoRotate turns on
  useEffect(() => {
    if (autoRotate) {
      requestRenderRef.current();
    }
  }, [autoRotate]);

  // Load panoramic texture when active scene changes
  useEffect(() => {
    if (!activeScene) return;

    camStateRef.current.yaw = activeScene.initialYawDeg;
    camStateRef.current.targetYaw = activeScene.initialYawDeg;
    camStateRef.current.pitch = activeScene.initialPitchDeg;
    camStateRef.current.targetPitch = activeScene.initialPitchDeg;
    setActiveInfoHotspot(null);
    setHeadingLabel(
      formatCompassHeading(activeScene.initialYawDeg, baseAzimuthDeg)
    );

    if (webglFallback) {
      setLoadingTexture(false);
      setTextureError(null);
      return;
    }

    const loader = textureLoaderRef.current;
    const material = meshMaterialRef.current;
    const renderer = rendererRef.current;
    if (!loader || !material) return;

    let cancelled = false;
    setLoadingTexture(true);
    setTextureError(null);

    loader.load(
      activeScene.imageUrl,
      (texture) => {
        if (cancelled) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        if (renderer) {
          texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        }
        texture.needsUpdate = true;

        const prev = currentTextureRef.current;
        material.map = texture;
        material.needsUpdate = true;
        currentTextureRef.current = texture;
        if (prev && prev !== texture) {
          prev.dispose();
        }

        setLoadingTexture(false);
        requestRenderRef.current();
      },
      undefined,
      () => {
        if (!cancelled) {
          setLoadingTexture(false);
          setTextureError('Unable to load panoramic scene texture.');
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [activeScene, baseAzimuthDeg, webglFallback]);

  // Pointer drag & wheel interaction on the canvas mount
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const s = camStateRef.current;
      s.isDragging = true;
      s.pointerStartX = e.clientX;
      s.pointerStartY = e.clientY;
      s.yawAtDown = s.targetYaw;
      s.pitchAtDown = s.targetPitch;
      if (autoRotateRef.current) {
        setAutoRotate(false);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    []
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const s = camStateRef.current;
      if (!s.isDragging) return;
      const dx = e.clientX - s.pointerStartX;
      const dy = e.clientY - s.pointerStartY;
      if (webglFallback) {
        setFallbackPanPct((prev) =>
          Math.min(100, Math.max(0, prev - dx * 0.05))
        );
        s.pointerStartX = e.clientX;
        return;
      }
      const sensitivity = (s.fov / 75) * 0.22;
      s.targetYaw = s.yawAtDown - dx * sensitivity;
      s.targetPitch = THREE.MathUtils.clamp(
        s.pitchAtDown + dy * sensitivity,
        -75,
        75
      );
      requestRenderRef.current();
    },
    [webglFallback]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      camStateRef.current.isDragging = false;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if pointer capture already cleared
      }
    },
    []
  );

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey && !document.fullscreenElement) {
      return;
    }
    e.preventDefault();
    const s = camStateRef.current;
    s.targetFov = THREE.MathUtils.clamp(s.targetFov + e.deltaY * 0.04, 42, 95);
    requestRenderRef.current();
  }, []);

  const adjustZoom = (deltaFov: number) => {
    const s = camStateRef.current;
    s.targetFov = THREE.MathUtils.clamp(s.targetFov + deltaFov, 42, 95);
    requestRenderRef.current();
  };

  const resetCamera = () => {
    if (!activeScene) return;
    const s = camStateRef.current;
    s.targetYaw = activeScene.initialYawDeg;
    s.targetPitch = activeScene.initialPitchDeg;
    s.targetFov = 75;
    setActiveInfoHotspot(null);
    requestRenderRef.current();
  };

  const handleToggleFullscreen = async () => {
    const el = rootRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted inside sandboxed frames; ignore gracefully
    }
  };

  const handleHotspotClick = (hs: VirtualTourHotspot) => {
    if (hs.kind === 'navigate' && hs.targetSceneId) {
      setActiveSceneId(hs.targetSceneId);
      setActiveInfoHotspot(null);
    } else {
      setActiveInfoHotspot((cur) => (cur?.id === hs.id ? null : hs));
    }
  };

  if (!activeScene) return null;

  return (
    <div
      ref={rootRef}
      className={`relative w-full overflow-hidden border border-slate-200 bg-slate-950 select-none ${
        isFullscreen ? 'h-screen rounded-none' : 'h-[440px] sm:h-[500px] rounded-xl'
      }`}
    >
      {/* Isolated WebGL Canvas Mount */}
      {!webglFallback ? (
        <div
          ref={canvasMountRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className={`absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing ${
            isFullscreen ? 'touch-none' : 'touch-pan-y'
          }`}
          aria-label={`360-degree panoramic view of ${activeScene.title}`}
        />
      ) : (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="absolute inset-0 w-full h-full overflow-hidden cursor-grab active:cursor-grabbing"
        >
          <img
            src={activeScene.imageUrl}
            alt={activeScene.title}
            referrerPolicy="no-referrer"
            style={{ objectPosition: `${fallbackPanPct}% 50%` }}
            className="w-full h-full object-cover transition-[object-position] duration-75"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/40 pointer-events-none" />
        </div>
      )}

      {/* 3D-Projected Interactive Hotspots Layer */}
      {!webglFallback && !loadingTexture && !textureError && (
        <div
          ref={hotspotLayerRef}
          className="absolute inset-0 pointer-events-none z-10 overflow-hidden"
        >
          {activeScene.hotspots.map((hs) => (
            <button
              key={hs.id}
              ref={(el) => {
                hotspotNodesRef.current[hs.id] = el;
              }}
              type="button"
              onClick={() => handleHotspotClick(hs)}
              style={{ opacity: 0, left: 0, top: 0 }}
              className={`absolute px-3 py-1.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap flex items-center gap-1.5 shadow-lg ${
                hs.kind === 'navigate'
                  ? 'bg-teal-800/95 hover:bg-teal-700 text-white border-teal-400/50'
                  : activeInfoHotspot?.id === hs.id
                    ? 'bg-white text-slate-950 border-white'
                    : 'bg-slate-950/85 hover:bg-slate-900 text-white border-white/25'
              }`}
            >
              {hs.kind === 'navigate' ? (
                <Move className="w-3 h-3 shrink-0" />
              ) : (
                <Info className="w-3 h-3 shrink-0 text-teal-300" />
              )}
              <span>{hs.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Top Minimal Spec Overlay */}
      <div className="absolute top-3.5 left-3.5 right-3.5 z-20 flex flex-wrap items-start justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-lg px-3.5 py-2 text-white max-w-md">
          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            <span>{activeScene.unitCategory} 360° Panorama</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-nums text-teal-300">
              {headingLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-nums">FOV {fovDisplay}°</span>
          </div>
          <p className="text-xs font-semibold text-white truncate mt-0.5">
            {activeScene.title}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleFullscreen()}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Expand tour to fullscreen'}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950/85 hover:bg-slate-900 border border-white/15 text-xs font-medium text-white transition-colors"
        >
          {isFullscreen ? (
            <>
              <Minimize2 className="w-3.5 h-3.5" />
              Exit Fullscreen
            </>
          ) : (
            <>
              <Expand className="w-3.5 h-3.5" />
              Fullscreen
            </>
          )}
        </button>
      </div>

      {/* Selected Spec Hotspot Callout */}
      {activeInfoHotspot && (
        <div className="absolute top-20 left-3.5 z-20 max-w-xs bg-slate-950/90 border border-white/20 rounded-lg p-3.5 text-white shadow-xl">
          <div className="flex items-center justify-between gap-3 mb-1">
            <span className="text-xs font-semibold text-teal-300">
              {activeInfoHotspot.label}
            </span>
            <button
              type="button"
              onClick={() => setActiveInfoHotspot(null)}
              className="text-[11px] text-slate-300 hover:text-white"
            >
              Close
            </button>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">
            {activeInfoHotspot.detail}
          </p>
        </div>
      )}

      {/* Loading / Context Lost / Error Backdrop (no raw black void) */}
      {(loadingTexture || textureError || contextLost) && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/85 text-white px-6 text-center">
          {loadingTexture ? (
            <>
              <Loader2 className="w-6 h-6 animate-spin text-teal-400 mb-2.5" />
              <p className="text-xs font-medium text-slate-200">
                Loading 360° panoramic sphere for {activeScene.roomLabel}...
              </p>
            </>
          ) : (
            <>
              <Compass className="w-6 h-6 text-amber-400 mb-2" />
              <p className="text-xs font-medium text-slate-200">
                {contextLost
                  ? 'WebGL display context interrupted. Restoring panorama...'
                  : textureError}
              </p>
            </>
          )}
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-20 transition-transform duration-200 ease-out w-[94%] max-w-[780px] ${
          hudCollapsed ? 'bottom-2 translate-y-[calc(100%-34px)]' : 'bottom-3.5 translate-y-0'
        }`}
      >
        <div className="flex justify-center mb-1.5">
          <button
            type="button"
            onClick={() => setHudCollapsed((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-slate-950/85 hover:bg-slate-900 border border-white/15 text-[11px] font-medium text-slate-200 transition-colors"
          >
            {hudCollapsed ? (
              <>
                <ChevronUp className="w-3 h-3" />
                Show Tour Controls
              </>
            ) : (
              <>
                <ChevronDown className="w-3 h-3" />
                Hide Controls (H)
              </>
            )}
          </button>
        </div>

        <div className="bg-slate-950/90 border border-white/15 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-white">
          {/* Room Switcher Tabs */}
          <div className="flex flex-wrap items-center gap-1">
            {scenes.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setActiveSceneId(sc.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  sc.id === activeScene.id
                    ? 'bg-teal-700 text-white'
                    : 'bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                {sc.roomLabel}
              </button>
            ))}
          </div>

          {/* Camera & Playback Controls */}
          <div className="flex items-center gap-1.5">
            {!webglFallback && (
              <>
                <button
                  type="button"
                  onClick={() => setAutoRotate((prev) => !prev)}
                  aria-label={autoRotate ? 'Pause auto-pan' : 'Start auto-pan'}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                >
                  {autoRotate ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Auto-Pan
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => adjustZoom(-10)}
                  aria-label="Zoom in"
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-200 transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustZoom(10)}
                  aria-label="Zoom out"
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-200 transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={resetCamera}
              aria-label="Reset 360 camera view"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
