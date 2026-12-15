import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  AreaDisplayUnit,
  BlueprintLayoutResult,
  BlueprintRoom,
  formatDimensionsByUnit,
} from '../utils/floorPlanLayout';

export interface FloorPlan3DCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
}

interface FloorPlan3DCanvasProps {
  blueprint: BlueprintLayoutResult;
  viewMode: '3d';
  displayUnit: AreaDisplayUnit;
  selectedRoomId: string | null;
  hoveredRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
  onHoverRoom: (roomId: string | null) => void;
  facingLabel?: string;
  isPlot?: boolean;
  scrollZoomMode?: 'smart' | 'always';
  onWebglFallback?: () => void;
}

// Pre-allocated math helpers outside render loop
const _projVec = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlTarget = new THREE.Vector3();
const _zoomOffset = new THREE.Vector3();
const _zoomRight = new THREE.Vector3();
const _zoomForward = new THREE.Vector3();
const _fitDir = new THREE.Vector3();
const _fitForward = new THREE.Vector3();
const _fitRight = new THREE.Vector3();
const _fitCamUp = new THREE.Vector3();
const _fitRel = new THREE.Vector3();
const _fitWorldUp = new THREE.Vector3(0, 1, 0);

function computeFittedCameraPose(
  archBox: THREE.Box3,
  mode: '3d',
  fovDeg: number,
  aspect: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
): number {
  const center = archBox.getCenter(new THREE.Vector3());
  const size = archBox.getSize(new THREE.Vector3());
  outTarget.set(
    center.x,
    archBox.min.y + size.y * 0.34,
    center.z
  );

  // Straight-on architectural cutaway elevation (x = 0, no diagonal skew, ~44.5 deg pitch)
  _fitDir.set(0, 1.04, 1.06).normalize();

  _fitForward.copy(_fitDir).negate().normalize();
  _fitRight.crossVectors(_fitForward, _fitWorldUp);
  if (_fitRight.lengthSq() < 1e-6) {
    _fitRight.set(1, 0, 0);
  } else {
    _fitRight.normalize();
  }
  _fitCamUp.crossVectors(_fitRight, _fitForward).normalize();

  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const tanH = tanV * Math.max(0.35, aspect);
  const fill = 0.91;

  const xs = [archBox.min.x, archBox.max.x];
  const ys = [archBox.min.y, archBox.max.y];
  const zs = [archBox.min.z, archBox.max.z];

  const computeRequiredDistForTarget = (): number => {
    let dist = 4.0;
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          _fitRel.set(
            xs[ix] - outTarget.x,
            ys[iy] - outTarget.y,
            zs[iz] - outTarget.z
          );
          const rx = Math.abs(_fitRel.dot(_fitRight));
          const ry = Math.abs(_fitRel.dot(_fitCamUp));
          const rz = _fitRel.dot(_fitDir);
          dist = Math.max(
            dist,
            rx / (tanH * fill) + rz,
            ry / (tanV * fill) + rz
          );
        }
      }
    }
    return dist;
  };

  let requiredDist = computeRequiredDistForTarget();

  // Center projected vertical perspective bounds so top and bottom edges share equal space
  if (mode === '3d') {
    let minV = Infinity;
    let maxV = -Infinity;
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          _fitRel.set(
            xs[ix] - outTarget.x,
            ys[iy] - outTarget.y,
            zs[iz] - outTarget.z
          );
          const yCam = _fitRel.dot(_fitCamUp);
          const zCam = Math.max(0.2, requiredDist - _fitRel.dot(_fitDir));
          const v = yCam / (zCam * tanV);
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
    }
    const midV = (minV + maxV) * 0.5;
    if (Math.abs(midV) > 0.005) {
      outTarget.z -= (midV * requiredDist * tanV) / Math.max(0.4, _fitDir.y);
      requiredDist = computeRequiredDistForTarget();
    }
  }

  outPos.copy(outTarget).addScaledVector(_fitDir, requiredDist);
  return requiredDist;
}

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

// ---------- Procedural Canvas Textures ----------

function makeCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  size: number,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  srgb = true
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(anisotropy, 8);
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createCreamTileTexture(
  baseHex: string,
  altHex: string,
  groutHex: string,
  repeat: number,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      const tiles = 2;
      const step = s / tiles;
      for (let gx = 0; gx < tiles; gx++) {
        for (let gy = 0; gy < tiles; gy++) {
          const x0 = gx * step;
          const y0 = gy * step;
          ctx.fillStyle = (gx + gy) % 2 === 0 ? baseHex : altHex;
          ctx.fillRect(x0 + 1.5, y0 + 1.5, step - 3, step - 3);
          // Delicate Calacatta marble veining
          ctx.strokeStyle = 'rgba(175, 168, 158, 0.24)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x0 + 8, y0 + step * (gx === gy ? 0.24 : 0.72));
          ctx.bezierCurveTo(
            x0 + step * 0.36,
            y0 + step * 0.48,
            x0 + step * 0.68,
            y0 + step * 0.22,
            x0 + step - 8,
            y0 + step * (gx === gy ? 0.78 : 0.32)
          );
          ctx.stroke();

          ctx.strokeStyle = 'rgba(198, 188, 174, 0.16)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(x0 + step * 0.18, y0 + step * 0.65);
          ctx.quadraticCurveTo(x0 + step * 0.52, y0 + step * 0.56, x0 + step * 0.85, y0 + step * 0.88);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = groutHex;
      ctx.lineWidth = 2;
      for (let i = 0; i <= tiles; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
    256,
    repeat,
    repeat,
    anisotropy,
    true
  );
}

function createTerracottaTileTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#D8AE84';
      ctx.fillRect(0, 0, s, s);
      const n = 4;
      const step = s / n;
      const tones = ['#E0BA94', '#D2A77E', '#DEB48D', '#C7986E'];
      for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
          ctx.fillStyle = tones[(x * 3 + y * 2) % tones.length];
          ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
          ctx.fillStyle = 'rgba(255,244,230,0.12)';
          ctx.fillRect(x * step + 4, y * step + 4, step - 8, 4);
        }
      }
      ctx.strokeStyle = '#C2A080';
      ctx.lineWidth = 2.6;
      for (let i = 0; i <= n; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
    256,
    2.4,
    2.4,
    anisotropy,
    true
  );
}

function createMosaicWallTexture(
  bgHex: string,
  tileHex: string,
  accentHex: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, s, s);
      const n = 4;
      const step = s / n;
      for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
          const cx = x * step + step / 2;
          const cy = y * step + step / 2;
          ctx.fillStyle = (x + y) % 2 === 0 ? tileHex : bgHex;
          ctx.fillRect(x * step + 1.5, y * step + 1.5, step - 3, step - 3);

          // Decorative ceramic tile geometric inlay
          ctx.fillStyle = accentHex;
          ctx.beginPath();
          ctx.arc(cx, cy, step * 0.24, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(cx, cy - step * 0.3);
          ctx.lineTo(cx + step * 0.3, cy);
          ctx.lineTo(cx, cy + step * 0.3);
          ctx.lineTo(cx - step * 0.3, cy);
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= n; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
    256,
    2.8,
    1.8,
    anisotropy,
    true
  );
}

function createSubwayTileTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#EAE6DE';
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const cols = 4;
      const rH = s / rows;
      const cW = s / cols;
      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : cW * 0.5;
        for (let c = -1; c <= cols; c++) {
          ctx.fillStyle = (r + c) % 3 === 0 ? '#F4F1EA' : '#ECE8DF';
          ctx.fillRect(c * cW + offset + 2, r * rH + 2, cW - 4, rH - 4);
        }
      }
    },
    256,
    2.6,
    1.2,
    anisotropy,
    true
  );
}

function createBathFloorTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = '#EAE5DA';
      ctx.fillRect(0, 0, s, s);
      const n = 4;
      const step = s / n;
      for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#EDE8DE' : '#DFD9CC';
          ctx.fillRect(x * step + 1.5, y * step + 1.5, step - 3, step - 3);
        }
      }
      ctx.strokeStyle = '#CBC5B8';
      ctx.lineWidth = 2;
      for (let i = 0; i <= n; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
    256,
    2.2,
    2.2,
    anisotropy,
    true
  );
}

function createGraniteTexture(baseHex: string, anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 420; i++) {
        const x = (i * 73 + 19) % s;
        const y = (i * 137 + 41) % s;
        const r = (i % 3) + 1;
        ctx.fillStyle =
          i % 4 === 0
            ? 'rgba(235,242,238,0.28)'
            : i % 3 === 0
              ? 'rgba(130,152,140,0.34)'
              : 'rgba(28,38,32,0.36)';
        ctx.fillRect(x, y, r, r);
      }
    },
    256,
    2,
    1,
    anisotropy,
    true
  );
}

function createWoodGrainTexture(
  baseHex: string,
  grainHex: string,
  paneled: boolean,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = grainHex;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 24; i++) {
        const x = (i / 24) * s;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + 4, s * 0.35, x - 4, s * 0.7, x, s);
        ctx.stroke();
      }
      if (paneled) {
        ctx.strokeStyle = 'rgba(42, 22, 10, 0.55)';
        ctx.lineWidth = 4;
        ctx.strokeRect(18, 18, s - 36, s * 0.42);
        ctx.strokeRect(18, s * 0.52, s - 36, s * 0.41);
        ctx.strokeStyle = 'rgba(255, 225, 190, 0.16)';
        ctx.lineWidth = 2;
        ctx.strokeRect(21, 21, s - 42, s * 0.42 - 6);
        ctx.strokeRect(21, s * 0.52 + 3, s - 42, s * 0.41 - 6);
      }
    },
    256,
    1,
    1,
    anisotropy,
    true
  );
}

function createDuvetTexture(
  baseHex: string,
  accentHex: string,
  style: 'floral' | 'ochre' | 'quilted',
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      if (style === 'floral') {
        for (let x = 24; x < s; x += 48) {
          for (let y = 24; y < s; y += 48) {
            ctx.fillStyle = accentHex;
            ctx.beginPath();
            ctx.ellipse(x, y, 12, 6, 0.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(x + 8, y - 6, 9, 5, -0.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (style === 'quilted') {
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 2;
        const step = 32;
        for (let i = 0; i <= s; i += step) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, s);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(s, i);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 2.5;
        const step = 32;
        for (let x = 0; x <= s; x += step) {
          for (let y = 0; y <= s; y += step) {
            ctx.beginPath();
            ctx.arc(x, y, 11, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
    },
    256,
    1.5,
    1.5,
    anisotropy,
    true
  );
}

function createRugTexture(
  baseHex: string,
  accentHex: string,
  borderHex: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2;
      for (let i = 0; i < s; i += 8) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(s, i);
        ctx.stroke();
      }
      ctx.strokeStyle = borderHex;
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, s - 20, s - 20);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(18, 18, s - 36, s - 36);
    },
    128,
    1,
    1,
    anisotropy,
    true
  );
}

function createBotanicalArtTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTexture(
    (ctx, s) => {
      // Gallery mat frame
      ctx.fillStyle = '#F7F5F0';
      ctx.fillRect(0, 0, s, s);
      // Inner subtle warm sun/ochre crescent
      ctx.fillStyle = '#D99B26';
      ctx.beginPath();
      ctx.arc(s * 0.56, s * 0.44, s * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2B3B2E';
      ctx.beginPath();
      ctx.ellipse(s * 0.48, s * 0.66, s * 0.24, s * 0.1, 0, 0, Math.PI);
      ctx.fill();
      // Botanical leaf stalks
      ctx.strokeStyle = '#243528';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s * 0.44, s * 0.65);
      ctx.quadraticCurveTo(s * 0.38, s * 0.38, s * 0.52, s * 0.22);
      ctx.stroke();

      ctx.fillStyle = '#334E39';
      const leaves: Array<[number, number, number]> = [
        [0.41, 0.46, -0.6],
        [0.49, 0.38, 0.5],
        [0.44, 0.3, -0.4],
        [0.53, 0.26, 0.3],
        [0.37, 0.56, -0.7],
      ];
      for (const [lx, ly, rot] of leaves) {
        ctx.beginPath();
        ctx.ellipse(s * lx, s * ly, 16, 7, rot, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    256,
    1,
    1,
    anisotropy,
    true
  );
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const grad = ctx.createRadialGradient(128, 128, 42, 128, 128, 124);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.22)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.10)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// ---------- Material Kit ----------

interface MaterialKit {
  plasterWall: THREE.MeshStandardMaterial;
  wallCap: THREE.MeshStandardMaterial;
  baseSlab: THREE.MeshStandardMaterial;
  accentCoral: THREE.MeshStandardMaterial;
  floorLiving: THREE.MeshStandardMaterial;
  floorBedroom: THREE.MeshStandardMaterial;
  floorBath: THREE.MeshStandardMaterial;
  floorBalcony: THREE.MeshStandardMaterial;
  floorKitchen: THREE.MeshStandardMaterial;
  floorLawn: THREE.MeshStandardMaterial;
  bathWallBlue: THREE.MeshStandardMaterial;
  bathWallTerra: THREE.MeshStandardMaterial;
  bathWallSage: THREE.MeshStandardMaterial;
  kitchenBacksplash: THREE.MeshStandardMaterial;
  doorWood: THREE.MeshStandardMaterial;
  doorFrameWalnut: THREE.MeshStandardMaterial;
  woodOak: THREE.MeshStandardMaterial;
  woodCabinet: THREE.MeshStandardMaterial;
  woodWalnut: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  sofaCharcoal: THREE.MeshStandardMaterial;
  sofaCobalt: THREE.MeshStandardMaterial;
  accentOrange: THREE.MeshStandardMaterial;
  accentTerracotta: THREE.MeshStandardMaterial;
  brassGold: THREE.MeshStandardMaterial;
  marbleCream: THREE.MeshStandardMaterial;
  cushionLime: THREE.MeshStandardMaterial;
  cushionCream: THREE.MeshStandardMaterial;
  cushionBlush: THREE.MeshStandardMaterial;
  cushionTaupe: THREE.MeshStandardMaterial;
  diningGreen: THREE.MeshStandardMaterial;
  studyCrimson: THREE.MeshStandardMaterial;
  bedLinen: THREE.MeshStandardMaterial;
  duvetSage: THREE.MeshStandardMaterial;
  duvetOchre: THREE.MeshStandardMaterial;
  duvetTerra: THREE.MeshStandardMaterial;
  graniteCounter: THREE.MeshStandardMaterial;
  marbleTableBrown: THREE.MeshStandardMaterial;
  fridgeRed: THREE.MeshStandardMaterial;
  chromeMetal: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  porcelainWhite: THREE.MeshStandardMaterial;
  glassPane: THREE.MeshPhysicalMaterial;
  mirrorGlass: THREE.MeshStandardMaterial;
  lampShadeGlow: THREE.MeshStandardMaterial;
  foliageGreen: THREE.MeshStandardMaterial;
  foliageLight: THREE.MeshStandardMaterial;
  terracottaPot: THREE.MeshStandardMaterial;
  rugLiving: THREE.MeshStandardMaterial;
  rugBedRust: THREE.MeshStandardMaterial;
  rugBedTan: THREE.MeshStandardMaterial;
  botanicalArt: THREE.MeshStandardMaterial;
  redArrow: THREE.MeshStandardMaterial;
  roadAsphalt: THREE.MeshStandardMaterial;
  closetGarments: THREE.MeshStandardMaterial[];
  textures: THREE.Texture[];
  materials: THREE.Material[];
}

function buildMaterialKit(anisotropy: number, isSoftwareGl: boolean): MaterialKit {
  const livingTileTex = createCreamTileTexture('#FAF8F4', '#F4F0E9', '#E5E0D7', 3.6, anisotropy);
  const bedTileTex = createCreamTileTexture('#F9F7F2', '#F3EFE8', '#E5E0D7', 3.2, anisotropy);
  const bathFloorTex = createBathFloorTexture(anisotropy);
  const balconyTex = createTerracottaTileTexture(anisotropy);
  const bathWallBlueTex = createMosaicWallTexture('#CFE2EE', '#82ADC9', '#F3F8FC', anisotropy);
  const bathWallTerraTex = createMosaicWallTexture('#D8967A', '#F2E5D8', '#C47B5E', anisotropy);
  const bathWallSageTex = createMosaicWallTexture('#C7D8BD', '#9BB38D', '#EDF4E8', anisotropy);
  const subwayTileTex = createSubwayTileTexture(anisotropy);
  const doorTex = createWoodGrainTexture('#A15B2E', 'rgba(48, 22, 8, 0.34)', true, anisotropy);
  const cabinetTex = createWoodGrainTexture('#D49B5C', 'rgba(92, 54, 24, 0.2)', false, anisotropy);
  const graniteTex = createGraniteTexture('#4C6555', anisotropy);
  const duvetSageTex = createDuvetTexture('#6F9658', 'rgba(235, 245, 226, 0.28)', 'quilted', anisotropy);
  const duvetOchreTex = createDuvetTexture('#D4B145', 'rgba(255, 248, 220, 0.3)', 'ochre', anisotropy);
  const duvetTerraTex = createDuvetTexture('#B2453A', 'rgba(250, 232, 226, 0.25)', 'quilted', anisotropy);
  const rugLivingTex = createRugTexture('#454B54', 'rgba(255,255,255,0.1)', '#333840', anisotropy);
  const rugBedRustTex = createRugTexture('#B78B76', 'rgba(255,240,232,0.16)', '#8E6251', anisotropy);
  const rugBedTanTex = createRugTexture('#DFDAD2', 'rgba(92,76,66,0.18)', '#5D4E45', anisotropy);
  const artTex = createBotanicalArtTexture(anisotropy);

  const plasterWall = new THREE.MeshStandardMaterial({
    color: 0xf3eee2,
    roughness: 0.86,
    metalness: 0.02,
  });
  const wallCap = new THREE.MeshStandardMaterial({
    color: 0x6f6853,
    roughness: 0.68,
    metalness: 0.04,
  });
  const baseSlab = new THREE.MeshStandardMaterial({
    color: 0xf1ece0,
    roughness: 0.88,
    metalness: 0.02,
  });
  const accentCoral = new THREE.MeshStandardMaterial({
    color: 0xdc8c72,
    roughness: 0.84,
    metalness: 0.02,
  });
  const floorLiving = new THREE.MeshStandardMaterial({
    map: livingTileTex,
    roughness: 0.24,
    metalness: 0.05,
  });
  const floorBedroom = new THREE.MeshStandardMaterial({
    map: bedTileTex,
    roughness: 0.26,
    metalness: 0.04,
  });
  const floorBath = new THREE.MeshStandardMaterial({
    map: bathFloorTex,
    roughness: 0.36,
    metalness: 0.04,
  });
  const floorBalcony = new THREE.MeshStandardMaterial({
    map: balconyTex,
    roughness: 0.7,
    metalness: 0.03,
  });
  const floorKitchen = new THREE.MeshStandardMaterial({
    map: livingTileTex,
    color: 0xfbf9f5,
    roughness: 0.26,
    metalness: 0.04,
  });
  const floorLawn = new THREE.MeshStandardMaterial({
    color: 0x79a96e,
    roughness: 0.92,
    metalness: 0.0,
  });
  const bathWallBlue = new THREE.MeshStandardMaterial({
    map: bathWallBlueTex,
    roughness: 0.28,
    metalness: 0.04,
  });
  const bathWallTerra = new THREE.MeshStandardMaterial({
    map: bathWallTerraTex,
    roughness: 0.28,
    metalness: 0.04,
  });
  const bathWallSage = new THREE.MeshStandardMaterial({
    map: bathWallSageTex,
    roughness: 0.28,
    metalness: 0.04,
  });
  const kitchenBacksplash = new THREE.MeshStandardMaterial({
    map: subwayTileTex,
    roughness: 0.24,
    metalness: 0.04,
  });
  const doorWood = new THREE.MeshStandardMaterial({
    map: doorTex,
    roughness: 0.46,
    metalness: 0.05,
  });
  const doorFrameWalnut = new THREE.MeshStandardMaterial({
    color: 0x7c4622,
    roughness: 0.48,
    metalness: 0.05,
  });
  const woodOak = new THREE.MeshStandardMaterial({
    color: 0xc99357,
    roughness: 0.48,
    metalness: 0.04,
  });
  const woodCabinet = new THREE.MeshStandardMaterial({
    map: cabinetTex,
    roughness: 0.44,
    metalness: 0.05,
  });
  const woodWalnut = new THREE.MeshStandardMaterial({
    color: 0x8a5733,
    roughness: 0.46,
    metalness: 0.05,
  });
  const woodDark = new THREE.MeshStandardMaterial({
    color: 0x452d1f,
    roughness: 0.45,
    metalness: 0.06,
  });
  const sofaCharcoal = new THREE.MeshStandardMaterial({
    color: 0x4b4e54,
    roughness: 0.86,
    metalness: 0.02,
  });
  const sofaCobalt = new THREE.MeshStandardMaterial({
    color: 0x3b6682,
    roughness: 0.84,
    metalness: 0.02,
  });
  const accentOrange = new THREE.MeshStandardMaterial({
    color: 0xd4633a,
    roughness: 0.78,
    metalness: 0.02,
  });
  const accentTerracotta = new THREE.MeshStandardMaterial({
    color: 0xb0483a,
    roughness: 0.8,
    metalness: 0.02,
  });
  const brassGold = new THREE.MeshStandardMaterial({
    color: 0xc9a86a,
    roughness: 0.28,
    metalness: 0.78,
  });
  const marbleCream = new THREE.MeshStandardMaterial({
    color: 0xf4efe6,
    roughness: 0.22,
    metalness: 0.06,
  });
  const cushionLime = new THREE.MeshStandardMaterial({
    color: 0x8ca868,
    roughness: 0.82,
    metalness: 0.02,
  });
  const cushionCream = new THREE.MeshStandardMaterial({
    color: 0xf2ece1,
    roughness: 0.82,
    metalness: 0.02,
  });
  const cushionBlush = new THREE.MeshStandardMaterial({
    color: 0xdeb99d,
    roughness: 0.82,
    metalness: 0.02,
  });
  const cushionTaupe = new THREE.MeshStandardMaterial({
    color: 0xb09686,
    roughness: 0.82,
    metalness: 0.02,
  });
  const diningGreen = new THREE.MeshStandardMaterial({
    color: 0x769956,
    roughness: 0.8,
    metalness: 0.02,
  });
  const studyCrimson = new THREE.MeshStandardMaterial({
    color: 0xc89932,
    roughness: 0.72,
    metalness: 0.04,
  });
  const bedLinen = new THREE.MeshStandardMaterial({
    color: 0xfcfaf6,
    roughness: 0.84,
    metalness: 0.02,
  });
  const duvetSage = new THREE.MeshStandardMaterial({
    map: duvetSageTex,
    roughness: 0.84,
    metalness: 0.02,
  });
  const duvetOchre = new THREE.MeshStandardMaterial({
    map: duvetOchreTex,
    roughness: 0.84,
    metalness: 0.02,
  });
  const duvetTerra = new THREE.MeshStandardMaterial({
    map: duvetTerraTex,
    roughness: 0.84,
    metalness: 0.02,
  });
  const graniteCounter = new THREE.MeshStandardMaterial({
    map: graniteTex,
    roughness: 0.24,
    metalness: 0.1,
  });
  const marbleTableBrown = new THREE.MeshStandardMaterial({
    color: 0x6b5c4d,
    roughness: 0.22,
    metalness: 0.08,
  });
  const fridgeRed = new THREE.MeshStandardMaterial({
    color: 0xb2362e,
    roughness: 0.22,
    metalness: 0.3,
  });
  const chromeMetal = new THREE.MeshStandardMaterial({
    color: 0xd8dde3,
    roughness: 0.2,
    metalness: 0.86,
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x353b42,
    roughness: 0.38,
    metalness: 0.62,
  });
  const porcelainWhite = new THREE.MeshStandardMaterial({
    color: 0xfbfbfb,
    roughness: 0.2,
    metalness: 0.06,
  });
  const glassPane = new THREE.MeshPhysicalMaterial({
    color: 0xcbe4f3,
    roughness: 0.08,
    metalness: 0.04,
    transparent: true,
    opacity: 0.36,
    transmission: isSoftwareGl ? 0 : 0.35,
  });
  const mirrorGlass = new THREE.MeshStandardMaterial({
    color: 0xdde7ef,
    roughness: 0.1,
    metalness: 0.88,
  });
  const lampShadeGlow = new THREE.MeshStandardMaterial({
    color: 0xf7dca8,
    emissive: 0xffd282,
    emissiveIntensity: 0.36,
    roughness: 0.6,
  });
  const foliageGreen = new THREE.MeshStandardMaterial({
    color: 0x58913a,
    roughness: 0.72,
    metalness: 0.02,
  });
  const foliageLight = new THREE.MeshStandardMaterial({
    color: 0x7cb64b,
    roughness: 0.7,
    metalness: 0.02,
  });
  const terracottaPot = new THREE.MeshStandardMaterial({
    color: 0x9e958a,
    roughness: 0.75,
    metalness: 0.02,
  });
  const rugLiving = new THREE.MeshStandardMaterial({
    map: rugLivingTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  const rugBedRust = new THREE.MeshStandardMaterial({
    map: rugBedRustTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  const rugBedTan = new THREE.MeshStandardMaterial({
    map: rugBedTanTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  const botanicalArt = new THREE.MeshStandardMaterial({
    map: artTex,
    roughness: 0.55,
    metalness: 0.02,
  });
  const redArrow = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.4,
    metalness: 0.04,
  });
  const roadAsphalt = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.9,
    metalness: 0.04,
  });

  const closetGarmentHexes = [0x374151, 0x9ca3af, 0xb45309, 0x2f6d80, 0x8f3d38, 0xe5dfd5];
  const closetGarments = closetGarmentHexes.map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.85,
        metalness: 0.02,
      })
  );

  const textures = [
    livingTileTex,
    bedTileTex,
    bathFloorTex,
    balconyTex,
    bathWallBlueTex,
    bathWallTerraTex,
    bathWallSageTex,
    subwayTileTex,
    doorTex,
    cabinetTex,
    graniteTex,
    duvetSageTex,
    duvetOchreTex,
    duvetTerraTex,
    rugLivingTex,
    rugBedRustTex,
    rugBedTanTex,
    artTex,
  ];

  const materials: THREE.Material[] = [
    plasterWall,
    wallCap,
    baseSlab,
    accentCoral,
    floorLiving,
    floorBedroom,
    floorBath,
    floorBalcony,
    floorKitchen,
    floorLawn,
    bathWallBlue,
    bathWallTerra,
    bathWallSage,
    kitchenBacksplash,
    doorWood,
    doorFrameWalnut,
    woodOak,
    woodCabinet,
    woodWalnut,
    woodDark,
    sofaCharcoal,
    sofaCobalt,
    accentOrange,
    accentTerracotta,
    brassGold,
    marbleCream,
    cushionLime,
    cushionCream,
    cushionBlush,
    cushionTaupe,
    diningGreen,
    studyCrimson,
    bedLinen,
    duvetSage,
    duvetOchre,
    duvetTerra,
    graniteCounter,
    marbleTableBrown,
    fridgeRed,
    chromeMetal,
    darkSteel,
    porcelainWhite,
    glassPane,
    mirrorGlass,
    lampShadeGlow,
    foliageGreen,
    foliageLight,
    terracottaPot,
    rugLiving,
    rugBedRust,
    rugBedTan,
    botanicalArt,
    redArrow,
    roadAsphalt,
    ...closetGarments,
  ];

  return {
    plasterWall,
    wallCap,
    baseSlab,
    accentCoral,
    floorLiving,
    floorBedroom,
    floorBath,
    floorBalcony,
    floorKitchen,
    floorLawn,
    bathWallBlue,
    bathWallTerra,
    bathWallSage,
    kitchenBacksplash,
    doorWood,
    doorFrameWalnut,
    woodOak,
    woodCabinet,
    woodWalnut,
    woodDark,
    sofaCharcoal,
    sofaCobalt,
    accentOrange,
    accentTerracotta,
    brassGold,
    marbleCream,
    cushionLime,
    cushionCream,
    cushionBlush,
    cushionTaupe,
    diningGreen,
    studyCrimson,
    bedLinen,
    duvetSage,
    duvetOchre,
    duvetTerra,
    graniteCounter,
    marbleTableBrown,
    fridgeRed,
    chromeMetal,
    darkSteel,
    porcelainWhite,
    glassPane,
    mirrorGlass,
    lampShadeGlow,
    foliageGreen,
    foliageLight,
    terracottaPot,
    rugLiving,
    rugBedRust,
    rugBedTan,
    botanicalArt,
    redArrow,
    roadAsphalt,
    closetGarments,
    textures,
    materials,
  };
}

// ---------- Composite Multi-Part Procedural Furniture Builders ----------

function addPlantPot(
  parent: THREE.Object3D,
  kit: MaterialKit,
  x: number,
  z: number,
  scale = 1,
  withPedestal = false
) {
  const group = new THREE.Group();
  let baseY = 0;

  if (withPedestal) {
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19 * scale, 0.19 * scale, 0.03 * scale, 16),
      kit.woodWalnut
    );
    top.position.y = 0.34 * scale;
    top.castShadow = true;
    group.add(top);

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03 * scale, 0.04 * scale, 0.34 * scale, 10),
      kit.darkSteel
    );
    stem.position.y = 0.17 * scale;
    group.add(stem);
    baseY = 0.35 * scale;
  }

  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * scale, 0.11 * scale, 0.24 * scale, 14),
    kit.terracottaPot
  );
  pot.position.y = baseY + 0.12 * scale;
  pot.castShadow = true;
  group.add(pot);

  // Leaf blades radiating out realistically
  const leafAngles = [0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4];
  leafAngles.forEach((ang, i) => {
    const leafGeo = new RoundedBoxGeometry(
      0.08 * scale,
      0.24 * scale,
      0.025 * scale,
      1,
      0.01 * scale
    );
    const leaf = new THREE.Mesh(
      leafGeo,
      i % 2 === 0 ? kit.foliageGreen : kit.foliageLight
    );
    leaf.position.set(
      Math.cos(ang) * 0.08 * scale,
      baseY + (0.31 + (i % 3) * 0.04) * scale,
      Math.sin(ang) * 0.08 * scale
    );
    leaf.rotation.set(0.45, ang, 0.28);
    leaf.castShadow = true;
    group.add(leaf);
  });

  group.position.set(x, 0, z);
  parent.add(group);
}

function addDiningChair(
  parent: THREE.Object3D,
  kit: MaterialKit,
  x: number,
  z: number,
  rotY: number,
  s: number
) {
  const chair = new THREE.Group();

  // 4 Wooden legs
  for (const lx of [-0.14 * s, 0.14 * s]) {
    for (const lz of [-0.14 * s, 0.14 * s]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018 * s, 0.014 * s, 0.34 * s, 8),
        kit.woodWalnut
      );
      leg.position.set(lx, 0.17 * s, lz);
      leg.castShadow = true;
      chair.add(leg);
    }
  }

  // Upholstered green seat pad
  const seat = new THREE.Mesh(
    new RoundedBoxGeometry(0.34 * s, 0.06 * s, 0.34 * s, 2, 0.02 * s),
    kit.diningGreen
  );
  seat.position.set(0, 0.35 * s, 0);
  seat.castShadow = true;
  chair.add(seat);

  // Slatted backrest
  for (const bx of [-0.14 * s, 0.14 * s]) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.03 * s, 0.38 * s, 0.03 * s),
      kit.woodWalnut
    );
    post.position.set(bx, 0.54 * s, -0.15 * s);
    post.castShadow = true;
    chair.add(post);
  }
  const railTop = new THREE.Mesh(
    new RoundedBoxGeometry(0.32 * s, 0.08 * s, 0.03 * s, 1, 0.01 * s),
    kit.woodWalnut
  );
  railTop.position.set(0, 0.69 * s, -0.15 * s);
  railTop.castShadow = true;
  chair.add(railTop);

  const railMid = new THREE.Mesh(
    new THREE.BoxGeometry(0.26 * s, 0.05 * s, 0.025 * s),
    kit.woodWalnut
  );
  railMid.position.set(0, 0.53 * s, -0.15 * s);
  chair.add(railMid);

  chair.position.set(x, 0, z);
  chair.rotation.y = rotY;
  parent.add(chair);
}

type CardinalSide = 'top' | 'right' | 'bottom' | 'left';

const CARDINAL_SIDES: CardinalSide[] = ['top', 'right', 'bottom', 'left'];

function getWallOrientationInfo(
  backWall: CardinalSide,
  roomW: number,
  roomD: number
): { rotY: number; effW: number; effD: number } {
  switch (backWall) {
    case 'right':
      return { rotY: -Math.PI / 2, effW: roomD, effD: roomW };
    case 'bottom':
      return { rotY: Math.PI, effW: roomW, effD: roomD };
    case 'left':
      return { rotY: Math.PI / 2, effW: roomD, effD: roomW };
    default:
      return { rotY: 0, effW: roomW, effD: roomD };
  }
}

function mapLocalSideToWorld(
  backWall: CardinalSide,
  localSide: CardinalSide
): CardinalSide {
  const backIdx = CARDINAL_SIDES.indexOf(backWall);
  const localIdx = CARDINAL_SIDES.indexOf(localSide);
  return CARDINAL_SIDES[(backIdx + localIdx) % 4];
}

function pickSolidWall(
  room: BlueprintRoom,
  preferred: CardinalSide[],
  avoidWindow = true
): CardinalSide {
  for (const s of preferred) {
    if (s !== room.doorSide && (!avoidWindow || s !== room.windowSide)) {
      return s;
    }
  }
  for (const s of preferred) {
    if (s !== room.doorSide) return s;
  }
  return preferred[0];
}

function addOpenClosetCarcass(
  parent: THREE.Object3D,
  kit: MaterialKit,
  x: number,
  z: number,
  w: number,
  h: number,
  d: number,
  openFrontSign: number
) {
  const closet = new THREE.Group();
  const wallT = 0.032;

  // Back + 2 end walls + bottom floor (open top like Coohom cutaway wardrobe)
  const backPanel = new THREE.Mesh(
    new THREE.BoxGeometry(wallT, h, d),
    kit.woodCabinet
  );
  backPanel.position.set(-openFrontSign * (w / 2 - wallT / 2), h / 2, 0);
  backPanel.castShadow = true;
  backPanel.receiveShadow = true;
  closet.add(backPanel);

  for (const sSide of [-1, 1]) {
    const endPanel = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, wallT),
      kit.woodCabinet
    );
    endPanel.position.set(0, h / 2, sSide * (d / 2 - wallT / 2));
    endPanel.castShadow = true;
    closet.add(endPanel);
  }

  // Lower drawer doors & shelf divider
  const lowerH = h * 0.36;
  const lowerBox = new THREE.Mesh(
    new THREE.BoxGeometry(w - wallT, lowerH, d - wallT * 2),
    kit.woodCabinet
  );
  lowerBox.position.set(openFrontSign * (wallT * 0.4), lowerH / 2, 0);
  lowerBox.castShadow = true;
  closet.add(lowerBox);

  // Mid shelf separating hanging clothes & compartments
  const midShelf = new THREE.Mesh(
    new THREE.BoxGeometry(w - wallT, 0.025, d - wallT * 2),
    kit.woodOak
  );
  midShelf.position.set(openFrontSign * (wallT * 0.4), h * 0.78, 0);
  closet.add(midShelf);

  // Hanging rod + row of colorful folded/hung garments visible from open cutaway top!
  const rodLen = Math.max(0.4, d - 0.12);
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, rodLen, 8),
    kit.chromeMetal
  );
  rod.rotation.x = Math.PI / 2;
  rod.position.set(0, h * 0.72, 0);
  closet.add(rod);

  const count = Math.max(5, Math.min(14, Math.floor(rodLen / 0.1)));
  const stepZ = (rodLen - 0.08) / count;
  for (let i = 0; i < count; i++) {
    const gz = -rodLen / 2 + 0.06 + i * stepZ;
    const mat = kit.closetGarments[i % kit.closetGarments.length];
    const garment = new THREE.Mesh(
      new RoundedBoxGeometry(w * 0.62, h * 0.34, Math.max(0.045, stepZ * 0.72), 1, 0.012),
      mat
    );
    garment.position.set(openFrontSign * 0.01, h * 0.54, gz);
    garment.castShadow = true;
    closet.add(garment);
  }

  closet.position.set(x, 0, z);
  parent.add(closet);
}

function addBedAssembly(
  parent: THREE.Object3D,
  kit: MaterialKit,
  room: BlueprintRoom,
  roomW: number,
  roomD: number,
  isMaster: boolean,
  bedIndex: number
) {
  const headWall = pickSolidWall(room, ['top', 'right', 'left', 'bottom'], true);
  const { rotY, effW, effD } = getWallOrientationInfo(headWall, roomW, roomD);

  const fitScale = Math.min(1, (effW - 0.5) / 2.25, (effD - 0.5) / 2.45);
  if (fitScale < 0.45) return;

  const bedW = (isMaster ? 1.84 : 1.56) * fitScale;
  const bedL = (isMaster ? 2.02 : 1.9) * fitScale;
  const group = new THREE.Group();
  group.rotation.y = rotY;

  const paletteIdx = bedIndex % 3;
  const duvetMat =
    paletteIdx === 0 ? kit.duvetSage : paletteIdx === 1 ? kit.duvetOchre : kit.duvetTerra;
  const headboardMat =
    paletteIdx === 0 ? kit.diningGreen : paletteIdx === 1 ? kit.cushionTaupe : kit.woodWalnut;
  const rugMat = paletteIdx === 1 ? kit.rugBedTan : kit.rugBedRust;

  // Terracotta Coral Accent Wall + 4-Petal Geometric White Relief behind Master/Primary Bed
  if ((isMaster || paletteIdx === 0) && room.doorSide !== headWall && room.windowSide !== headWall) {
    const accentW = Math.min(effW - 0.24, bedW + 1.05);
    const accentWall = new THREE.Mesh(
      new THREE.BoxGeometry(accentW, 1.72, 0.024),
      kit.accentCoral
    );
    accentWall.position.set(0, 0.86, -effD / 2 + 0.085);
    accentWall.receiveShadow = true;
    group.add(accentWall);

    // 4-Petal White Geometric Relief Wall Art above Headboard
    const artBaseZ = -effD / 2 + 0.105;
    for (const [px, py, rot] of [
      [-0.14, 1.24, -0.35],
      [0.14, 1.24, 0.35],
      [-0.14, 1.0, 0.35],
      [0.14, 1.0, -0.35],
    ] as Array<[number, number, number]>) {
      const petal = new THREE.Mesh(
        new RoundedBoxGeometry(0.18 * fitScale, 0.16 * fitScale, 0.022, 2, 0.04 * fitScale),
        kit.porcelainWhite
      );
      petal.position.set(px * fitScale, py, artBaseZ);
      petal.rotation.z = rot;
      petal.castShadow = true;
      group.add(petal);
    }
  }

  // Woven area rug beneath bed
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(bedW + 0.92 * fitScale, 0.015, bedL + 0.56 * fitScale),
    rugMat
  );
  rug.position.set(0, 0.008, 0.18 * fitScale);
  rug.receiveShadow = true;
  group.add(rug);

  // Clean oak bed base platform
  const frame = new THREE.Mesh(
    new RoundedBoxGeometry(bedW + 0.1, 0.18, bedL + 0.1, 2, 0.025),
    kit.woodOak
  );
  frame.position.set(0, 0.11, 0);
  frame.castShadow = true;
  frame.receiveShadow = true;
  group.add(frame);

  // Upholstered Headboard
  const headboard = new THREE.Mesh(
    new RoundedBoxGeometry(bedW + 0.14, 0.82 * fitScale, 0.09, 2, 0.03),
    headboardMat
  );
  headboard.position.set(0, 0.44 * fitScale, -bedL / 2 - 0.03);
  headboard.castShadow = true;
  group.add(headboard);

  // Crisp white mattress
  const mattress = new THREE.Mesh(
    new RoundedBoxGeometry(bedW - 0.02, 0.18, bedL - 0.04, 2, 0.04),
    kit.bedLinen
  );
  mattress.position.set(0, 0.27, 0.01);
  mattress.castShadow = true;
  mattress.receiveShadow = true;
  group.add(mattress);

  // Folded crisp white top sheet cuff
  const sheetCuff = new THREE.Mesh(
    new RoundedBoxGeometry(bedW + 0.01, 0.05, 0.22 * fitScale, 2, 0.02),
    kit.bedLinen
  );
  sheetCuff.position.set(0, 0.365, -bedL * 0.07);
  sheetCuff.castShadow = true;
  group.add(sheetCuff);

  // Quilted plush duvet over lower 60% of bed
  const duvet = new THREE.Mesh(
    new RoundedBoxGeometry(bedW + 0.04, 0.075, bedL * 0.62, 2, 0.03),
    duvetMat
  );
  duvet.position.set(0, 0.365, bedL * 0.2);
  duvet.castShadow = true;
  duvet.receiveShadow = true;
  group.add(duvet);

  // 4 Layered Pillows (2 back cream + 2 angled front accent pillows)
  const pillowW = (bedW - 0.3) / 2;
  for (const side of [-1, 1]) {
    const backPillow = new THREE.Mesh(
      new RoundedBoxGeometry(pillowW, 0.1, 0.3 * fitScale, 2, 0.035),
      kit.cushionCream
    );
    backPillow.position.set(
      side * (pillowW / 2 + 0.05),
      0.43,
      -bedL / 2 + 0.22 * fitScale
    );
    backPillow.rotation.x = 0.22;
    backPillow.castShadow = true;
    group.add(backPillow);

    const frontPillow = new THREE.Mesh(
      new RoundedBoxGeometry(pillowW * 0.82, 0.09, 0.23 * fitScale, 2, 0.03),
      duvetMat
    );
    frontPillow.position.set(
      side * (pillowW / 2 + 0.05),
      0.41,
      -bedL / 2 + 0.38 * fitScale
    );
    frontPillow.rotation.x = 0.32;
    frontPillow.castShadow = true;
    group.add(frontPillow);
  }

  // Dual Honey-Oak Nightstands with Warm Glowing Lamps
  if (effW >= bedW + 0.82) {
    for (const side of [-1, 1]) {
      const nx = side * (bedW / 2 + 0.28);
      const nz = -bedL / 2 + 0.22;
      const stand = new THREE.Mesh(
        new RoundedBoxGeometry(0.36 * fitScale, 0.35 * fitScale, 0.34 * fitScale, 2, 0.02),
        kit.woodCabinet
      );
      stand.position.set(nx, 0.175 * fitScale, nz);
      stand.castShadow = true;
      stand.receiveShadow = true;
      group.add(stand);

      const lampBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04 * fitScale, 0.055 * fitScale, 0.08 * fitScale, 10),
        kit.porcelainWhite
      );
      lampBase.position.set(nx, 0.39 * fitScale, nz);
      group.add(lampBase);

      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075 * fitScale, 0.115 * fitScale, 0.14 * fitScale, 14),
        kit.lampShadeGlow
      );
      shade.position.set(nx, 0.48 * fitScale, nz);
      shade.castShadow = true;
      group.add(shade);
    }
  }

  // Tufted Bench at foot of bed when room depth gives clear walkway
  if (effD >= bedL + 1.1) {
    const bench = new THREE.Mesh(
      new RoundedBoxGeometry(bedW * 0.72, 0.24 * fitScale, 0.4 * fitScale, 2, 0.035),
      kit.cushionTaupe
    );
    bench.position.set(0, 0.17 * fitScale, bedL / 2 + 0.36 * fitScale);
    bench.castShadow = true;
    bench.receiveShadow = true;
    group.add(bench);

    const throwBlanket = new THREE.Mesh(
      new RoundedBoxGeometry(0.38 * fitScale, 0.25 * fitScale, 0.42 * fitScale, 2, 0.02),
      kit.cushionCream
    );
    throwBlanket.position.set(0.1 * fitScale, 0.175 * fitScale, bedL / 2 + 0.36 * fitScale);
    group.add(throwBlanket);
  }

  const worldLeft = mapLocalSideToWorld(headWall, 'left');
  const worldRight = mapLocalSideToWorld(headWall, 'right');
  const worldBottom = mapLocalSideToWorld(headWall, 'bottom');
  const leftClear = room.doorSide !== worldLeft && room.windowSide !== worldLeft;
  const rightClear = room.doorSide !== worldRight && room.windowSide !== worldRight;

  // Open-Top Cutaway Walk-in Wardrobe with Visible Hanging Clothes Rack!
  if (effW >= 2.55 && effD >= 2.4 && (leftClear || rightClear)) {
    const wardSide = rightClear ? 1 : -1;
    const wLen = Math.min(1.85, effD * 0.56);
    const wardX = wardSide * (effW / 2 - 0.34);
    addOpenClosetCarcass(group, kit, wardX, 0.08, 0.48, 1.56, wLen, -wardSide);
  }

  // Study desk + gold/mustard ergonomic chair when front wall corner is clear
  if ((isMaster || effW >= 3.2) && effD >= 2.8 && room.doorSide !== worldBottom) {
    const deskSign = !rightClear || leftClear ? -1 : 1;
    const deskX = deskSign * (effW / 2 - 0.56);
    const deskZ = effD / 2 - 0.44;
    const deskTop = new THREE.Mesh(
      new RoundedBoxGeometry(0.95 * fitScale, 0.04, 0.46 * fitScale, 2, 0.015),
      kit.woodCabinet
    );
    deskTop.position.set(deskX, 0.56 * fitScale, deskZ);
    deskTop.castShadow = true;
    group.add(deskTop);

    for (const lx of [-0.42 * fitScale, 0.42 * fitScale]) {
      const sidePanel = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.55 * fitScale, 0.42 * fitScale),
        kit.woodCabinet
      );
      sidePanel.position.set(deskX + lx, 0.275 * fitScale, deskZ);
      sidePanel.castShadow = true;
      group.add(sidePanel);
    }

    const laptopBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.28 * fitScale, 0.015, 0.2 * fitScale),
      kit.chromeMetal
    );
    laptopBase.position.set(deskX - 0.12, 0.59 * fitScale, deskZ);
    group.add(laptopBase);

    const laptopScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.28 * fitScale, 0.18 * fitScale, 0.015),
      kit.darkSteel
    );
    laptopScreen.position.set(deskX - 0.12, 0.68 * fitScale, deskZ + 0.09 * fitScale);
    laptopScreen.rotation.x = -0.22;
    group.add(laptopScreen);

    const cSeat = new THREE.Mesh(
      new RoundedBoxGeometry(0.38 * fitScale, 0.06, 0.36 * fitScale, 2, 0.02),
      kit.studyCrimson
    );
    cSeat.position.set(deskX, 0.36 * fitScale, deskZ - 0.32 * fitScale);
    cSeat.castShadow = true;
    group.add(cSeat);

    const cBack = new THREE.Mesh(
      new RoundedBoxGeometry(0.36 * fitScale, 0.34 * fitScale, 0.06, 2, 0.02),
      kit.studyCrimson
    );
    cBack.position.set(deskX, 0.54 * fitScale, deskZ - 0.47 * fitScale);
    cBack.castShadow = true;
    group.add(cBack);

    const cStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.34 * fitScale, 10),
      kit.darkSteel
    );
    cStem.position.set(deskX, 0.18 * fitScale, deskZ - 0.32 * fitScale);
    group.add(cStem);
  }

  parent.add(group);
}

function addLivingDiningAssembly(
  parent: THREE.Object3D,
  kit: MaterialKit,
  room: BlueprintRoom,
  roomW: number,
  roomD: number
) {
  const sofaWall = pickSolidWall(room, ['top', 'left', 'right', 'bottom'], true);
  const { rotY, effW, effD } = getWallOrientationInfo(sofaWall, roomW, roomD);

  const s = Math.min(1.04, Math.max(0.55, Math.min(effW / 4.2, effD / 3.4)));
  const livingGroup = new THREE.Group();
  livingGroup.rotation.y = rotY;

  const zoneX = -effW * 0.12;
  const zoneZ = -effD * 0.06;

  // Large Dark-Charcoal Textured Living Area Rug
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(2.35 * s, 0.015, 1.95 * s),
    kit.rugLiving
  );
  rug.position.set(zoneX, 0.008, zoneZ);
  rug.receiveShadow = true;
  livingGroup.add(rug);

  // Burnt-Orange Tufted Console Ottoman Bench at Top Edge of Living Zone
  const orangeBench = new THREE.Mesh(
    new RoundedBoxGeometry(1.16 * s, 0.34 * s, 0.42 * s, 2, 0.04 * s),
    kit.accentOrange
  );
  orangeBench.position.set(zoneX, 0.17 * s, zoneZ - 1.18 * s);
  orangeBench.castShadow = true;
  livingGroup.add(orangeBench);

  // Primary Charcoal-Slate 3-Seater Sofa (facing back toward living center)
  const sofaW = 2.05 * s;
  const sofaD = 0.72 * s;
  const sofaX = zoneX;
  const sofaZ = zoneZ + 0.76 * s;

  const sofaBase = new THREE.Mesh(
    new RoundedBoxGeometry(sofaW, 0.22 * s, sofaD, 2, 0.03 * s),
    kit.sofaCharcoal
  );
  sofaBase.position.set(sofaX, 0.14 * s, sofaZ);
  sofaBase.castShadow = true;
  sofaBase.receiveShadow = true;
  livingGroup.add(sofaBase);

  const sofaBack = new THREE.Mesh(
    new RoundedBoxGeometry(sofaW, 0.44 * s, 0.15 * s, 2, 0.04 * s),
    kit.sofaCharcoal
  );
  sofaBack.position.set(sofaX, 0.38 * s, sofaZ + sofaD / 2 - 0.075 * s);
  sofaBack.castShadow = true;
  livingGroup.add(sofaBack);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      new RoundedBoxGeometry(0.14 * s, 0.35 * s, sofaD, 2, 0.04 * s),
      kit.sofaCharcoal
    );
    arm.position.set(sofaX + side * (sofaW / 2 - 0.07 * s), 0.3 * s, sofaZ);
    arm.castShadow = true;
    livingGroup.add(arm);
  }

  for (let c = -1; c <= 1; c++) {
    const seatCushion = new THREE.Mesh(
      new RoundedBoxGeometry(0.56 * s, 0.12 * s, 0.5 * s, 2, 0.035 * s),
      kit.sofaCharcoal
    );
    seatCushion.position.set(sofaX + c * 0.58 * s, 0.29 * s, sofaZ - 0.05 * s);
    seatCushion.castShadow = true;
    livingGroup.add(seatCushion);
  }

  // Secondary Perpendicular Charcoal-Slate Loveseat Forming Clean L-Layout
  const sideSofaL = 1.62 * s;
  const sideSofaX = zoneX + 0.92 * s;
  const sideSofaZ = zoneZ - 0.18 * s;
  const sideBase = new THREE.Mesh(
    new RoundedBoxGeometry(0.68 * s, 0.22 * s, sideSofaL, 2, 0.03 * s),
    kit.sofaCharcoal
  );
  sideBase.position.set(sideSofaX, 0.14 * s, sideSofaZ);
  sideBase.castShadow = true;
  livingGroup.add(sideBase);

  const sideBack = new THREE.Mesh(
    new RoundedBoxGeometry(0.15 * s, 0.44 * s, sideSofaL, 2, 0.04 * s),
    kit.sofaCharcoal
  );
  sideBack.position.set(sideSofaX + 0.26 * s, 0.38 * s, sideSofaZ);
  sideBack.castShadow = true;
  livingGroup.add(sideBack);

  // Cream & Sage Throw Pillows
  const p1 = new THREE.Mesh(
    new RoundedBoxGeometry(0.22 * s, 0.2 * s, 0.09 * s, 2, 0.03 * s),
    kit.cushionCream
  );
  p1.position.set(sideSofaX + 0.1 * s, 0.42 * s, sideSofaZ - 0.38 * s);
  p1.rotation.set(-0.15, -Math.PI / 2, 0.1);
  livingGroup.add(p1);

  const p2 = new THREE.Mesh(
    new RoundedBoxGeometry(0.22 * s, 0.2 * s, 0.09 * s, 2, 0.03 * s),
    kit.cushionLime
  );
  p2.position.set(sofaX - 0.65 * s, 0.42 * s, sofaZ + 0.12 * s);
  p2.rotation.set(0.2, 0.35, 0.05);
  livingGroup.add(p2);

  // Dual Nested Round Marble & Brass Coffee Tables in Center of Living Rug
  for (const [tx, tz, rad, h] of [
    [zoneX - 0.05 * s, zoneZ + 0.02 * s, 0.42 * s, 0.28 * s],
    [zoneX + 0.18 * s, zoneZ - 0.2 * s, 0.28 * s, 0.35 * s],
  ]) {
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(rad + 0.015 * s, rad + 0.015 * s, 0.035 * s, 24),
      kit.brassGold
    );
    rim.position.set(tx, h, tz);
    rim.castShadow = true;
    livingGroup.add(rim);

    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(rad, rad, 0.04 * s, 24),
      kit.marbleCream
    );
    top.position.set(tx, h + 0.005 * s, tz);
    livingGroup.add(top);

    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04 * s, 0.12 * s, h, 14),
      kit.brassGold
    );
    ped.position.set(tx, h / 2, tz);
    livingGroup.add(ped);
  }

  // Terracotta Accent Armchair angled on left of rug
  const armChair = new THREE.Group();
  const acSeat = new THREE.Mesh(
    new RoundedBoxGeometry(0.56 * s, 0.24 * s, 0.56 * s, 2, 0.05 * s),
    kit.accentTerracotta
  );
  acSeat.position.y = 0.18 * s;
  acSeat.castShadow = true;
  armChair.add(acSeat);
  const acBack = new THREE.Mesh(
    new RoundedBoxGeometry(0.56 * s, 0.36 * s, 0.13 * s, 2, 0.05 * s),
    kit.accentTerracotta
  );
  acBack.position.set(0, 0.4 * s, -0.22 * s);
  acBack.castShadow = true;
  armChair.add(acBack);
  armChair.position.set(zoneX - 1.15 * s, 0, zoneZ + 0.08 * s);
  armChair.rotation.y = 1.15;
  livingGroup.add(armChair);

  // Light Oak & White TV Media Console + Flatscreen TV opposite sofa
  if (effD > 2.6) {
    const tvZ = -effD / 2 + 0.32;
    const tvUnit = new THREE.Mesh(
      new RoundedBoxGeometry(1.48 * s, 0.32 * s, 0.34 * s, 2, 0.02),
      kit.woodCabinet
    );
    tvUnit.position.set(zoneX, 0.16 * s, tvZ);
    tvUnit.castShadow = true;
    livingGroup.add(tvUnit);

    const tvWhiteDoor = new THREE.Mesh(
      new THREE.BoxGeometry(0.58 * s, 0.26 * s, 0.02),
      kit.porcelainWhite
    );
    tvWhiteDoor.position.set(zoneX + 0.36 * s, 0.16 * s, tvZ + 0.17 * s);
    livingGroup.add(tvWhiteDoor);

    const tvScreen = new THREE.Mesh(
      new RoundedBoxGeometry(1.06 * s, 0.56 * s, 0.035, 1, 0.01),
      kit.darkSteel
    );
    tvScreen.position.set(zoneX - 0.05 * s, 0.62 * s, tvZ);
    tvScreen.castShadow = true;
    livingGroup.add(tvScreen);
  }

  // Framed Botanical Art on Back Wall if solid
  if (room.doorSide !== sofaWall && room.windowSide !== sofaWall) {
    const frameOuter = new THREE.Mesh(
      new THREE.BoxGeometry(0.76 * s, 0.64 * s, 0.035),
      kit.woodDark
    );
    frameOuter.position.set(zoneX, 1.18, -effD / 2 + 0.09);
    frameOuter.castShadow = true;
    livingGroup.add(frameOuter);

    const frameCanvas = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68 * s, 0.56 * s),
      kit.botanicalArt
    );
    frameCanvas.position.set(zoneX, 1.18, -effD / 2 + 0.112);
    livingGroup.add(frameCanvas);
  }

  // Marble-Top Dining Table + Porcelain Dinnerware + Sage-Green Chairs
  if (effW >= 3.2 || effD >= 3.2) {
    const dx = effW >= effD ? effW * 0.25 : 0;
    const dz = effW >= effD ? -effD * 0.06 : effD * 0.22;
    const dtW = 0.96 * s;
    const dtD = 1.48 * s;

    const diningTop = new THREE.Mesh(
      new RoundedBoxGeometry(dtW, 0.05 * s, dtD, 2, 0.02 * s),
      kit.marbleTableBrown
    );
    diningTop.position.set(dx, 0.56 * s, dz);
    diningTop.castShadow = true;
    diningTop.receiveShadow = true;
    livingGroup.add(diningTop);

    for (const lx of [-dtW * 0.36, dtW * 0.36]) {
      for (const lz of [-dtD * 0.38, dtD * 0.38]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.026 * s, 0.018 * s, 0.54 * s, 8),
          kit.darkSteel
        );
        leg.position.set(dx + lx, 0.27 * s, dz + lz);
        leg.castShadow = true;
        livingGroup.add(leg);
      }
    }

    // Porcelain place settings along both long sides
    for (const sideX of [-dtW * 0.27, dtW * 0.27]) {
      for (const offZ of [-dtD * 0.26, dtD * 0.26]) {
        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11 * s, 0.09 * s, 0.015 * s, 14),
          kit.porcelainWhite
        );
        plate.position.set(dx + sideX, 0.595 * s, dz + offZ);
        livingGroup.add(plate);
      }
    }

    // Centerpiece ceramic vase + flowers
    const centerpiece = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08 * s, 0.06 * s, 0.1 * s, 12),
      kit.porcelainWhite
    );
    centerpiece.position.set(dx, 0.64 * s, dz);
    livingGroup.add(centerpiece);

    addDiningChair(livingGroup, kit, dx - dtW * 0.62, dz - dtD * 0.26, Math.PI / 2, s);
    addDiningChair(livingGroup, kit, dx - dtW * 0.62, dz + dtD * 0.26, Math.PI / 2, s);
    addDiningChair(livingGroup, kit, dx + dtW * 0.62, dz - dtD * 0.26, -Math.PI / 2, s);
    addDiningChair(livingGroup, kit, dx + dtW * 0.62, dz + dtD * 0.26, -Math.PI / 2, s);
    if (effD > 3.5) {
      addDiningChair(livingGroup, kit, dx, dz - dtD * 0.62, 0, s);
      addDiningChair(livingGroup, kit, dx, dz + dtD * 0.62, Math.PI, s);
    }
  }

  addPlantPot(livingGroup, kit, effW * 0.37, -effD * 0.34, 0.92 * s, true);
  parent.add(livingGroup);
}

function addKitchenAssembly(
  parent: THREE.Object3D,
  kit: MaterialKit,
  room: BlueprintRoom,
  roomW: number,
  roomD: number
) {
  const backWall = pickSolidWall(room, ['top', 'left', 'right', 'bottom'], true);
  const { rotY, effW, effD } = getWallOrientationInfo(backWall, roomW, roomD);

  const s = Math.min(1, Math.max(0.55, Math.min(effW / 2.6, effD / 2.4)));
  const group = new THREE.Group();
  group.rotation.y = rotY;

  const cDepth = 0.56 * s;
  const cHeight = 0.68 * s;
  const backZ = -effD / 2 + cDepth / 2 + 0.11;

  // Subway Tile Backsplash Strip behind countertop along solid back wall
  if (room.windowSide !== backWall && room.doorSide !== backWall) {
    const splash = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(0.8, effW - 0.28), 0.56),
      kit.kitchenBacksplash
    );
    splash.position.set(0, cHeight + 0.28, -effD / 2 + 0.088);
    splash.receiveShadow = true;
    group.add(splash);
  }

  // Back wall base cabinets with honey-oak grain + dark sage-green stone top
  const backCabinet = new THREE.Mesh(
    new RoundedBoxGeometry(effW - 0.28, cHeight, cDepth, 1, 0.012),
    kit.woodCabinet
  );
  backCabinet.position.set(0, cHeight / 2, backZ);
  backCabinet.castShadow = true;
  backCabinet.receiveShadow = true;
  group.add(backCabinet);

  const numDoors = Math.max(3, Math.floor((effW - 0.32) / 0.42));
  const doorStep = (effW - 0.32) / numDoors;
  for (let i = 1; i < numDoors; i++) {
    const dx = -(effW - 0.32) / 2 + i * doorStep;
    const groove = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, cHeight - 0.08, 0.015),
      kit.woodDark
    );
    groove.position.set(dx, cHeight / 2, backZ + cDepth / 2 + 0.005);
    group.add(groove);
  }
  for (let i = 0; i < numDoors; i++) {
    const hx = -(effW - 0.32) / 2 + (i + 0.5) * doorStep;
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.09 * s, 0.018, 0.022),
      kit.chromeMetal
    );
    handle.position.set(hx, cHeight - 0.1, backZ + cDepth / 2 + 0.012);
    group.add(handle);
  }

  const backTop = new THREE.Mesh(
    new RoundedBoxGeometry(effW - 0.26, 0.05, cDepth + 0.04, 1, 0.01),
    kit.graniteCounter
  );
  backTop.position.set(0, cHeight + 0.025, backZ);
  backTop.castShadow = true;
  backTop.receiveShadow = true;
  group.add(backTop);

  // Side L-counter placed along a wall clear of doors
  const worldLeft = mapLocalSideToWorld(backWall, 'left');
  const worldRight = mapLocalSideToWorld(backWall, 'right');
  const leftClear = room.doorSide !== worldLeft;
  const rightClear = room.doorSide !== worldRight;
  const lCounterSign = rightClear ? 1 : leftClear ? -1 : -1;

  const sideLen = Math.max(0.85, effD - cDepth - 0.46);
  const sideX = lCounterSign * (effW / 2 - cDepth / 2 - 0.11);
  if (leftClear || rightClear) {
    const sideCab = new THREE.Mesh(
      new RoundedBoxGeometry(cDepth, cHeight, sideLen, 1, 0.012),
      kit.woodCabinet
    );
    sideCab.position.set(sideX, cHeight / 2, cDepth / 2);
    sideCab.castShadow = true;
    group.add(sideCab);

    const sideTop = new THREE.Mesh(
      new RoundedBoxGeometry(cDepth + 0.04, 0.05, sideLen, 1, 0.01),
      kit.graniteCounter
    );
    sideTop.position.set(sideX, cHeight + 0.025, cDepth / 2);
    group.add(sideTop);

    // Compact Espresso / Microwave countertop appliance on side counter
    const mw = new THREE.Mesh(
      new RoundedBoxGeometry(0.28 * s, 0.22 * s, 0.36 * s, 1, 0.015),
      kit.porcelainWhite
    );
    mw.position.set(sideX, cHeight + 0.15 * s, cDepth * 0.5);
    mw.castShadow = true;
    group.add(mw);
  }

  // Stainless-Steel Sink + Gooseneck Faucet
  const sinkX = effW * 0.18;
  const sinkRim = new THREE.Mesh(
    new RoundedBoxGeometry(0.54 * s, 0.025, 0.38 * s, 1, 0.008),
    kit.chromeMetal
  );
  sinkRim.position.set(sinkX, cHeight + 0.055, backZ);
  group.add(sinkRim);

  const sinkBasin = new THREE.Mesh(
    new THREE.BoxGeometry(0.32 * s, 0.018, 0.28 * s),
    kit.darkSteel
  );
  sinkBasin.position.set(sinkX - 0.07 * s, cHeight + 0.064, backZ);
  group.add(sinkBasin);

  const faucetPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014 * s, 0.016 * s, 0.14 * s, 10),
    kit.chromeMetal
  );
  faucetPost.position.set(sinkX, cHeight + 0.12 * s, backZ - 0.15 * s);
  group.add(faucetPost);

  const faucetSpout = new THREE.Mesh(
    new THREE.TorusGeometry(0.05 * s, 0.012 * s, 8, 12, Math.PI),
    kit.chromeMetal
  );
  faucetSpout.rotation.y = Math.PI / 2;
  faucetSpout.position.set(sinkX, cHeight + 0.19 * s, backZ - 0.1 * s);
  group.add(faucetSpout);

  // 4-Burner Glass Hob + Kettle
  const hobX = -effW * 0.14;
  const hob = new THREE.Mesh(
    new RoundedBoxGeometry(0.52 * s, 0.03, 0.42 * s, 1, 0.008),
    kit.darkSteel
  );
  hob.position.set(hobX, cHeight + 0.055, backZ);
  group.add(hob);

  for (const bx of [-0.12 * s, 0.12 * s]) {
    for (const bz of [-0.09 * s, 0.09 * s]) {
      const burner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05 * s, 0.05 * s, 0.02, 12),
        kit.chromeMetal
      );
      burner.position.set(hobX + bx, cHeight + 0.072, backZ + bz);
      group.add(burner);
    }
  }

  // Wall-Mounted Upper Kitchen Cabinets + Chimney Hood
  const upperY = 1.44;
  const upperZ = -effD / 2 + 0.24;
  const hoodFlue = new THREE.Mesh(
    new THREE.BoxGeometry(0.24 * s, 0.42, 0.22 * s),
    kit.chromeMetal
  );
  hoodFlue.position.set(hobX, upperY + 0.14, upperZ);
  hoodFlue.castShadow = true;
  group.add(hoodFlue);

  const hoodCanopy = new THREE.Mesh(
    new RoundedBoxGeometry(0.56 * s, 0.07, 0.36 * s, 1, 0.01),
    kit.darkSteel
  );
  hoodCanopy.position.set(hobX, upperY - 0.08, upperZ + 0.05);
  hoodCanopy.castShadow = true;
  group.add(hoodCanopy);

  if (effW > 1.8 && room.windowSide !== backWall) {
    const rightCabW = Math.max(0.55, effW * 0.42);
    const upperRight = new THREE.Mesh(
      new RoundedBoxGeometry(rightCabW, 0.42, 0.28 * s, 1, 0.012),
      kit.woodCabinet
    );
    upperRight.position.set(effW / 2 - rightCabW / 2 - 0.16, upperY, upperZ);
    upperRight.castShadow = true;
    group.add(upperRight);

    const upperLeftW = Math.max(0.4, effW * 0.22);
    if (hobX - 0.34 * s - (-effW / 2 + 0.14) >= 0.38) {
      const upperLeft = new THREE.Mesh(
        new RoundedBoxGeometry(upperLeftW, 0.42, 0.28 * s, 1, 0.012),
        kit.woodCabinet
      );
      upperLeft.position.set(-effW / 2 + upperLeftW / 2 + 0.14, upperY, upperZ);
      upperLeft.castShadow = true;
      group.add(upperLeft);
    }
  }

  // Glossy Two-Door Crimson Refrigerator opposite L-counter
  if (effW > 1.7) {
    const fridgeSign = -lCounterSign;
    const fridgeX = fridgeSign * (effW / 2 - 0.4 * s);
    const fridgeZ = effD * 0.18;
    const fridge = new THREE.Mesh(
      new RoundedBoxGeometry(0.56 * s, 1.36 * s, 0.56 * s, 2, 0.03),
      kit.fridgeRed
    );
    fridge.position.set(fridgeX, 0.68 * s, fridgeZ);
    fridge.castShadow = true;
    group.add(fridge);

    const faceDir = -fridgeSign;
    const fDivider = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.018, 0.56 * s),
      kit.darkSteel
    );
    fDivider.position.set(fridgeX + faceDir * 0.275 * s, 0.88 * s, fridgeZ);
    group.add(fDivider);

    const handleTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.24 * s, 0.025),
      kit.chromeMetal
    );
    handleTop.position.set(fridgeX + faceDir * 0.295 * s, 1.06 * s, fridgeZ + 0.14 * s);
    group.add(handleTop);

    const handleBot = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.36 * s, 0.025),
      kit.chromeMetal
    );
    handleBot.position.set(fridgeX + faceDir * 0.295 * s, 0.64 * s, fridgeZ + 0.14 * s);
    group.add(handleBot);
  }

  parent.add(group);
}

function addBathAssembly(
  parent: THREE.Object3D,
  kit: MaterialKit,
  room: BlueprintRoom,
  roomW: number,
  roomD: number,
  bathIndex: number
) {
  const vanityWall = pickSolidWall(room, ['top', 'right', 'left', 'bottom'], true);
  const { rotY, effW, effD } = getWallOrientationInfo(vanityWall, roomW, roomD);

  const s = Math.min(1, Math.max(0.55, Math.min(effW / 1.8, effD / 2.2)));
  const group = new THREE.Group();
  group.rotation.y = rotY;

  const worldTop = mapLocalSideToWorld(vanityWall, 'top');
  const worldLeft = mapLocalSideToWorld(vanityWall, 'left');
  const worldRight = mapLocalSideToWorld(vanityWall, 'right');

  // Cycle across sky-blue, terracotta, and sage patterned ceramic mosaic wall tiles
  const tileMats = [kit.bathWallBlue, kit.bathWallTerra, kit.bathWallSage];
  const tileMat = tileMats[bathIndex % tileMats.length];
  const tileH = 1.72;
  const tileInset = 0.075;
  if (room.doorSide !== worldTop && room.windowSide !== worldTop) {
    const backTile = new THREE.Mesh(
      new THREE.PlaneGeometry(effW - 0.14, tileH),
      tileMat
    );
    backTile.position.set(0, tileH / 2, -effD / 2 + tileInset);
    backTile.receiveShadow = true;
    group.add(backTile);
  }
  if (room.doorSide !== worldLeft && room.windowSide !== worldLeft) {
    const leftTile = new THREE.Mesh(
      new THREE.PlaneGeometry(effD - 0.14, tileH),
      tileMat
    );
    leftTile.rotation.y = Math.PI / 2;
    leftTile.position.set(-effW / 2 + tileInset, tileH / 2, 0);
    leftTile.receiveShadow = true;
    group.add(leftTile);
  }
  if (room.doorSide !== worldRight && room.windowSide !== worldRight) {
    const rightTile = new THREE.Mesh(
      new THREE.PlaneGeometry(effD - 0.14, tileH),
      tileMat
    );
    rightTile.rotation.y = -Math.PI / 2;
    rightTile.position.set(effW / 2 - tileInset, tileH / 2, 0);
    rightTile.receiveShadow = true;
    group.add(rightTile);
  }

  // Floating Oak Vanity + Porcelain Basin + Chrome Faucet + Wall Mirror
  const vx = -effW * 0.16;
  const vz = -effD / 2 + 0.28 * s;

  const vanity = new THREE.Mesh(
    new RoundedBoxGeometry(0.64 * s, 0.42 * s, 0.4 * s, 2, 0.015),
    kit.woodCabinet
  );
  vanity.position.set(vx, 0.34 * s, vz);
  vanity.castShadow = true;
  group.add(vanity);

  const counterTop = new THREE.Mesh(
    new RoundedBoxGeometry(0.66 * s, 0.04, 0.42 * s, 1, 0.01),
    kit.porcelainWhite
  );
  counterTop.position.set(vx, 0.57 * s, vz);
  group.add(counterTop);

  const basin = new THREE.Mesh(
    new RoundedBoxGeometry(0.38 * s, 0.11 * s, 0.28 * s, 2, 0.04 * s),
    kit.porcelainWhite
  );
  basin.position.set(vx, 0.64 * s, vz);
  basin.castShadow = true;
  group.add(basin);

  const tap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012 * s, 0.015 * s, 0.1 * s, 10),
    kit.chromeMetal
  );
  tap.position.set(vx, 0.67 * s, vz - 0.14 * s);
  group.add(tap);

  if (room.windowSide !== worldTop && room.doorSide !== worldTop) {
    const mirrorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.58 * s, 0.56 * s, 0.025),
      kit.chromeMetal
    );
    mirrorFrame.position.set(vx, 1.12 * s, -effD / 2 + 0.095);
    group.add(mirrorFrame);

    const mirrorPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52 * s, 0.5 * s),
      kit.mirrorGlass
    );
    mirrorPanel.position.set(vx, 1.12 * s, -effD / 2 + 0.11);
    group.add(mirrorPanel);
  }

  // Sculpted Porcelain WC
  const wx = effW * 0.22;
  const wz = -effD / 2 + 0.22 * s;
  const tank = new THREE.Mesh(
    new RoundedBoxGeometry(0.36 * s, 0.56 * s, 0.18 * s, 2, 0.03 * s),
    kit.porcelainWhite
  );
  tank.position.set(wx, 0.34 * s, wz);
  tank.castShadow = true;
  group.add(tank);

  const flushBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022 * s, 0.022 * s, 0.015, 10),
    kit.chromeMetal
  );
  flushBtn.position.set(wx, 0.63 * s, wz);
  group.add(flushBtn);

  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * s, 0.12 * s, 0.32 * s, 16),
    kit.porcelainWhite
  );
  bowl.position.set(wx, 0.16 * s, wz + 0.22 * s);
  bowl.castShadow = true;
  group.add(bowl);

  const seatLid = new THREE.Mesh(
    new RoundedBoxGeometry(0.32 * s, 0.035, 0.34 * s, 2, 0.015),
    kit.porcelainWhite
  );
  seatLid.position.set(wx, 0.33 * s, wz + 0.22 * s);
  group.add(seatLid);

  // Frameless Glass Shower Enclosure + Rain Showerhead
  if (effD >= 1.5) {
    const gx = -effW * 0.06;
    const gz = effD * 0.12;
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(effW * 0.62, 1.48 * s, 0.025),
      kit.glassPane
    );
    glass.position.set(gx, 0.74 * s, gz);
    group.add(glass);

    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(effW * 0.62, 0.035, 0.035),
      kit.chromeMetal
    );
    rail.position.set(gx, 1.48 * s, gz);
    group.add(rail);

    const showerArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.22 * s, 0.02, 0.02),
      kit.chromeMetal
    );
    showerArm.position.set(-effW / 2 + 0.2 * s, 1.44 * s, effD * 0.28);
    group.add(showerArm);

    const showerHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09 * s, 0.09 * s, 0.02, 14),
      kit.chromeMetal
    );
    showerHead.position.set(-effW / 2 + 0.3 * s, 1.42 * s, effD * 0.28);
    group.add(showerHead);
  }

  parent.add(group);
}

function addBalconyAssembly(
  parent: THREE.Object3D,
  kit: MaterialKit,
  roomW: number,
  roomD: number,
  exposedSides: Set<CardinalSide>
) {
  const group = new THREE.Group();
  const s = Math.min(1, Math.max(0.6, Math.min(roomW / 3.0, roomD / 1.4)));
  const railH = 0.86;

  const railEdges: CardinalSide[] =
    exposedSides.size > 0 ? Array.from(exposedSides) : ['bottom'];

  for (const edge of railEdges) {
    const horiz = edge === 'top' || edge === 'bottom';
    const edgeLen = horiz ? roomW : roomD;
    const glassLen = Math.max(0.3, edgeLen - 0.16);
    const topLen = Math.max(0.36, edgeLen - 0.08);
    const rx =
      edge === 'left'
        ? -roomW / 2 + 0.07
        : edge === 'right'
          ? roomW / 2 - 0.07
          : 0;
    const rz =
      edge === 'top'
        ? -roomD / 2 + 0.07
        : edge === 'bottom'
          ? roomD / 2 - 0.07
          : 0;

    const glassRail = new THREE.Mesh(
      new THREE.BoxGeometry(
        horiz ? glassLen : 0.028,
        railH * 0.84,
        horiz ? 0.028 : glassLen
      ),
      kit.glassPane
    );
    glassRail.position.set(rx, railH * 0.43, rz);
    group.add(glassRail);

    const topRail = new THREE.Mesh(
      new THREE.BoxGeometry(
        horiz ? topLen : 0.058,
        0.045,
        horiz ? 0.058 : topLen
      ),
      kit.darkSteel
    );
    topRail.position.set(rx, railH, rz);
    topRail.castShadow = true;
    group.add(topRail);

    const postCount = Math.max(2, Math.floor(edgeLen / 0.9));
    for (let i = 0; i <= postCount; i++) {
      const span = -glassLen / 2 + (i / postCount) * glassLen;
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(
          horiz ? 0.035 : 0.04,
          railH,
          horiz ? 0.04 : 0.035
        ),
        kit.darkSteel
      );
      post.position.set(horiz ? span : rx, railH / 2, horiz ? rz : span);
      post.castShadow = true;
      group.add(post);
    }
  }

  const primaryEdge: CardinalSide = exposedSides.has('bottom')
    ? 'bottom'
    : exposedSides.has('top')
      ? 'top'
      : exposedSides.has('right')
        ? 'right'
        : exposedSides.has('left')
          ? 'left'
          : 'bottom';
  const loungeYaw =
    primaryEdge === 'top'
      ? Math.PI
      : primaryEdge === 'right'
        ? Math.PI / 2
        : primaryEdge === 'left'
          ? -Math.PI / 2
          : 0;

  const isHorizontalDeck = primaryEdge === 'top' || primaryEdge === 'bottom';
  const deckSpan = isHorizontalDeck ? roomW : roomD;

  // Two Terracotta-Cushioned Rattan Lounge Armchairs + Natural Wood Round Coffee Table
  if (deckSpan > 1.6) {
    for (const side of [-1, 1]) {
      const lounge = new THREE.Group();
      const shell = new THREE.Mesh(
        new RoundedBoxGeometry(0.54 * s, 0.36 * s, 0.54 * s, 2, 0.09 * s),
        kit.cushionBlush
      );
      shell.position.y = 0.2 * s;
      shell.castShadow = true;
      lounge.add(shell);

      const seatCushion = new THREE.Mesh(
        new RoundedBoxGeometry(0.46 * s, 0.1 * s, 0.46 * s, 2, 0.04 * s),
        kit.accentOrange
      );
      seatCushion.position.y = 0.38 * s;
      seatCushion.castShadow = true;
      lounge.add(seatCushion);

      const back = new THREE.Mesh(
        new RoundedBoxGeometry(0.52 * s, 0.4 * s, 0.12 * s, 2, 0.06 * s),
        kit.cushionBlush
      );
      back.position.set(0, 0.48 * s, -0.2 * s);
      back.castShadow = true;
      lounge.add(back);

      const pillow = new THREE.Mesh(
        new RoundedBoxGeometry(0.28 * s, 0.2 * s, 0.09 * s, 2, 0.03 * s),
        kit.cushionCream
      );
      pillow.position.set(0, 0.49 * s, -0.08 * s);
      pillow.rotation.x = -0.2;
      lounge.add(pillow);

      if (isHorizontalDeck) {
        lounge.position.set(side * 0.62 * s, 0, 0.02);
      } else {
        lounge.position.set(0.02, 0, side * 0.62 * s);
      }
      lounge.rotation.y = loungeYaw + side * -0.45;
      group.add(lounge);
    }

    // Small Round Natural Wood Coffee Table in Center
    const bTableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26 * s, 0.26 * s, 0.04 * s, 18),
      kit.woodOak
    );
    bTableTop.position.set(0, 0.32 * s, 0.06);
    bTableTop.castShadow = true;
    group.add(bTableTop);

    const bTableLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05 * s, 0.1 * s, 0.3 * s, 12),
      kit.woodWalnut
    );
    bTableLeg.position.set(0, 0.15 * s, 0.06);
    group.add(bTableLeg);

    const trayBowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08 * s, 0.05 * s, 0.04 * s, 12),
      kit.porcelainWhite
    );
    trayBowl.position.set(0, 0.36 * s, 0.06);
    group.add(trayBowl);
  }

  // Lush potted tropical balcony plants at corners
  addPlantPot(group, kit, -roomW * 0.4, roomD * 0.14, 1.05 * s, false);
  if (deckSpan > 2.4) {
    addPlantPot(group, kit, roomW * 0.4, roomD * 0.12, 0.92 * s, false);
  }
  parent.add(group);
}

function addUtilityOrStudyAssembly(
  parent: THREE.Object3D,
  kit: MaterialKit,
  room: BlueprintRoom,
  roomW: number,
  roomD: number
) {
  const group = new THREE.Group();
  const s = Math.min(1, Math.max(0.55, Math.min(roomW / 2.2, roomD / 2.0)));

  if (room.fixtureType === 'study' || room.fixtureType === 'home_theater') {
    const desk = new THREE.Mesh(
      new RoundedBoxGeometry(Math.min(1.5, roomW * 0.65), 0.56 * s, 0.55 * s, 2, 0.02),
      kit.woodWalnut
    );
    desk.position.set(0, 0.28 * s, -roomD * 0.18);
    desk.castShadow = true;
    group.add(desk);

    const chairSeat = new THREE.Mesh(
      new RoundedBoxGeometry(0.42 * s, 0.08 * s, 0.42 * s, 2, 0.02),
      kit.studyCrimson
    );
    chairSeat.position.set(0, 0.36 * s, roomD * 0.16);
    chairSeat.castShadow = true;
    group.add(chairSeat);

    const chairBack = new THREE.Mesh(
      new RoundedBoxGeometry(0.4 * s, 0.38 * s, 0.07 * s, 2, 0.02),
      kit.studyCrimson
    );
    chairBack.position.set(0, 0.56 * s, roomD * 0.16 + 0.18 * s);
    group.add(chairBack);

    const monitor = new THREE.Mesh(
      new RoundedBoxGeometry(0.68 * s, 0.4 * s, 0.04, 1, 0.01),
      kit.darkSteel
    );
    monitor.position.set(0, 0.78 * s, -roomD * 0.22);
    group.add(monitor);
  } else if (room.category === 'utility') {
    const washer = new THREE.Mesh(
      new RoundedBoxGeometry(0.58 * s, 0.72 * s, 0.56 * s, 2, 0.025),
      kit.porcelainWhite
    );
    washer.position.set(-roomW * 0.18, 0.36 * s, -roomD * 0.12);
    washer.castShadow = true;
    group.add(washer);

    const drumRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18 * s, 0.18 * s, 0.045, 18),
      kit.chromeMetal
    );
    drumRing.rotation.x = Math.PI / 2;
    drumRing.position.set(-roomW * 0.18, 0.34 * s, -roomD * 0.12 + 0.275 * s);
    group.add(drumRing);

    const drumGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14 * s, 0.14 * s, 0.05, 18),
      kit.darkSteel
    );
    drumGlass.rotation.x = Math.PI / 2;
    drumGlass.position.set(-roomW * 0.18, 0.34 * s, -roomD * 0.12 + 0.28 * s);
    group.add(drumGlass);

    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.03, 12),
      kit.chromeMetal
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set(-roomW * 0.18 + 0.15 * s, 0.62 * s, -roomD * 0.12 + 0.275 * s);
    group.add(dial);
  } else if (room.fixtureType === 'foyer') {
    const consoleTable = new THREE.Mesh(
      new RoundedBoxGeometry(Math.min(1.05, roomW * 0.55), 0.55 * s, 0.3 * s, 2, 0.02),
      kit.woodWalnut
    );
    consoleTable.position.set(0, 0.275 * s, -roomD * 0.22);
    consoleTable.castShadow = true;
    group.add(consoleTable);

    // Crisp architectural red entry arrow indicator on foyer threshold
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(-0.22, -0.07);
    arrowShape.lineTo(0.06, -0.07);
    arrowShape.lineTo(0.06, -0.16);
    arrowShape.lineTo(0.24, 0);
    arrowShape.lineTo(0.06, 0.16);
    arrowShape.lineTo(0.06, 0.07);
    arrowShape.lineTo(-0.22, 0.07);
    arrowShape.closePath();

    const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, {
      depth: 0.025,
      bevelEnabled: false,
    });
    arrowGeo.rotateX(-Math.PI / 2);
    const arrowMesh = new THREE.Mesh(arrowGeo, kit.redArrow);
    arrowMesh.position.set(0, 0.015, roomD * 0.18);
    arrowMesh.rotation.y = -Math.PI / 2;
    group.add(arrowMesh);
  }

  parent.add(group);
}

// ---------- Wall, Door Frame & Sliding Window Builder ----------

function addWallSegment(
  parent: THREE.Object3D,
  kit: MaterialKit,
  x: number,
  z: number,
  length: number,
  thickness: number,
  height: number,
  horizontal: boolean,
  openingType: 'none' | 'door' | 'window' | 'sliding_glass',
  isMainEntry = false
) {
  const buildWallBox = (
    cx: number,
    cz: number,
    segLen: number,
    h: number,
    yCenter: number
  ) => {
    const w = horizontal ? segLen : thickness;
    const d = horizontal ? thickness : segLen;
    const wallMesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      kit.plasterWall
    );
    wallMesh.position.set(cx, yCenter, cz);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    parent.add(wallMesh);

    if (yCenter + h / 2 >= height - 0.05) {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.016, 0.044, d + 0.016),
        kit.wallCap
      );
      cap.position.set(cx, height + 0.022, cz);
      parent.add(cap);
    }
  };

  if (openingType === 'none' || length < 1.05) {
    buildWallBox(x, z, length, height, height / 2);
    return;
  }

  if (openingType === 'door') {
    const doorW = Math.min(0.88, length * 0.45);
    const sideLen = (length - doorW) / 2;
    const offset = sideLen / 2 + doorW / 2;
    const doorH = height * 0.92;

    if (sideLen > 0.05) {
      buildWallBox(
        horizontal ? x - offset : x,
        horizontal ? z : z - offset,
        sideLen,
        height,
        height / 2
      );
      buildWallBox(
        horizontal ? x + offset : x,
        horizontal ? z : z + offset,
        sideLen,
        height,
        height / 2
      );
    }

    // Walnut door jambs on left/right of opening
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(
          horizontal ? 0.045 : thickness + 0.025,
          doorH,
          horizontal ? thickness + 0.025 : 0.045
        ),
        kit.doorFrameWalnut
      );
      jamb.position.set(
        horizontal ? x + side * (doorW / 2 - 0.02) : x,
        doorH / 2,
        horizontal ? z : z + side * (doorW / 2 - 0.02)
      );
      jamb.castShadow = true;
      parent.add(jamb);
    }

    // Main entry floor red arrow if exterior foyer entry
    if (isMainEntry) {
      const arrowShape = new THREE.Shape();
      arrowShape.moveTo(-0.2, -0.06);
      arrowShape.lineTo(0.05, -0.06);
      arrowShape.lineTo(0.05, -0.14);
      arrowShape.lineTo(0.22, 0);
      arrowShape.lineTo(0.05, 0.14);
      arrowShape.lineTo(0.05, 0.06);
      arrowShape.lineTo(-0.2, 0.06);
      arrowShape.closePath();

      const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, {
        depth: 0.02,
        bevelEnabled: false,
      });
      arrowGeo.rotateX(-Math.PI / 2);
      const arrow = new THREE.Mesh(arrowGeo, kit.redArrow);
      arrow.rotation.y = horizontal ? -Math.PI / 2 : 0;
      arrow.position.set(
        horizontal ? x : x - 0.25,
        0.015,
        horizontal ? z - 0.22 : z
      );
      parent.add(arrow);
    }

    // Paneled wooden door leaf + metallic lever handle swung open
    const doorPivot = new THREE.Group();
    const hingeX = horizontal ? x - doorW / 2 + 0.04 : x;
    const hingeZ = horizontal ? z : z - doorW / 2 + 0.04;
    doorPivot.position.set(hingeX, 0, hingeZ);

    const leafLen = doorW - 0.06;
    const doorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(leafLen, doorH - 0.03, 0.048),
      kit.doorWood
    );
    doorPanel.position.set(leafLen / 2, (doorH - 0.03) / 2, 0);
    doorPanel.castShadow = true;
    doorPivot.add(doorPanel);

    for (const faceZ of [-0.034, 0.034]) {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.02, 0.02),
        kit.chromeMetal
      );
      handle.position.set(leafLen - 0.11, doorH * 0.46, faceZ);
      doorPivot.add(handle);
    }

    doorPivot.rotation.y = horizontal ? -Math.PI * 0.34 : Math.PI * 0.28;
    parent.add(doorPivot);
    return;
  }

  if (openingType === 'sliding_glass') {
    const winW = Math.min(length * 0.78, Math.max(1.2, length - 0.36));
    const sideLen = (length - winW) / 2;
    const offset = sideLen / 2 + winW / 2;
    const glassH = height * 0.88;

    if (sideLen > 0.05) {
      buildWallBox(
        horizontal ? x - offset : x,
        horizontal ? z : z - offset,
        sideLen,
        height,
        height / 2
      );
      buildWallBox(
        horizontal ? x + offset : x,
        horizontal ? z : z + offset,
        sideLen,
        height,
        height / 2
      );
    }

    const frameW = horizontal ? winW : thickness * 0.55;
    const frameD = horizontal ? thickness * 0.55 : winW;
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(frameW, glassH, frameD),
      kit.glassPane
    );
    glass.position.set(x, glassH / 2, z);
    parent.add(glass);

    for (const railY of [0.02, glassH + 0.02]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(
          horizontal ? winW + 0.02 : thickness * 0.78,
          0.04,
          horizontal ? thickness * 0.78 : winW + 0.02
        ),
        kit.darkSteel
      );
      rail.position.set(x, railY, z);
      parent.add(rail);
    }

    const panelCount = winW > 2.2 ? 3 : 2;
    for (let m = 1; m < panelCount; m++) {
      const off = -winW / 2 + (m / panelCount) * winW;
      const mullion = new THREE.Mesh(
        new THREE.BoxGeometry(
          horizontal ? 0.035 : thickness * 0.72,
          glassH,
          horizontal ? thickness * 0.72 : 0.035
        ),
        kit.darkSteel
      );
      mullion.position.set(
        horizontal ? x + off : x,
        glassH / 2,
        horizontal ? z : z + off
      );
      parent.add(mullion);
    }
    return;
  }

  // Sliding Multi-Pane Window Cutout
  const winW = Math.min(length * 0.58, 2.2);
  const sideLen = (length - winW) / 2;
  const offset = sideLen / 2 + winW / 2;
  const sillH = height * 0.3;
  const paneH = height * 0.56;

  if (sideLen > 0.05) {
    buildWallBox(
      horizontal ? x - offset : x,
      horizontal ? z : z - offset,
      sideLen,
      height,
      height / 2
    );
    buildWallBox(
      horizontal ? x + offset : x,
      horizontal ? z : z + offset,
      sideLen,
      height,
      height / 2
    );
  }

  // Low sill wall beneath window
  buildWallBox(x, z, winW, sillH, sillH / 2);

  // Window Sill Ledge + Top Frame Rail
  const frameW = horizontal ? winW : thickness * 0.6;
  const frameD = horizontal ? thickness * 0.6 : winW;
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(frameW, paneH, frameD),
    kit.glassPane
  );
  glass.position.set(x, sillH + paneH / 2, z);
  parent.add(glass);

  const sillTrim = new THREE.Mesh(
    new THREE.BoxGeometry(
      horizontal ? winW + 0.04 : thickness + 0.04,
      0.04,
      horizontal ? thickness + 0.04 : winW + 0.04
    ),
    kit.darkSteel
  );
  sillTrim.position.set(x, sillH + 0.02, z);
  parent.add(sillTrim);

  const topFrame = new THREE.Mesh(
    new THREE.BoxGeometry(
      horizontal ? winW + 0.02 : thickness * 0.8,
      0.04,
      horizontal ? thickness * 0.8 : winW + 0.02
    ),
    kit.darkSteel
  );
  topFrame.position.set(x, sillH + paneH + 0.02, z);
  parent.add(topFrame);

  // Center vertical sliding mullion
  const mullion = new THREE.Mesh(
    new THREE.BoxGeometry(
      horizontal ? 0.035 : thickness * 0.72,
      paneH,
      horizontal ? thickness * 0.72 : 0.035
    ),
    kit.darkSteel
  );
  mullion.position.set(x, sillH + paneH / 2, z);
  parent.add(mullion);
}

// ---------- Main Architectural Scene Builder ----------

export interface RoomRuntimeEntry {
  room: BlueprintRoom;
  center: THREE.Vector3;
  size: THREE.Vector3;
  highlightFill: THREE.Mesh;
  highlightBorder: THREE.LineLoop;
  hitMesh: THREE.Mesh;
}

function buildFloorPlanSceneObjects(
  blueprint: BlueprintLayoutResult,
  kit: MaterialKit,
  isPlot: boolean
): {
  rootGroup: THREE.Group;
  roomEntries: Map<string, RoomRuntimeEntry>;
  hitMeshes: THREE.Mesh[];
  boundsRadius: number;
  archBox: THREE.Box3;
  center: THREE.Vector3;
  geometriesToDispose: THREE.BufferGeometry[];
  extraTexturesToDispose: THREE.Texture[];
  extraMaterialsToDispose: THREE.Material[];
} {
  const rootGroup = new THREE.Group();
  const roomEntries = new Map<string, RoomRuntimeEntry>();
  const hitMeshes: THREE.Mesh[] = [];
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const extraTexturesToDispose: THREE.Texture[] = [];
  const extraMaterialsToDispose: THREE.Material[] = [];

  const { outerFrame, rooms } = blueprint;
  const targetWidthMeters = isPlot ? 13 : 13.8;
  const scale = targetWidthMeters / Math.max(100, outerFrame.width);
  const halfW = (outerFrame.width * scale) / 2;
  const halfD = (outerFrame.height * scale) / 2;

  const toWorldX = (px: number) => (px - outerFrame.x) * scale - halfW;
  const toWorldZ = (py: number) => (py - outerFrame.y) * scale - halfD;

  // Soft Ground Contact Drop Shadow beneath the floorplan slab
  const contactShadowTex = createContactShadowTexture();
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
  });
  extraTexturesToDispose.push(contactShadowTex);
  extraMaterialsToDispose.push(contactShadowMat);

  const contactShadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(halfW * 2.55, halfD * 2.55),
    contactShadowMat
  );
  contactShadowPlane.rotation.x = -Math.PI / 2;
  contactShadowPlane.position.set(0, -0.155, 0.15);
  rootGroup.add(contactShadowPlane);

  // Structural Base Plinth Slab(s) matching exact architectural perimeter
  if (isPlot) {
    const slabGeo = new THREE.BoxGeometry(halfW * 2 + 0.48, 0.24, halfD * 2 + 0.48);
    const slabMesh = new THREE.Mesh(slabGeo, kit.baseSlab);
    slabMesh.position.set(0, -0.13, 0);
    slabMesh.receiveShadow = true;
    rootGroup.add(slabMesh);

    const roadMesh = new THREE.Mesh(
      new THREE.BoxGeometry(halfW * 2 + 2.5, 0.12, 2.1),
      kit.roadAsphalt
    );
    roadMesh.position.set(0, -0.18, halfD + 1.55);
    roadMesh.receiveShadow = true;
    rootGroup.add(roadMesh);

    const centerStripe = new THREE.Mesh(
      new THREE.BoxGeometry(halfW * 1.9, 0.02, 0.08),
      kit.porcelainWhite
    );
    centerStripe.position.set(0, -0.11, halfD + 1.55);
    rootGroup.add(centerStripe);
  }

  const wallHeight = isPlot ? 0.45 : 1.84;
  const wallThick = 0.14;
  let bathCounter = 0;
  let bedCounter = 0;

  interface WorldRoomBox {
    room: BlueprintRoom;
    rx: number;
    rz: number;
    rw: number;
    rd: number;
    xMin: number;
    xMax: number;
    zMin: number;
    zMax: number;
    exposedSides: Set<CardinalSide>;
  }

  const worldRooms: WorldRoomBox[] = rooms.map((room) => {
    const rx = toWorldX(room.x + room.width / 2);
    const rz = toWorldZ(room.y + room.height / 2);
    const rw = Math.max(0.6, room.width * scale);
    const rd = Math.max(0.6, room.height * scale);
    return {
      room,
      rx,
      rz,
      rw,
      rd,
      xMin: rx - rw / 2,
      xMax: rx + rw / 2,
      zMin: rz - rd / 2,
      zMax: rz + rd / 2,
      exposedSides: new Set<CardinalSide>(['top', 'right', 'bottom', 'left']),
    };
  });

  // Determine which edges touch another room vs face exterior air
  const adjTol = 0.34;
  const minOverlap = 0.28;
  for (let i = 0; i < worldRooms.length; i++) {
    const a = worldRooms[i];
    for (let j = 0; j < worldRooms.length; j++) {
      if (i === j) continue;
      const b = worldRooms[j];
      const overlapX = Math.min(a.xMax, b.xMax) - Math.max(a.xMin, b.xMin);
      const overlapZ = Math.min(a.zMax, b.zMax) - Math.max(a.zMin, b.zMin);
      if (overlapX >= minOverlap) {
        if (Math.abs(a.zMin - b.zMax) <= adjTol) a.exposedSides.delete('top');
        if (Math.abs(a.zMax - b.zMin) <= adjTol) a.exposedSides.delete('bottom');
      }
      if (overlapZ >= minOverlap) {
        if (Math.abs(a.xMin - b.xMax) <= adjTol) a.exposedSides.delete('left');
        if (Math.abs(a.xMax - b.xMin) <= adjTol) a.exposedSides.delete('right');
      }
    }
  }

  // Build floors, plinths (exact architectural outline), hit zones, highlights & furniture
  worldRooms.forEach((wr) => {
    const { room, rx, rz, rw, rd, exposedSides } = wr;

    if (!isPlot) {
      const roomPlinth = new THREE.Mesh(
        new THREE.BoxGeometry(rw + wallThick, 0.14, rd + wallThick),
        kit.plasterWall
      );
      roomPlinth.position.set(rx, -0.075, rz);
      roomPlinth.receiveShadow = true;
      rootGroup.add(roomPlinth);
    }

    const roomGroup = new THREE.Group();
    roomGroup.position.set(rx, 0, rz);

    // Choose realistic floor material per room category
    const floorMat =
      room.category === 'bedroom'
        ? kit.floorBedroom
        : room.category === 'bathroom'
          ? kit.floorBath
          : room.category === 'balcony'
            ? isPlot
              ? kit.floorLawn
              : kit.floorBalcony
            : room.category === 'utility'
              ? kit.floorBalcony
              : room.category === 'kitchen'
                ? kit.floorKitchen
                : kit.floorLiving;

    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(rw - 0.02, 0.03, rd - 0.02),
      floorMat
    );
    floorMesh.position.y = -0.015;
    floorMesh.receiveShadow = true;
    roomGroup.add(floorMesh);

    // Invisible click/hover hit plane slightly above floor
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitMesh = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd), hitMat);
    hitMesh.rotation.x = -Math.PI / 2;
    hitMesh.position.set(rx, 0.06, rz);
    hitMesh.userData.roomId = room.id;
    rootGroup.add(hitMesh);
    hitMeshes.push(hitMesh);

    // Translucent blue highlight volume (#0071BC)
    const highlightH = wallHeight * 0.78;
    const highlightMat = new THREE.MeshBasicMaterial({
      color: 0x0071bc,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const highlightFill = new THREE.Mesh(
      new THREE.BoxGeometry(rw - 0.02, highlightH, rd - 0.02),
      highlightMat
    );
    highlightFill.position.set(rx, highlightH / 2 + 0.01, rz);
    highlightFill.visible = false;
    rootGroup.add(highlightFill);

    // Crisp blue selection perimeter loop
    const borderPts = [
      new THREE.Vector3(-rw / 2 + 0.03, 0.04, -rd / 2 + 0.03),
      new THREE.Vector3(rw / 2 - 0.03, 0.04, -rd / 2 + 0.03),
      new THREE.Vector3(rw / 2 - 0.03, 0.04, rd / 2 - 0.03),
      new THREE.Vector3(-rw / 2 + 0.03, 0.04, rd / 2 - 0.03),
    ];
    const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
    const borderMat = new THREE.LineBasicMaterial({
      color: 0x0284c7,
      linewidth: 2,
    });
    const highlightBorder = new THREE.LineLoop(borderGeo, borderMat);
    highlightBorder.position.set(rx, highlightH, rz);
    highlightBorder.visible = false;
    rootGroup.add(highlightBorder);

    // Room Furniture (wall-aware & oriented cleanly away from doors/windows)
    if (!isPlot) {
      switch (room.fixtureType) {
        case 'bed_master':
        case 'bed_single':
          addBedAssembly(
            roomGroup,
            kit,
            room,
            rw,
            rd,
            room.fixtureType === 'bed_master',
            bedCounter
          );
          bedCounter += 1;
          break;
        case 'sofa_dining':
          addLivingDiningAssembly(roomGroup, kit, room, rw, rd);
          break;
        case 'kitchen':
          addKitchenAssembly(roomGroup, kit, room, rw, rd);
          break;
        case 'bath':
          addBathAssembly(roomGroup, kit, room, rw, rd, bathCounter);
          bathCounter += 1;
          break;
        case 'balcony':
          addBalconyAssembly(roomGroup, kit, rw, rd, exposedSides);
          break;
        default:
          addUtilityOrStudyAssembly(roomGroup, kit, room, rw, rd);
          break;
      }
    }

    rootGroup.add(roomGroup);
    roomEntries.set(room.id, {
      room,
      center: new THREE.Vector3(rx, wallHeight * 0.6, rz),
      size: new THREE.Vector3(rw, wallHeight, rd),
      highlightFill,
      highlightBorder,
      hitMesh,
    });
  });

  // Shared-Wall Interval Collector: eliminates duplicate partition walls, prevents doors from
  // being sealed by adjacent rooms, opens living/foyer transitions, and keeps balcony air open.
  interface EdgeContrib {
    room: BlueprintRoom;
    side: CardinalSide;
    horiz: boolean;
    pos: number;
    start: number;
    end: number;
    opening: 'none' | 'door' | 'window';
    isBalcony: boolean;
    isOpenCategory: boolean;
    isMainEntry: boolean;
  }

  const edges: EdgeContrib[] = [];
  for (const wr of worldRooms) {
    const { room, xMin, xMax, zMin, zMax } = wr;
    const isBalcony = room.category === 'balcony' && !isPlot;
    const isOpenCategory =
      room.category === 'living' || room.category === 'circulation';
    const sideDefs: Array<{
      side: CardinalSide;
      horiz: boolean;
      pos: number;
      start: number;
      end: number;
    }> = [
      { side: 'top', horiz: true, pos: zMin, start: xMin, end: xMax },
      { side: 'bottom', horiz: true, pos: zMax, start: xMin, end: xMax },
      { side: 'left', horiz: false, pos: xMin, start: zMin, end: zMax },
      { side: 'right', horiz: false, pos: xMax, start: zMin, end: zMax },
    ];
    for (const sd of sideDefs) {
      let opening: 'none' | 'door' | 'window' = 'none';
      if (!isPlot) {
        if (room.doorSide === sd.side) opening = 'door';
        else if (room.windowSide === sd.side) opening = 'window';
      }
      edges.push({
        room,
        side: sd.side,
        horiz: sd.horiz,
        pos: sd.pos,
        start: sd.start,
        end: sd.end,
        opening,
        isBalcony,
        isOpenCategory,
        isMainEntry:
          !isPlot &&
          opening === 'door' &&
          Boolean(room.isMainEntrance || room.fixtureType === 'foyer'),
      });
    }
  }

  const colinearGroups: EdgeContrib[][] = [];
  for (const edge of edges) {
    let targetGroup = colinearGroups.find(
      (grp) => grp[0].horiz === edge.horiz && Math.abs(grp[0].pos - edge.pos) <= 0.24
    );
    if (!targetGroup) {
      targetGroup = [];
      colinearGroups.push(targetGroup);
    }
    targetGroup.push(edge);
  }

  const wallGroup = new THREE.Group();
  for (const grp of colinearGroups) {
    const horiz = grp[0].horiz;
    const avgPos = grp.reduce((sum, e) => sum + e.pos, 0) / grp.length;

    const rawPts: number[] = [];
    for (const e of grp) {
      rawPts.push(e.start, e.end);
    }
    rawPts.sort((a, b) => a - b);

    const pts: number[] = [];
    for (const p of rawPts) {
      if (pts.length === 0 || Math.abs(p - pts[pts.length - 1]) > 0.14) {
        pts.push(p);
      }
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const s0 = pts[i];
      const s1 = pts[i + 1];
      const segLen = s1 - s0;
      if (segLen < 0.16) continue;

      const mid = (s0 + s1) / 2;
      const covering = grp.filter(
        (e) => e.start - 0.08 <= mid && e.end + 0.08 >= mid
      );
      if (covering.length === 0) continue;

      let resolvedOpening: 'none' | 'door' | 'window' | 'sliding_glass' = 'none';
      let isEntryDoor = false;
      let segHeight = wallHeight;

      if (covering.length === 1) {
        const c = covering[0];
        if (!isPlot && c.isBalcony) continue; // Exterior balcony edges use glass railings
        if (isPlot && c.room.category !== 'site' && c.side === 'bottom') continue;
        if (!isPlot) {
          resolvedOpening = c.opening;
          isEntryDoor = c.isMainEntry;
          // Lower foreground exterior wall cutaway slightly so bottom-row rooms read clearly
          if (c.side === 'bottom' && resolvedOpening === 'none') {
            segHeight = wallHeight * 0.72;
          }
        }
      } else if (!isPlot) {
        const hasBalcony = covering.some((c) => c.isBalcony);
        if (hasBalcony) {
          // Floor-to-ceiling sliding glass balcony access wall between interior and balcony deck
          resolvedOpening = 'sliding_glass';
        } else if (
          covering.every((c) => c.isOpenCategory) &&
          !covering.some((c) => c.opening === 'door')
        ) {
          // Open-plan Living / Dining / Foyer transition without obstructing partition wall
          continue;
        } else if (covering.some((c) => c.opening === 'door')) {
          resolvedOpening = 'door';
        } else {
          resolvedOpening = 'none';
        }
      }

      addWallSegment(
        wallGroup,
        kit,
        horiz ? mid : avgPos,
        horiz ? avgPos : mid,
        segLen,
        wallThick,
        segHeight,
        horiz,
        resolvedOpening,
        isEntryDoor
      );
    }
  }
  rootGroup.add(wallGroup);

  // Collect all created geometries for clean disposal
  rootGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineLoop) {
      geometriesToDispose.push(obj.geometry);
    }
  });

  const archBox = new THREE.Box3();
  if (worldRooms.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const wr of worldRooms) {
      minX = Math.min(minX, wr.xMin);
      maxX = Math.max(maxX, wr.xMax);
      minZ = Math.min(minZ, wr.zMin);
      maxZ = Math.max(maxZ, wr.zMax);
    }
    const marginXZ = isPlot ? 0.28 : 0.14;
    archBox.min.set(minX - marginXZ, isPlot ? -0.25 : -0.16, minZ - marginXZ);
    archBox.max.set(
      maxX + marginXZ,
      wallHeight + 0.08,
      maxZ + marginXZ + (isPlot ? 2.2 : 0)
    );
  } else {
    archBox.min.set(-halfW - 0.2, isPlot ? -0.25 : -0.16, -halfD - 0.2);
    archBox.max.set(halfW + 0.2, wallHeight + 0.08, halfD + 0.2);
  }

  const archSize = archBox.getSize(new THREE.Vector3());
  const archCenter = archBox.getCenter(new THREE.Vector3());
  const boundsRadius = Math.hypot(archSize.x / 2, archSize.z / 2);
  return {
    rootGroup,
    roomEntries,
    hitMeshes,
    boundsRadius,
    archBox,
    center: new THREE.Vector3(archCenter.x, 0.35, archCenter.z),
    geometriesToDispose,
    extraTexturesToDispose,
    extraMaterialsToDispose,
  };
}

export const FloorPlan3DCanvas = React.forwardRef<
  FloorPlan3DCanvasHandle,
  FloorPlan3DCanvasProps
>(
  (
    {
      blueprint,
      viewMode,
      displayUnit,
      selectedRoomId,
      hoveredRoomId,
      onSelectRoom,
      onHoverRoom,
      isPlot = false,
      scrollZoomMode = 'smart',
      onWebglFallback,
    },
    ref
  ) => {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const calloutRef = useRef<HTMLDivElement | null>(null);
    const scrollHintTimerRef = useRef<number | null>(null);

    const [webglLost, setWebglLost] = useState(false);
    const [showScrollHint, setShowScrollHint] = useState(false);
    const [wheelEngaged, setWheelEngaged] = useState(scrollZoomMode === 'always');
    const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
    const prefersReducedMotion = useMemo(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return false;
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }, []);

    // Live state refs for inside Three.js animation closure
    const selectedRoomIdRef = useRef(selectedRoomId);
    selectedRoomIdRef.current = selectedRoomId;
    const hoveredRoomIdRef = useRef(hoveredRoomId);
    hoveredRoomIdRef.current = hoveredRoomId;
    const viewModeRef = useRef(viewMode);
    viewModeRef.current = viewMode;
    const scrollZoomModeRef = useRef(scrollZoomMode);
    scrollZoomModeRef.current = scrollZoomMode;
    const wheelEngagedRef = useRef(scrollZoomMode === 'always');
    const onSelectRoomRef = useRef(onSelectRoom);
    onSelectRoomRef.current = onSelectRoom;
    const onHoverRoomRef = useRef(onHoverRoom);
    onHoverRoomRef.current = onHoverRoom;

    useEffect(() => {
      const engaged = scrollZoomMode === 'always';
      wheelEngagedRef.current = engaged;
      setWheelEngaged(engaged);
    }, [scrollZoomMode]);

    const sceneStateRef = useRef<{
      camera?: THREE.PerspectiveCamera;
      controls?: OrbitControls;
      requestRender?: () => void;
      boundsRadius: number;
      archBox?: THREE.Box3;
      fitDistance: number;
      hasUserInteracted: boolean;
      isTransitioning: boolean;
      roomEntries?: Map<string, RoomRuntimeEntry>;
    }>({
      boundsRadius: 9,
      fitDistance: 14,
      hasUserInteracted: false,
      isTransitioning: false,
    });

    const activeRoom = useMemo(() => {
      const id = hoveredRoomId || selectedRoomId;
      if (!id) return null;
      return blueprint.rooms.find((r) => r.id === id) || null;
    }, [blueprint.rooms, hoveredRoomId, selectedRoomId]);

    const applyCameraPreset = (mode: '3d') => {
      const state = sceneStateRef.current;
      const container = mountRef.current;
      if (!state.camera || !state.controls || !state.archBox) return;
      const aspect = container
        ? Math.max(0.35, container.clientWidth / Math.max(1, container.clientHeight))
        : state.camera.aspect;
      const fitDist = computeFittedCameraPose(
        state.archBox,
        mode,
        state.camera.fov,
        aspect,
        _targetCamPos,
        _targetCtrlTarget
      );
      state.fitDistance = fitDist;
      state.controls.minDistance = Math.max(2.2, fitDist * 0.24);
      state.controls.maxDistance = Math.max(fitDist * 2.6, state.boundsRadius * 3.2);
      state.hasUserInteracted = false;
      state.isTransitioning = true;
      state.requestRender?.();
    };

    useImperativeHandle(
      ref,
      () => ({
        zoomIn: () => {
          const state = sceneStateRef.current;
          const { camera, controls, requestRender } = state;
          if (!camera || !controls) return;
          state.isTransitioning = false;
          state.hasUserInteracted = true;
          _zoomOffset.copy(camera.position).sub(controls.target);
          const nextDist = Math.max(controls.minDistance, _zoomOffset.length() * 0.8);
          _zoomOffset.setLength(nextDist);
          camera.position.copy(controls.target).add(_zoomOffset);
          controls.update();
          requestRender?.();
        },
        zoomOut: () => {
          const state = sceneStateRef.current;
          const { camera, controls, requestRender } = state;
          if (!camera || !controls) return;
          state.isTransitioning = false;
          state.hasUserInteracted = true;
          _zoomOffset.copy(camera.position).sub(controls.target);
          const nextDist = Math.min(controls.maxDistance, _zoomOffset.length() * 1.24);
          _zoomOffset.setLength(nextDist);
          camera.position.copy(controls.target).add(_zoomOffset);
          controls.update();
          requestRender?.();
        },
        resetView: () => {
          applyCameraPreset(viewModeRef.current);
        },
      }),
      []
    );

    // Sync viewMode presets cleanly
    useEffect(() => {
      applyCameraPreset(viewMode);
    }, [viewMode]);

    // Sync highlighted room meshes when selection/hover changes
    useEffect(() => {
      const entries = sceneStateRef.current.roomEntries;
      if (!entries) return;
      const activeId = hoveredRoomId || selectedRoomId;
      entries.forEach((entry, id) => {
        const isActive = id === activeId;
        entry.highlightFill.visible = isActive;
        entry.highlightBorder.visible = isActive;
      });
      sceneStateRef.current.requestRender?.();
    }, [selectedRoomId, hoveredRoomId]);

    // Mount Three.js WebGL scene
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          alpha: true,
        });
      } catch {
        setWebglLost(true);
        onWebglFallback?.();
        return;
      }

      const width = Math.max(280, container.clientWidth);
      const height = Math.max(260, container.clientHeight);

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.outline = 'none';

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xffffff);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new RoomEnvironment();
      const envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      envScene.dispose();
      pmrem.dispose();

      // Studio Architectural Lighting Rig
      const hemi = new THREE.HemisphereLight(0xffffff, 0xddd6cb, 0.78);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff7ea, 1.58);
      keyLight.position.set(10, 19, 11);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(2048, 2048);
        keyLight.shadow.camera.near = 2;
        keyLight.shadow.camera.far = 45;
        keyLight.shadow.camera.left = -12;
        keyLight.shadow.camera.right = 12;
        keyLight.shadow.camera.top = 12;
        keyLight.shadow.camera.bottom = -12;
        keyLight.shadow.bias = -0.00035;
        keyLight.shadow.normalBias = 0.022;
      }
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xeef6ff, 0.46);
      fillLight.position.set(-10, 11, -8);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xfffbf2, 0.28);
      rimLight.position.set(2, 9, -12);
      scene.add(rimLight);

      // Build Materials & Scene Geometry
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const kit = buildMaterialKit(maxAniso, isSoftwareGl);
      const built = buildFloorPlanSceneObjects(blueprint, kit, isPlot);
      scene.add(built.rootGroup);

      // Camera & exact Box3 Viewport Fitting
      const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 140);
      const r = built.boundsRadius;
      const fitDist = computeFittedCameraPose(
        built.archBox,
        viewModeRef.current,
        camera.fov,
        width / height,
        _targetCamPos,
        _targetCtrlTarget
      );
      camera.position.copy(_targetCamPos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(_targetCtrlTarget);
      controls.enableDamping = !prefersReducedMotion;
      controls.dampingFactor = 0.08;
      controls.minDistance = Math.max(2.2, fitDist * 0.24);
      controls.maxDistance = Math.max(fitDist * 2.6, r * 3.2);
      controls.maxPolarAngle = Math.PI / 2 - 0.12;
      controls.minPolarAngle = 0.04;
      controls.screenSpacePanning = true;
      controls.zoomToCursor = true;
      controls.update();

      sceneStateRef.current = {
        camera,
        controls,
        boundsRadius: r,
        archBox: built.archBox,
        fitDistance: fitDist,
        hasUserInteracted: false,
        isTransitioning: false,
        roomEntries: built.roomEntries,
        requestRender: undefined,
      };

      // Highlight initial room if already chosen
      const initialActive = hoveredRoomIdRef.current || selectedRoomIdRef.current;
      if (initialActive) {
        const entry = built.roomEntries.get(initialActive);
        if (entry) {
          entry.highlightFill.visible = true;
          entry.highlightBorder.visible = true;
        }
      }

      // Project floating callout badge position directly in DOM (zero React re-renders per frame)
      const updateCalloutPosition = () => {
        const el = calloutRef.current;
        if (!el) return;
        const activeId = hoveredRoomIdRef.current || selectedRoomIdRef.current;
        const entry = activeId ? built.roomEntries.get(activeId) : null;
        if (!entry) {
          el.style.opacity = '0';
          return;
        }
        _projVec.copy(entry.center);
        _projVec.y += 0.28;
        _projVec.project(camera);

        if (_projVec.z > 1) {
          el.style.opacity = '0';
          return;
        }
        const cw = container.clientWidth;
        const ch = container.clientHeight;
        const px = (_projVec.x * 0.5 + 0.5) * cw;
        const py = (-_projVec.y * 0.5 + 0.5) * ch;
        const clampedX = Math.max(76, Math.min(cw - 76, px));
        const clampedY = Math.max(46, Math.min(ch - 56, py));

        el.style.opacity = '1';
        el.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0) translate(-50%, -50%)`;
      };

      // Demand-driven Render Loop with afterDraw Pacing
      let rafId = 0;
      let timerId = 0;
      let dirty = true;
      let disposed = false;
      let lastTime = performance.now();

      const requestRender = () => {
        if (disposed || dirty) return;
        dirty = true;
        rafId = window.requestAnimationFrame(drawFrame);
      };
      sceneStateRef.current.requestRender = requestRender;

      const drawFrame = (now: number) => {
        if (disposed) return;
        dirty = false;
        const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        let needsMore = false;
        if (sceneStateRef.current.isTransitioning) {
          if (prefersReducedMotion) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetCtrlTarget);
            sceneStateRef.current.isTransitioning = false;
          } else {
            const lambda = 9;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, lambda, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, lambda, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, lambda, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetCtrlTarget.x, lambda, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetCtrlTarget.y, lambda, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetCtrlTarget.z, lambda, dt);

            if (
              camera.position.distanceTo(_targetCamPos) < 0.04 &&
              controls.target.distanceTo(_targetCtrlTarget) < 0.02
            ) {
              camera.position.copy(_targetCamPos);
              controls.target.copy(_targetCtrlTarget);
              sceneStateRef.current.isTransitioning = false;
            } else {
              needsMore = true;
            }
          }
        }

        const controlsChanged = controls.update();
        if (controlsChanged) needsMore = true;

        renderer.render(scene, camera);
        updateCalloutPosition();

        if (needsMore) {
          if (isSoftwareGl) {
            timerId = window.setTimeout(requestRender, 40);
          } else {
            requestRender();
          }
        }
      };

      const onControlsChange = () => {
        requestRender();
      };
      const onControlsStart = () => {
        sceneStateRef.current.isTransitioning = false;
        sceneStateRef.current.hasUserInteracted = true;
        if (!wheelEngagedRef.current) {
          wheelEngagedRef.current = true;
          setWheelEngaged(true);
        }
      };
      controls.addEventListener('change', onControlsChange);
      controls.addEventListener('start', onControlsStart);

      // Mac Trackpad & Mouse Wheel Handler (Capture Phase)
      // - Pinch (ctrlKey) & Cmd+scroll always zoom smoothly toward cursor & prevent browser page-zoom
      // - Embedded unfocused vertical scroll lets page scroll smoothly without trapping the user
      // - Once clicked/dragged (or inside full-screen modal), two-finger scroll zooms smoothly
      const triggerScrollHint = () => {
        setShowScrollHint(true);
        if (scrollHintTimerRef.current !== null) {
          window.clearTimeout(scrollHintTimerRef.current);
        }
        scrollHintTimerRef.current = window.setTimeout(() => {
          setShowScrollHint(false);
          scrollHintTimerRef.current = null;
        }, 1800);
      };

      const onWheelCapture = (e: WheelEvent) => {
        const isPinchOrMod = e.ctrlKey || e.metaKey;
        const canScrollZoom =
          scrollZoomModeRef.current === 'always' || wheelEngagedRef.current;

        if (!isPinchOrMod && !canScrollZoom) {
          // Allow native webpage scrolling over the embedded 3D box
          e.stopImmediatePropagation();
          if (Math.abs(e.deltaY) >= 4) {
            triggerScrollHint();
          }
          return;
        }

        // Prevent browser page scroll / browser pinch-zoom and handle smooth zoom cleanly
        e.preventDefault();
        e.stopImmediatePropagation();

        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 24;
        else if (e.deltaMode === 2) dy *= 120;

        // Boost tiny macOS trackpad pinch deltas while smoothing rapid inertial scroll deltas
        if (e.ctrlKey) {
          dy *= 5.5;
        }
        dy = THREE.MathUtils.clamp(dy, -110, 110);
        if (Math.abs(dy) < 0.01) return;

        sceneStateRef.current.isTransitioning = false;
        sceneStateRef.current.hasUserInteracted = true;

        const zoomScale = Math.exp(dy * 0.0022);
        _zoomOffset.copy(camera.position).sub(controls.target);
        const curDist = _zoomOffset.length();
        const nextDist = THREE.MathUtils.clamp(
          curDist * zoomScale,
          controls.minDistance,
          controls.maxDistance
        );

        // Subtle cursor-centered zoom on the floor plan plane when zooming in
        if (nextDist < curDist - 1e-4) {
          const rect = renderer.domElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            const zoomFraction = 1 - nextDist / Math.max(0.001, curDist);
            const tanHalfV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
            const span = curDist * tanHalfV * zoomFraction * 0.65;

            _zoomRight.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
            _zoomForward.setFromMatrixColumn(camera.matrixWorld, 1).setY(0);
            if (_zoomForward.lengthSq() > 1e-4) {
              _zoomForward.normalize();
            } else {
              _zoomForward.set(0, 0, -1);
            }

            controls.target.addScaledVector(_zoomRight, ndcX * camera.aspect * span);
            controls.target.addScaledVector(_zoomForward, ndcY * span);

            // Clamp target inside architectural bounding box + small margin so model never leaves frame
            const minClampX = built.archBox.min.x - 1.5;
            const maxClampX = built.archBox.max.x + 1.5;
            const minClampZ = built.archBox.min.z - 1.5;
            const maxClampZ = built.archBox.max.z + 1.5;
            controls.target.x = THREE.MathUtils.clamp(controls.target.x, minClampX, maxClampX);
            controls.target.z = THREE.MathUtils.clamp(controls.target.z, minClampZ, maxClampZ);
          }
        }

        _zoomOffset.setLength(nextDist);
        camera.position.copy(controls.target).add(_zoomOffset);
        controls.update();
        requestRender();
      };

      const onGesturePrevent = (e: Event) => {
        e.preventDefault();
      };

      renderer.domElement.addEventListener('wheel', onWheelCapture, {
        passive: false,
        capture: true,
      });
      renderer.domElement.addEventListener('gesturestart', onGesturePrevent, {
        passive: false,
      });
      renderer.domElement.addEventListener('gesturechange', onGesturePrevent, {
        passive: false,
      });

      // Raycasting for Click & Hover Room Selection
      const raycaster = new THREE.Raycaster();
      let pointerDownPos = { x: 0, y: 0 };
      let lastHoverCheck = 0;

      const pickRoomAtEvent = (e: PointerEvent): string | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(_rayMouse, camera);
        const hits = raycaster.intersectObjects(built.hitMeshes, false);
        if (hits.length > 0) {
          const rid = hits[0].object.userData.roomId;
          return typeof rid === 'string' ? rid : null;
        }
        return null;
      };

      const onPointerDown = (e: PointerEvent) => {
        pointerDownPos = { x: e.clientX, y: e.clientY };
        if (!wheelEngagedRef.current) {
          wheelEngagedRef.current = true;
          setWheelEngaged(true);
          setShowScrollHint(false);
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const moved = Math.hypot(
          e.clientX - pointerDownPos.x,
          e.clientY - pointerDownPos.y
        );
        if (moved > 6) return;
        const roomId = pickRoomAtEvent(e);
        if (roomId) {
          onSelectRoomRef.current(
            selectedRoomIdRef.current === roomId ? null : roomId
          );
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        const now = performance.now();
        if (now - lastHoverCheck < 55) return;
        lastHoverCheck = now;
        const roomId = pickRoomAtEvent(e);
        renderer.domElement.style.cursor = roomId ? 'pointer' : 'grab';
        if (roomId !== hoveredRoomIdRef.current) {
          onHoverRoomRef.current(roomId);
        }
      };

      const onPointerLeave = () => {
        if (hoveredRoomIdRef.current !== null) {
          onHoverRoomRef.current(null);
        }
        if (scrollZoomModeRef.current === 'smart' && wheelEngagedRef.current) {
          wheelEngagedRef.current = false;
          setWheelEngaged(false);
        }
      };

      const onDocumentPointerDown = (e: PointerEvent) => {
        if (scrollZoomModeRef.current !== 'smart' || !wheelEngagedRef.current) return;
        if (!container.contains(e.target as Node)) {
          wheelEngagedRef.current = false;
          setWheelEngaged(false);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerleave', onPointerLeave);
      document.addEventListener('pointerdown', onDocumentPointerDown);

      // ResizeObserver: update projection aspect & keep fitted model centered when not zoomed manually
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const nw = Math.max(260, Math.round(entry.contentRect.width));
          const nh = Math.max(240, Math.round(entry.contentRect.height));
          const newAspect = nw / nh;
          camera.aspect = newAspect;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);

          if (!sceneStateRef.current.hasUserInteracted) {
            const resizedFit = computeFittedCameraPose(
              built.archBox,
              viewModeRef.current,
              camera.fov,
              newAspect,
              _targetCamPos,
              _targetCtrlTarget
            );
            sceneStateRef.current.fitDistance = resizedFit;
            controls.minDistance = Math.max(2.2, resizedFit * 0.24);
            controls.maxDistance = Math.max(resizedFit * 2.6, r * 3.2);
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetCtrlTarget);
            controls.update();
          }
          requestRender();
        }
      });
      ro.observe(container);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setWebglLost(true);
      };
      const handleContextRestored = () => {
        setWebglLost(false);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener(
        'webglcontextrestored',
        handleContextRestored
      );

      // Initial render
      rafId = window.requestAnimationFrame(drawFrame);

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
        if (scrollHintTimerRef.current !== null) {
          window.clearTimeout(scrollHintTimerRef.current);
          scrollHintTimerRef.current = null;
        }
        ro.disconnect();
        controls.removeEventListener('change', onControlsChange);
        controls.removeEventListener('start', onControlsStart);
        controls.dispose();

        renderer.domElement.removeEventListener('wheel', onWheelCapture, {
          capture: true,
        });
        renderer.domElement.removeEventListener('gesturestart', onGesturePrevent);
        renderer.domElement.removeEventListener('gesturechange', onGesturePrevent);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
        document.removeEventListener('pointerdown', onDocumentPointerDown);
        renderer.domElement.removeEventListener(
          'webglcontextlost',
          handleContextLost
        );
        renderer.domElement.removeEventListener(
          'webglcontextrestored',
          handleContextRestored
        );

        for (const g of built.geometriesToDispose) {
          g.dispose();
        }
        for (const m of kit.materials) {
          m.dispose();
        }
        for (const t of kit.textures) {
          t.dispose();
        }
        for (const m of built.extraMaterialsToDispose) {
          m.dispose();
        }
        for (const t of built.extraTexturesToDispose) {
          t.dispose();
        }
        built.roomEntries.forEach((entry) => {
          (entry.highlightFill.material as THREE.Material).dispose();
          (entry.highlightBorder.material as THREE.Material).dispose();
          (entry.hitMesh.material as THREE.Material).dispose();
        });
        envRT.dispose();
        renderer.dispose();
      };
    }, [blueprint, isPlot, isSoftwareGl, prefersReducedMotion, onWebglFallback]);

    const activeDimText = activeRoom
      ? formatDimensionsByUnit(
          activeRoom.dimensionsLabel,
          activeRoom.areaSqFt,
          displayUnit
        )
      : '';

    if (webglLost) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-white text-xs text-slate-500 p-6 text-center">
          3D WebGL view is paused on this device. Switch to Exact Drawing above (when available) or refresh to reload the 3D view.
        </div>
      );
    }

    return (
      <div className="relative w-full h-full overflow-hidden bg-white select-none">
        {/* WebGL Canvas Host */}
        <div ref={mountRef} className="w-full h-full" />

        {/* Unintrusive Trackpad Zoom / Scroll Status Hint (no backdrop-blur over WebGL) */}
        {scrollZoomMode === 'smart' && showScrollHint && !wheelEngaged && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 rounded-md bg-slate-900 text-white px-3 py-1.5 text-[11px] font-medium shadow-md whitespace-nowrap">
            Pinch, hold ⌘ + scroll, or click inside 3D plan to zoom
          </div>
        )}
        {scrollZoomMode === 'smart' && wheelEngaged && (
          <div className="pointer-events-none absolute bottom-2.5 right-3 z-10 rounded-md bg-white/95 border border-slate-200 text-slate-600 px-2.5 py-1 text-[10px] font-medium shadow-xs whitespace-nowrap">
            Scroll to zoom active · Move outside to scroll page
          </div>
        )}

        {/* Projected Floating Blue Callout Badge */}
        <div
          ref={calloutRef}
          aria-live="polite"
          style={{
            opacity: activeRoom ? 1 : 0,
            left: 0,
            top: 0,
          }}
          className="pointer-events-none absolute z-10 transition-opacity duration-150 will-change-transform"
        >
          {activeRoom && (
            <div className="rounded-md bg-[#0071BC] text-white px-3.5 py-2 shadow-lg border border-white/80 min-w-[138px]">
              <p className="text-xs font-semibold leading-tight whitespace-nowrap">
                {activeRoom.name}
              </p>
              <p className="font-mono-nums text-[12px] font-bold leading-tight mt-0.5 whitespace-nowrap">
                {activeDimText}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }
);

FloorPlan3DCanvas.displayName = 'FloorPlan3DCanvas';
