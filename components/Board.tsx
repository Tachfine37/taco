import React, { useRef, useState, useEffect, useMemo } from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Text, RoundedBox, Billboard, Line, Html, Circle, SoftShadows, Outlines, Stars, Trail, Edges, useGLTF, SpotLight } from '@react-three/drei';
import * as THREE from 'three';
import { Tile, PlacedUnit, UnitType, Player, VisualEffect, ThemeType } from '../types';
import { UNIT_DATA, CORE_MAX_OVERLOAD, MAP_THEMES } from '../constants';
import { getValidSpawnZone, getCorePosition } from '../utils/boardGen';
import { getManhattanDistance, getPath } from '../utils/battleLogic';

// Fix for missing R3F JSX types
declare global {
  namespace JSX {
    interface IntrinsicElements {
      group: any;
      mesh: any;
      boxGeometry: any;
      meshToonMaterial: any;
      cylinderGeometry: any;
      dodecahedronGeometry: any;
      coneGeometry: any;
      meshBasicMaterial: any;
      sphereGeometry: any;
      ringGeometry: any;
      octahedronGeometry: any;
      planeGeometry: any;
      circleGeometry: any;
      ambientLight: any;
      directionalLight: any;
      color: any;
      [elemName: string]: any;
    }
  }
}

const PLAYER_HEX_COLORS = [
  '#0891b2', // Cyan-600 (P1)
  '#e11d48', // Rose-600 (P2)
  '#d97706', // Amber
  '#9333ea', // Purple
];

interface BoardProps {
  tiles: Tile[];
  width: number;
  height: number;
  placedUnits: PlacedUnit[];
  currentPlayer: Player | undefined;
  players: Player[];
  mode: '1v1' | '2v2';
  usePreset?: boolean;
  selectedUnitType: UnitType | null;
  myPlayerId?: number | null; // For fog of war in multiplayer placement
  // Battle Props
  isBattlePhase?: boolean;
  highlightedTiles?: Set<string>;
  targetTiles?: Set<string>;
  errorTiles?: Set<string>;
  aoePreviewTiles?: Set<string>;
  selectedUnitId?: string | null;
  highlightedUnitId?: string | null; // NEW: For HUD Hover
  selectedAbilityIndex?: number | null;
  actionMode?: 'MOVE' | 'ATTACK' | 'ABILITY';
  visualEffects?: VisualEffect[];
  shakeIntensity?: number;
  predictedDamage?: { targetId: string; damage: number; heal?: number; isLethal: boolean; bonusHit: boolean; newHp: number } | null;
  destinationPreview?: { x: number, y: number, isValid: boolean, path?: { x: number, y: number }[] } | null;

  onTileClick: (tile: Tile) => void;
  onHoverTile?: (tile: Tile) => void;
  onUnitRemove: (unitId: string) => void;
  onUnitClick?: (unit: PlacedUnit) => void;
  onEffectComplete?: (id: string) => void;
  isReadOnly?: boolean;

  // Editor Props
  isEditor?: boolean;
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } };

  // Theme
  theme?: ThemeType;
  showGridOutlines?: boolean;
  turnNumber?: number; // Added to calculate Heal Lock
  showWalls?: boolean; // Show/hide walls/trees
  chessMode?: boolean; // Chess Mode: fixed top-down orthographic camera with 2D tiles
}

// --- 3D Components ---

// Shared Voxel Helper (Cartoon Style)
// p = position [x, y, z], sz = size [w, h, d], c = color
const V = ({ p, sz, c, opacity }: { p: [number, number, number], sz: [number, number, number], c: string, opacity?: number }) => {
  const s = 0.06;
  return (
    <mesh position={[p[0] * s, p[1] * s, p[2] * s]} castShadow receiveShadow>
      <boxGeometry args={[sz[0] * s, sz[1] * s, sz[2] * s]} />
      {/* Cartoon shader for voxels */}
      <meshToonMaterial color={c} transparent={opacity !== undefined} opacity={opacity} />
      {/* Rim Light / Outline Effect */}
      <Outlines thickness={0.02} color="white" transparent opacity={0.3} />
    </mesh>
  );
};

// Stylized Obstacle (Cartoon Style with Outlines)
const ObstacleModel: React.FC<{ colors: { base: string, foliage: string, accent: string } }> = ({ colors }) => {
  return (
    <group position={[0, 0, 0]}>
      {/* Clean stone pillar */}
      <RoundedBox
        args={[0.75, 1.2, 0.75]}
        position={[0, 0.6, 0]}
        radius={0.08}
        smoothness={2}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color={colors.base} roughness={0.7} metalness={0.1} />
      </RoundedBox>
      {/* Top cap accent */}
      <RoundedBox
        args={[0.85, 0.15, 0.85]}
        position={[0, 1.25, 0]}
        radius={0.04}
        smoothness={2}
        castShadow
      >
        <meshStandardMaterial color={colors.accent} roughness={0.5} metalness={0.2} />
      </RoundedBox>
    </group>
  );
};

// --- CHUNKY HEROIC MINIATURES ---

const CommanderVoxel: React.FC<{ color: string }> = ({ color }) => {
  return (
    <group position={[0, 0, 0]}>
      {/* Broad Shoulders/Cape Base */}
      <V p={[0, 6, -1]} sz={[12, 10, 4]} c={color} />

      {/* Gold Trim Armor */}
      <V p={[0, 6, 1.5]} sz={[8, 8, 3]} c="#fbbf24" />

      {/* Head/Helm */}
      <V p={[0, 12, 0]} sz={[6, 6, 6]} c="#f3f4f6" />
      <V p={[0, 12, 3.1]} sz={[4, 2, 1]} c="#1f2937" /> {/* Visor */}
      <V p={[0, 15.5, 0]} sz={[2, 3, 6]} c={color} /> {/* Plume */}

      {/* Massive Sword */}
      <V p={[-6, 8, 4]} sz={[2, 12, 2]} c="#e5e7eb" />
      <V p={[-6, 14, 4]} sz={[4, 1, 4]} c="#fbbf24" /> {/* Hilt */}

      {/* Shield */}
      <V p={[6, 7, 3]} sz={[1, 10, 8]} c={color} />
      <V p={[6.5, 7, 3]} sz={[0.5, 8, 6]} c="#fbbf24" />
    </group>
  );
};

const KnightVoxel: React.FC<{ color: string }> = ({ color }) => {
  return (
    <group position={[0, 0, 0]}>
      {/* Chunky Legs */}
      <V p={[2.5, 2, 0]} sz={[4, 4, 4]} c="#334155" />
      <V p={[-2.5, 2, 0]} sz={[4, 4, 4]} c="#334155" />

      {/* Torso Block */}
      <V p={[0, 7, 0]} sz={[10, 8, 6]} c={color} />
      <V p={[0, 7, 3.2]} sz={[6, 6, 1]} c="#94a3b8" /> {/* Chest Plate */}

      {/* Head */}
      <V p={[0, 13, 0]} sz={[7, 7, 7]} c="#e2e8f0" />
      <V p={[0, 13, 3.6]} sz={[5, 2, 0.5]} c="#1e293b" /> {/* Eye Slit */}

      {/* Shield (Big) */}
      <V p={[6, 6, 3]} sz={[2, 10, 8]} c={color} />
      <V p={[7.1, 6, 3]} sz={[0.5, 8, 6]} c="#fbbf24" />

      {/* Sword */}
      <V p={[-6, 6, 2]} sz={[2, 8, 2]} c="#cbd5e1" />
    </group>
  );
};

const AssassinVoxel: React.FC<{ color: string }> = ({ color }) => {
  return (
    <group position={[0, 0, 0]}>
      {/* Sleek but Chunky Stance */}
      <V p={[-2, 2, 1]} sz={[3, 4, 3]} c="#1f2937" />
      <V p={[2, 2, -1]} sz={[3, 4, 3]} c="#1f2937" />

      {/* Body */}
      <V p={[0, 6, 0]} sz={[7, 6, 4]} c={color} />
      <V p={[0, 6, 2.1]} sz={[4, 4, 1]} c="#1f2937" /> {/* Vest */}

      {/* Hooded Head */}
      <V p={[0, 11, 0]} sz={[6, 6, 6]} c={color} />
      <V p={[0, 11, 2.5]} sz={[4, 4, 2]} c="#000000" /> {/* Face Shadow */}
      <V p={[0.8, 11, 3.6]} sz={[1, 1, 0.5]} c="#ef4444" /> {/* Glowing Eye */}
      <V p={[-0.8, 11, 3.6]} sz={[1, 1, 0.5]} c="#ef4444" /> {/* Glowing Eye */}

      {/* Daggers */}
      <V p={[-5, 5, 2]} sz={[1, 4, 1]} c="#94a3b8" />
      <V p={[5, 5, 2]} sz={[1, 4, 1]} c="#94a3b8" />
    </group>
  );
};

const ArcherVoxel: React.FC<{ color: string }> = ({ color }) => {
  return (
    <group position={[0, 0, 0]}>
      {/* Legs */}
      <V p={[-2, 2, 0]} sz={[3, 4, 3]} c="#78350f" />
      <V p={[2, 2, 0]} sz={[3, 4, 3]} c="#78350f" />

      {/* Triangular Body */}
      <V p={[0, 6, 0]} sz={[6, 7, 4]} c={color} />

      {/* Head with Hat */}
      <V p={[0, 11, 0]} sz={[5, 5, 5]} c="#ffedd5" />
      <V p={[0, 12.5, 0]} sz={[7, 1, 7]} c="#3f6212" /> {/* Hat Brim */}
      <V p={[0, 13.5, 0]} sz={[4, 2, 4]} c="#3f6212" /> {/* Hat Top */}
      <V p={[2, 13, 0]} sz={[1, 3, 0.5]} c="#ef4444" /> {/* Feather */}

      {/* Oversized Bow */}
      <V p={[4, 7, 0]} sz={[1, 12, 2]} c="#713f12" />
      <V p={[4, 7, 0]} sz={[0.5, 11, 0.5]} c="#fef3c7" /> {/* String */}
    </group>
  );
};

const SupportVoxel: React.FC<{ color: string }> = ({ color }) => {
  return (
    <group position={[0, 0, 0]}>
      {/* Robes Base */}
      <V p={[0, 3, 0]} sz={[8, 6, 6]} c={color} />

      {/* Torso */}
      <V p={[0, 8, 0]} sz={[6, 6, 5]} c="#f1f5f9" />
      <V p={[0, 8, 2.6]} sz={[4, 6, 0.5]} c={color} /> {/* Tabard */}

      {/* Head */}
      <V p={[0, 12.5, 0]} sz={[5, 5, 5]} c="#ffedd5" />
      <V p={[0, 13, -1]} sz={[6, 6, 6]} c={color} /> {/* Hood/Halo */}

      {/* Staff */}
      <V p={[5, 8, 2]} sz={[1, 14, 1]} c="#a8a29e" />
      <V p={[5, 15, 2]} sz={[3, 3, 3]} c="#60a5fa" /> {/* Crystal */}
    </group>
  );
};

// GLB Model Loader for Assassin with Walking Animation
// Version number - increment this to force model refresh when you modify the model
// Change this value (e.g., to Date.now() or a new number) to force cache refresh
const ASSASSIN_MODEL_VERSION = 1; // Increment this when you update the Assasin_model.GLb file

// Error Boundary for Assassin model in Board
class AssassinModelErrorBoundary extends React.Component<{ children: React.ReactNode; color: string; isWalking: boolean; isMoving: boolean }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode; color: string; isWalking: boolean; isMoving: boolean }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Assassin model loading error in Board:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      // Fallback to Assasin_model.glb
      return <AssassinGLBFallback color={this.props.color} isWalking={this.props.isWalking} isMoving={this.props.isMoving} />;
    }
    return this.props.children;
  }
}

// Fallback component using Assasin_model.glb
const AssassinGLBFallback: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  const { scene, animations } = useGLTF('/models/Assasin_model.glb');
  const clonedScene = useMemo(() => scene ? scene.clone() : null, [scene]);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Object3D | null>(null);
  const rightLegRef = useRef<THREE.Object3D | null>(null);
  const leftArmRef = useRef<THREE.Object3D | null>(null);
  const rightArmRef = useRef<THREE.Object3D | null>(null);
  const bodyRef = useRef<THREE.Object3D | null>(null);

  // Find body parts for procedural animation
  useEffect(() => {
    if (!clonedScene) return;
    clonedScene.traverse((child) => {
      const name = child.name.toLowerCase();
      if (name.includes('leg') || name.includes('foot') || name.includes('thigh')) {
        if (name.includes('left') || name.includes('l_')) {
          if (!leftLegRef.current) leftLegRef.current = child;
        } else if (name.includes('right') || name.includes('r_')) {
          if (!rightLegRef.current) rightLegRef.current = child;
        }
      }
      if (name.includes('arm') || name.includes('hand') || name.includes('shoulder')) {
        if (name.includes('left') || name.includes('l_')) {
          if (!leftArmRef.current) leftArmRef.current = child;
        } else if (name.includes('right') || name.includes('r_')) {
          if (!rightArmRef.current) rightArmRef.current = child;
        }
      }
      if ((name.includes('body') || name.includes('torso') || name.includes('spine')) && !bodyRef.current) {
        bodyRef.current = child;
      }

      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            material.shadowSide = THREE.FrontSide;
            material.receiveShadow = true;
            material.needsUpdate = true;
          }
        }
      }
    });

    if (!bodyRef.current) bodyRef.current = clonedScene;
  }, [clonedScene, color]);

  // Setup GLB animations if available
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;

      const walkAnim = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      const idleAnim = animations.find(a => a.name.toLowerCase().includes('idle'));

      if (walkAnim || idleAnim) {
        return () => {
          mixer.stopAllAction();
        };
      }
    }
  }, [animations, clonedScene]);

  // Procedural walking animation
  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }

    if (!clonedScene) return;

    const time = state.clock.elapsedTime;
    const walkSpeed = 8;
    const walkCycle = time * walkSpeed;

    if (isWalking && isMoving) {
      const legSwing = Math.sin(walkCycle) * 0.6;
      const armSwing = Math.sin(walkCycle + Math.PI) * 0.4;
      const bodyBob = Math.abs(Math.sin(walkCycle * 2)) * 0.08;

      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = legSwing;
        leftLegRef.current.position.y = -Math.abs(Math.sin(walkCycle)) * 0.05;
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = -legSwing;
        rightLegRef.current.position.y = -Math.abs(Math.sin(walkCycle + Math.PI)) * 0.05;
      }
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = armSwing;
        leftArmRef.current.rotation.z = Math.sin(walkCycle) * 0.2;
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = -armSwing;
        rightArmRef.current.rotation.z = -Math.sin(walkCycle) * 0.2;
      }
      if (groupRef.current) {
        groupRef.current.position.y = bodyBob;
        groupRef.current.rotation.x = Math.sin(walkCycle * 0.5) * 0.05;
      }
    } else {
      const blendSpeed = 5;
      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = THREE.MathUtils.lerp(leftLegRef.current.rotation.x, 0, delta * blendSpeed);
        leftLegRef.current.position.y = THREE.MathUtils.lerp(leftLegRef.current.position.y, 0, delta * blendSpeed);
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = THREE.MathUtils.lerp(rightLegRef.current.rotation.x, 0, delta * blendSpeed);
        rightLegRef.current.position.y = THREE.MathUtils.lerp(rightLegRef.current.position.y, 0, delta * blendSpeed);
      }
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, 0, delta * blendSpeed);
        leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, 0, delta * blendSpeed);
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, 0, delta * blendSpeed);
        rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, 0, delta * blendSpeed);
      }
      if (groupRef.current) {
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, 0, delta * blendSpeed);
        groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0, delta * blendSpeed);
      }

      if (!isMoving && groupRef.current) {
        const idleBob = Math.sin(time * 2) * 0.02;
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, idleBob, delta * 3);
      }
    }
  });

  if (!clonedScene) {
    return null;
  }

  return (
    <group ref={groupRef}>
      <primitive
        object={clonedScene}
        scale={[0.8, 0.8, 0.8]}
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

const AssassinGLB: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  return (
    <AssassinModelErrorBoundary color={color} isWalking={isWalking} isMoving={isMoving}>
      <AssassinGLBInner color={color} isWalking={isWalking} isMoving={isMoving} />
    </AssassinModelErrorBoundary>
  );
};

const AssassinGLBInner: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  const { scene, animations } = useGLTF(`/models/Assasin_model.GLb?v=${ASSASSIN_MODEL_VERSION}`);
  const clonedScene = useMemo(() => scene ? scene.clone() : null, [scene]);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Object3D | null>(null);
  const rightLegRef = useRef<THREE.Object3D | null>(null);
  const leftArmRef = useRef<THREE.Object3D | null>(null);
  const rightArmRef = useRef<THREE.Object3D | null>(null);
  const bodyRef = useRef<THREE.Object3D | null>(null);

  if (!clonedScene) {
    return null;
  }

  // Find body parts for procedural animation
  useEffect(() => {
    clonedScene.traverse((child) => {
      const name = child.name.toLowerCase();
      // Try to find leg/arm bones or meshes
      if (name.includes('leg') || name.includes('foot') || name.includes('thigh')) {
        if (name.includes('left') || name.includes('l_')) {
          if (!leftLegRef.current) leftLegRef.current = child;
        } else if (name.includes('right') || name.includes('r_')) {
          if (!rightLegRef.current) rightLegRef.current = child;
        }
      }
      if (name.includes('arm') || name.includes('hand') || name.includes('shoulder')) {
        if (name.includes('left') || name.includes('l_')) {
          if (!leftArmRef.current) leftArmRef.current = child;
        } else if (name.includes('right') || name.includes('r_')) {
          if (!rightArmRef.current) rightArmRef.current = child;
        }
      }
      if ((name.includes('body') || name.includes('torso') || name.includes('spine')) && !bodyRef.current) {
        bodyRef.current = child;
      }

      // Cartoon Style: Brighten materials for board game aesthetic
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Brighten and saturate for cartoon look
            material.color.offsetHSL(0, 0.15, 0.25);
            material.roughness = 0.7;
            material.metalness = 0.0;
            material.shadowSide = THREE.FrontSide;
            material.receiveShadow = true;
            material.needsUpdate = true;
          }
        }
      }
    });

    // If no body parts found, use the root as body
    if (!bodyRef.current) bodyRef.current = clonedScene;
  }, [clonedScene, color]);

  // Setup GLB animations if available
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;

      // Find walk/idle animations
      const walkAnim = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      const idleAnim = animations.find(a => a.name.toLowerCase().includes('idle'));

      if (walkAnim || idleAnim) {
        // Use built-in animations
        return () => {
          mixer.stopAllAction();
        };
      }
    }
  }, [animations, clonedScene]);

  // Procedural walking animation
  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }

    // Procedural animation if no GLB animations or as fallback
    const time = state.clock.elapsedTime;
    const walkSpeed = 8; // Animation speed
    const walkCycle = time * walkSpeed;

    if (isWalking && isMoving) {
      // Exaggerated cartoon walk cycle
      const legSwing = Math.sin(walkCycle) * 0.6; // 0.6 rad = ~34 degrees
      const armSwing = Math.sin(walkCycle + Math.PI) * 0.4; // Opposite phase
      const bodyBob = Math.abs(Math.sin(walkCycle * 2)) * 0.08; // Up/down motion

      // Animate legs (alternating) - if found
      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = legSwing;
        leftLegRef.current.position.y = -Math.abs(Math.sin(walkCycle)) * 0.05;
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = -legSwing;
        rightLegRef.current.position.y = -Math.abs(Math.sin(walkCycle + Math.PI)) * 0.05;
      }

      // Animate arms (opposite to legs) - if found
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = armSwing;
        leftArmRef.current.rotation.z = Math.sin(walkCycle) * 0.2;
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = -armSwing;
        rightArmRef.current.rotation.z = -Math.sin(walkCycle) * 0.2;
      }

      // Body bob - always animate the group for smooth motion
      if (groupRef.current) {
        groupRef.current.position.y = bodyBob;
        // Add slight forward lean for running feel
        groupRef.current.rotation.x = Math.sin(walkCycle * 0.5) * 0.05;
      }
    } else {
      // Return to idle - smooth blend
      const blendSpeed = 5;
      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = THREE.MathUtils.lerp(leftLegRef.current.rotation.x, 0, delta * blendSpeed);
        leftLegRef.current.position.y = THREE.MathUtils.lerp(leftLegRef.current.position.y, 0, delta * blendSpeed);
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = THREE.MathUtils.lerp(rightLegRef.current.rotation.x, 0, delta * blendSpeed);
        rightLegRef.current.position.y = THREE.MathUtils.lerp(rightLegRef.current.position.y, 0, delta * blendSpeed);
      }
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, 0, delta * blendSpeed);
        leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, 0, delta * blendSpeed);
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, 0, delta * blendSpeed);
        rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, 0, delta * blendSpeed);
      }
      if (groupRef.current) {
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, 0, delta * blendSpeed);
        groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0, delta * blendSpeed);
      }

      // Gentle idle breathing
      if (!isMoving && groupRef.current) {
        const idleBob = Math.sin(time * 2) * 0.02;
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, idleBob, delta * 3);
      }
    }
  });

  return (
    <group ref={groupRef}>
      <primitive
        object={clonedScene}
        scale={[0.8, 0.8, 0.8]}
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Loader for Commander with Walking Animation
const CommanderGLB: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  const { scene, animations } = useGLTF('/models/Commander.glb');
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Object3D | null>(null);
  const rightLegRef = useRef<THREE.Object3D | null>(null);
  const leftArmRef = useRef<THREE.Object3D | null>(null);
  const rightArmRef = useRef<THREE.Object3D | null>(null);
  const bodyRef = useRef<THREE.Object3D | null>(null);

  // Find body parts for procedural animation
  useEffect(() => {
    clonedScene.traverse((child) => {
      const name = child.name.toLowerCase();
      // Try to find leg/arm bones or meshes
      if (name.includes('leg') || name.includes('foot') || name.includes('thigh')) {
        if (name.includes('left') || name.includes('l_')) {
          if (!leftLegRef.current) leftLegRef.current = child;
        } else if (name.includes('right') || name.includes('r_')) {
          if (!rightLegRef.current) rightLegRef.current = child;
        }
      }
      if (name.includes('arm') || name.includes('hand') || name.includes('shoulder')) {
        if (name.includes('left') || name.includes('l_')) {
          if (!leftArmRef.current) leftArmRef.current = child;
        } else if (name.includes('right') || name.includes('r_')) {
          if (!rightArmRef.current) rightArmRef.current = child;
        }
      }
      if ((name.includes('body') || name.includes('torso') || name.includes('spine')) && !bodyRef.current) {
        bodyRef.current = child;
      }

      // Cartoon Style: Brighten materials for board game aesthetic
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Brighten and saturate for cartoon look
            material.color.offsetHSL(0, 0.15, 0.25);
            material.roughness = 0.7;
            material.metalness = 0.0;
            material.shadowSide = THREE.FrontSide;
            material.receiveShadow = true;
            material.needsUpdate = true;
          }
        }
      }
    });

    // If no body parts found, use the root as body
    if (!bodyRef.current) bodyRef.current = clonedScene;
  }, [clonedScene, color]);

  // Setup GLB animations if available
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      if (!mixerRef.current) {
        mixerRef.current = new THREE.AnimationMixer(clonedScene);
      }
      const mixer = mixerRef.current;

      // Find walk/idle animations
      const walkAnim = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      const idleAnim = animations.find(a => a.name.toLowerCase().includes('idle'));

      // Stop all actions first
      mixer.stopAllAction();

      if (isWalking && isMoving && walkAnim) {
        const walkAction = mixer.clipAction(walkAnim);
        walkAction.setLoop(THREE.LoopRepeat);
        walkAction.play();
      } else if (!isWalking && !isMoving && idleAnim) {
        const idleAction = mixer.clipAction(idleAnim);
        idleAction.setLoop(THREE.LoopRepeat);
        idleAction.play();
      }
    }

    return () => {
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
      }
    };
  }, [animations, clonedScene, isWalking, isMoving]);

  // Procedural walking animation (fallback if no GLB animations)
  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }

    // Only use procedural animation if no GLB animations are playing
    const hasGLBAnimations = animations && animations.length > 0;
    if (hasGLBAnimations) return;

    // Procedural animation if no GLB animations or as fallback
    const time = state.clock.elapsedTime;
    const walkSpeed = 8; // Animation speed
    const walkCycle = time * walkSpeed;

    if (isWalking && isMoving) {
      // Exaggerated cartoon walk cycle
      const legSwing = Math.sin(walkCycle) * 0.6; // 0.6 rad = ~34 degrees
      const armSwing = Math.sin(walkCycle + Math.PI) * 0.4; // Opposite phase
      const bodyBob = Math.abs(Math.sin(walkCycle * 2)) * 0.08; // Up/down motion

      // Animate legs (alternating) - if found
      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = legSwing;
        leftLegRef.current.position.y = -Math.abs(Math.sin(walkCycle)) * 0.05;
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = -legSwing;
        rightLegRef.current.position.y = -Math.abs(Math.sin(walkCycle + Math.PI)) * 0.05;
      }

      // Animate arms (opposite to legs) - if found
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = armSwing;
        leftArmRef.current.rotation.z = Math.sin(walkCycle) * 0.2;
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = -armSwing;
        rightArmRef.current.rotation.z = -Math.sin(walkCycle) * 0.2;
      }

      // Body bob - always animate the group for smooth motion
      if (groupRef.current) {
        groupRef.current.position.y = bodyBob;
        // Add slight forward lean for running feel
        groupRef.current.rotation.x = Math.sin(walkCycle * 0.5) * 0.05;
      }
    } else {
      // Return to idle - smooth blend
      const blendSpeed = 5;
      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = THREE.MathUtils.lerp(leftLegRef.current.rotation.x, 0, delta * blendSpeed);
        leftLegRef.current.position.y = THREE.MathUtils.lerp(leftLegRef.current.position.y, 0, delta * blendSpeed);
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = THREE.MathUtils.lerp(rightLegRef.current.rotation.x, 0, delta * blendSpeed);
        rightLegRef.current.position.y = THREE.MathUtils.lerp(rightLegRef.current.position.y, 0, delta * blendSpeed);
      }
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, 0, delta * blendSpeed);
        leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, 0, delta * blendSpeed);
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, 0, delta * blendSpeed);
        rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, 0, delta * blendSpeed);
      }
      if (groupRef.current) {
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, 0, delta * blendSpeed);
        groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0, delta * blendSpeed);
      }

      // Gentle idle breathing
      if (!isMoving && groupRef.current) {
        const idleBob = Math.sin(time * 2) * 0.02;
        groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, idleBob, delta * 3);
      }
    }
  });

  return (
    <group ref={groupRef}>
      <primitive
        object={clonedScene}
        scale={[0.8, 0.8, 0.8]}
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Loader for Support - preserves original GLB materials
const SupportGLB: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  const { scene, animations } = useGLTF('/models/support.glb');
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const groupRef = useRef<THREE.Group>(null);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper shadow settings - do NOT modify colors or material properties
            material.shadowSide = THREE.FrontSide;
            material.receiveShadow = true;
            // Ensure proper tone mapping
            material.toneMapped = true;
            // Ensure proper rendering and color space
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup GLB animations if available
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      if (!mixerRef.current) {
        mixerRef.current = new THREE.AnimationMixer(clonedScene);
      }
      const mixer = mixerRef.current;

      // Find walk/idle animations
      const walkAnim = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      const idleAnim = animations.find(a => a.name.toLowerCase().includes('idle'));

      // Stop all actions first
      mixer.stopAllAction();

      if (isWalking && isMoving && walkAnim) {
        const walkAction = mixer.clipAction(walkAnim);
        walkAction.setLoop(THREE.LoopRepeat);
        walkAction.play();
      } else if (!isWalking && !isMoving && idleAnim) {
        const idleAction = mixer.clipAction(idleAnim);
        idleAction.setLoop(THREE.LoopRepeat);
        idleAction.play();
      }
    }

    return () => {
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
      }
    };
  }, [animations, clonedScene, isWalking, isMoving]);

  // Update animation mixer
  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
  });

  return (
    <group ref={groupRef}>
      <primitive
        object={clonedScene}
        scale={[0.8, 0.8, 0.8]}
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Loader for Knight - preserves original GLB materials
const KnightGLB: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  const { scene, animations } = useGLTF('/models/knight.glb');
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const groupRef = useRef<THREE.Group>(null);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper shadow settings - do NOT modify colors or material properties
            material.shadowSide = THREE.FrontSide;
            material.receiveShadow = true;
            // Ensure proper tone mapping
            material.toneMapped = true;
            // Ensure proper rendering and color space
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup GLB animations if available
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      if (!mixerRef.current) {
        mixerRef.current = new THREE.AnimationMixer(clonedScene);
      }
      const mixer = mixerRef.current;

      // Find walk/idle animations
      const walkAnim = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      const idleAnim = animations.find(a => a.name.toLowerCase().includes('idle'));

      // Stop all actions first
      mixer.stopAllAction();

      if (isWalking && isMoving && walkAnim) {
        const walkAction = mixer.clipAction(walkAnim);
        walkAction.setLoop(THREE.LoopRepeat);
        walkAction.play();
      } else if (!isWalking && !isMoving && idleAnim) {
        const idleAction = mixer.clipAction(idleAnim);
        idleAction.setLoop(THREE.LoopRepeat);
        idleAction.play();
      }
    }

    return () => {
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
      }
    };
  }, [animations, clonedScene, isWalking, isMoving]);

  // Update animation mixer
  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
  });

  return (
    <group ref={groupRef}>
      <primitive
        object={clonedScene}
        scale={[0.8, 0.8, 0.8]}
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Loader for Archer - preserves original GLB materials
const ArcherGLB: React.FC<{ color: string; isWalking: boolean; isMoving: boolean }> = ({ color, isWalking, isMoving }) => {
  const { scene, animations } = useGLTF('/models/archer.glb');
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const groupRef = useRef<THREE.Group>(null);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper shadow settings - do NOT modify colors or material properties
            material.shadowSide = THREE.FrontSide;
            material.receiveShadow = true;
            // Ensure proper tone mapping
            material.toneMapped = true;
            // Ensure proper rendering and color space
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup GLB animations if available
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      if (!mixerRef.current) {
        mixerRef.current = new THREE.AnimationMixer(clonedScene);
      }
      const mixer = mixerRef.current;

      // Find walk/idle animations
      const walkAnim = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      const idleAnim = animations.find(a => a.name.toLowerCase().includes('idle'));

      // Stop all actions first
      mixer.stopAllAction();

      if (isWalking && isMoving && walkAnim) {
        const walkAction = mixer.clipAction(walkAnim);
        walkAction.setLoop(THREE.LoopRepeat);
        walkAction.play();
      } else if (!isWalking && !isMoving && idleAnim) {
        const idleAction = mixer.clipAction(idleAnim);
        idleAction.setLoop(THREE.LoopRepeat);
        idleAction.play();
      }
    }

    return () => {
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
      }
    };
  }, [animations, clonedScene, isWalking, isMoving]);

  // Update animation mixer
  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
  });

  return (
    <group ref={groupRef}>
      <primitive
        object={clonedScene}
        scale={[0.8, 0.8, 0.8]}
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// Unit Model Switcher Helper
const UnitModel: React.FC<{ type: UnitType, color: string, isWalking?: boolean, isMoving?: boolean }> = ({ type, color, isWalking = false, isMoving = false }) => {
  switch (type) {
    case 'Commander': return <CommanderGLB color={color} isWalking={isWalking} isMoving={isMoving} />;
    case 'Assassin': return <AssassinGLB color={color} isWalking={isWalking} isMoving={isMoving} />;
    case 'Knight': return <KnightGLB color={color} isWalking={isWalking} isMoving={isMoving} />;
    case 'Archer': return <ArcherGLB color={color} isWalking={isWalking} isMoving={isMoving} />;
    case 'Support': return <SupportGLB color={color} isWalking={isWalking} isMoving={isMoving} />;
    default: return <V p={[0, 0, 0]} sz={[4, 4, 4]} c={color} />;
  }
};
// ... [End Voxel Models] ...

const ArrowProjectile: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    // Handle Delay Visibility
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    if (progressRef.current >= 1) {
      onComplete();
      return;
    }

    progressRef.current += delta * 2;
    const p = Math.min(1, progressRef.current);

    if (groupRef.current) {
      const x = THREE.MathUtils.lerp(fx.startX, fx.endX, p);
      const z = THREE.MathUtils.lerp(fx.startY, fx.endY, p);
      const arcHeight = 2;
      const y = 0.5 + Math.sin(p * Math.PI) * arcHeight;
      groupRef.current.position.set(x, y, z);

      // Fix rotation: point towards target and account for model orientation
      const target = new THREE.Vector3(fx.endX, 0.5, fx.endY);
      groupRef.current.lookAt(target);
    }
  });

  return (
    <group ref={groupRef} position={[fx.startX, 0.5, fx.startY]}>
      <group rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.05, 0.3, 8]} />
        <meshToonMaterial color={fx.color} emissive={fx.color} emissiveIntensity={0.5} />
      </group>
    </group>
  );
};

const EnergyArrowProjectile: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    if (progressRef.current >= 1) {
      onComplete();
      return;
    }

    // Faster speed (approx 0.4s)
    progressRef.current += delta * 2.5;
    const p = Math.min(1, progressRef.current);

    if (groupRef.current) {
      const x = THREE.MathUtils.lerp(fx.startX, fx.endX, p);
      const z = THREE.MathUtils.lerp(fx.startY, fx.endY, p);
      const arcHeight = 1; // Flatter arc for high velocity
      const y = 0.5 + Math.sin(p * Math.PI) * arcHeight;
      groupRef.current.position.set(x, y, z);
      groupRef.current.lookAt(fx.endX, 0.5, fx.endY);
    }
  });

  return (
    <group ref={groupRef} position={[fx.startX, 0.5, fx.startY]}>
      <Trail width={0.4} length={3} color={fx.color} attenuation={(t) => t * t}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.02, 0.08, 0.6, 8]} />
          <meshBasicMaterial color={fx.color} toneMapped={false} />
        </mesh>
      </Trail>
    </group>
  );
};

const LightBurst: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const progressRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (meshRef.current) {
      meshRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    if (progressRef.current >= 1) {
      onComplete();
      return;
    }

    // Very fast expansion
    progressRef.current += delta * 3;
    const p = Math.min(1, progressRef.current);

    if (meshRef.current) {
      const scale = 0.2 + (Math.sin(p * Math.PI) * 1.5);
      meshRef.current.scale.set(scale, scale, scale);
      if (meshRef.current.material instanceof THREE.Material) {
        meshRef.current.material.opacity = 1 - p;
      }
    }
  });

  return (
    <mesh ref={meshRef} position={[fx.endX, 0.8, fx.endY]} visible={false}>
      <sphereGeometry args={[1, 16, 16]} />
      <meshBasicMaterial color={fx.color} transparent toneMapped={false} />
    </mesh>
  );
};

const Shockwave: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const progressRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (meshRef.current) {
      meshRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    if (progressRef.current >= 1) {
      onComplete();
      return;
    }

    // Fast expansion (0.5s duration)
    progressRef.current += delta * 2.5;
    const p = Math.min(1, progressRef.current);
    const easeOut = 1 - Math.pow(1 - p, 3);

    if (meshRef.current) {
      const scale = easeOut * 3; // Expands to 3 units wide
      meshRef.current.scale.set(scale, scale, scale);
      if (meshRef.current.material instanceof THREE.Material) {
        meshRef.current.material.opacity = 1 - p; // Fade out
      }
    }
  });

  return (
    <mesh ref={meshRef} position={[fx.endX, 0.1, fx.endY]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.3, 0.5, 32]} />
      <meshBasicMaterial color={fx.color} transparent side={THREE.DoubleSide} />
    </mesh>
  );
}

const SparkParticles: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const [particles] = useState(() => Array.from({ length: 12 }, () => ({
    velocity: new THREE.Vector3(
      (Math.random() - 0.5) * 3,
      Math.random() * 3,
      (Math.random() - 0.5) * 3
    ),
    scale: 0.5 + Math.random() * 0.5
  })));

  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 0.6) {
      onComplete();
      return;
    }

    if (groupRef.current) {
      groupRef.current.children.forEach((child, i) => {
        const p = particles[i];
        // Move particle
        child.position.addScaledVector(p.velocity, delta);
        // Gravity
        p.velocity.y -= delta * 8;
        // Fade/Scale
        child.scale.multiplyScalar(0.92);
      });
    }
  });

  return (
    <group ref={groupRef} position={[fx.endX, 0.5, fx.endY]} visible={false}>
      {particles.map((p, i) => (
        <mesh key={i} position={[0, 0, 0]}>
          <boxGeometry args={[0.1, 0.1, 0.1]} />
          <meshBasicMaterial color="#fcd34d" />
        </mesh>
      ))}
    </group>
  );
};

const HealEffect: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);

  // Particles for spiral
  const particles = useMemo(() => Array.from({ length: 12 }, (_, i) => ({
    offset: Math.random() * Math.PI * 2,
    speed: 2 + Math.random() * 2,
    radius: 0.3 + Math.random() * 0.3,
    yStart: Math.random() * 0.5
  })), []);

  useFrame((state, delta) => {
    timeRef.current += delta;
    if (timeRef.current > 0.8) {
      onComplete();
      return;
    }

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 2;
    }
  });

  const t = timeRef.current;
  const progress = t / 0.8;
  const ringScale = 0.5 + progress * 1.5;
  const ringOpacity = 1 - Math.pow(progress, 3); // Fade out quickly at end

  return (
    <group ref={groupRef} position={[fx.endX, 0, fx.endY]}>
      {/* Expanding Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <ringGeometry args={[0.4 * ringScale, 0.5 * ringScale, 32]} />
        <meshBasicMaterial color={fx.color} transparent opacity={ringOpacity * 0.6} side={THREE.DoubleSide} />
      </mesh>

      {/* Inner Glow Pulse */}
      <mesh position={[0, 0.5, 0]}>
        <sphereGeometry args={[0.4, 16, 16]} />
        <meshBasicMaterial color="#33CC66" transparent opacity={(1 - progress) * 0.3 * (1 + Math.sin(t * 15) * 0.5)} />
      </mesh>

      {/* Rising Spiral Particles */}
      {particles.map((p, i) => {
        const pY = p.yStart + (t * 2); // Rise
        const pAngle = p.offset + (t * p.speed);
        const pX = Math.cos(pAngle) * p.radius * (1 - progress * 0.5); // Spiral in slightly
        const pZ = Math.sin(pAngle) * p.radius * (1 - progress * 0.5);
        const pScale = (1 - progress) * 0.15;

        if (pY > 2) return null;

        return (
          <mesh key={i} position={[pX, pY, pZ]}>
            <dodecahedronGeometry args={[pScale, 0]} />
            <meshBasicMaterial color="#6CFF7A" transparent opacity={1 - progress} />
          </mesh>
        )
      })}
    </group>
  );
};

// Crimson Drain - Red energy vortex and life absorption effect
const LifestealEffect: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const vortexRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  // Red particles flowing from target to attacker (life energy)
  const particles = useMemo(() => Array.from({ length: 30 }, (_, i) => ({
    progress: Math.random() * 0.4, // Start at random point along path
    speed: 0.6 + Math.random() * 0.4,
    size: 0.06 + Math.random() * 0.04,
    angle: Math.random() * Math.PI * 2,
    radius: 0.1 + Math.random() * 0.15
  })), []);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 0.8) {
      onComplete();
      return;
    }

    // Rotate vortex
    if (vortexRef.current) {
      vortexRef.current.rotation.y += delta * 4;
      vortexRef.current.rotation.z += delta * 2;
    }
  });

  const t = timeRef.current;
  const progress = t / 0.8;
  const dx = fx.endX - fx.startX;
  const dy = fx.endY - fx.startY;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const midX = (fx.startX + fx.endX) * 0.5;
  const midY = (fx.startY + fx.endY) * 0.5;

  // Red colors for life drain
  const darkRed = fx.color || '#8B0000';
  const brightRed = '#DC143C';
  const crimson = '#C41E3A';

  return (
    <group ref={groupRef} position={[0, 0, 0]} visible={false}>
      {/* Red Energy Vortex at midpoint between Assassin and target */}
      <group ref={vortexRef} position={[midX, 0.5, midY]}>
        {/* Spinning vortex rings */}
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.4 * (0.5 + progress * 0.5), 0.05, 16, 32]} />
          <meshBasicMaterial color={brightRed} transparent opacity={(1 - progress) * 0.8} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.35 * (0.5 + progress * 0.5), 0.04, 16, 32]} />
          <meshBasicMaterial color={crimson} transparent opacity={(1 - progress) * 0.6} />
        </mesh>

        {/* Central energy core */}
        <mesh>
          <sphereGeometry args={[0.15 * (1 + progress), 16, 16]} />
          <meshBasicMaterial color={darkRed} transparent opacity={(1 - progress) * 0.5} />
        </mesh>

        {/* Spiral particles in vortex */}
        {Array.from({ length: 12 }, (_, i) => {
          const angle = (i / 12) * Math.PI * 2 + timeRef.current * 3;
          const radius = 0.3 * (0.5 + progress * 0.5);
          const x = Math.cos(angle) * radius;
          const z = Math.sin(angle) * radius;
          const y = Math.sin(angle * 2) * 0.2;

          return (
            <mesh key={i} position={[x, y, z]}>
              <sphereGeometry args={[0.04, 8, 8]} />
              <meshBasicMaterial color={brightRed} transparent opacity={(1 - progress) * 0.7} />
            </mesh>
          );
        })}
      </group>

      {/* Life energy particles flowing from target to attacker */}
      {particles.map((p, i) => {
        const particleProgress = (p.progress + progress * p.speed) % 1.2;
        if (particleProgress > 1.0) return null;

        const x = fx.startX + (dx * particleProgress);
        const z = fx.startY + (dy * particleProgress);
        const y = 0.5 + Math.sin(particleProgress * Math.PI) * 0.4; // Arc motion

        // Spiral motion around the path
        const spiralAngle = p.angle + particleProgress * Math.PI * 4;
        const spiralX = Math.cos(spiralAngle) * p.radius * (1 - particleProgress);
        const spiralZ = Math.sin(spiralAngle) * p.radius * (1 - particleProgress);

        const opacity = particleProgress < 0.2 ? particleProgress * 5 : (1 - particleProgress) * 1.25;

        return (
          <mesh key={i} position={[x + spiralX, y, z + spiralZ]}>
            <sphereGeometry args={[p.size, 8, 8]} />
            <meshBasicMaterial color={brightRed} transparent opacity={Math.max(0, Math.min(1, opacity))} />
          </mesh>
        );
      })}

      {/* Energy stream line connecting target to attacker */}
      <mesh position={[midX, 0.5, midY]} rotation={[0, Math.atan2(dx, dy), 0]}>
        <cylinderGeometry args={[0.08, 0.08, distance * progress, 8]} />
        <meshBasicMaterial color={crimson} transparent opacity={(1 - progress) * 0.7} />
      </mesh>

      {/* Source glow at target */}
      <mesh position={[fx.startX, 0.5, fx.startY]}>
        <sphereGeometry args={[0.4 * (1 - progress * 0.5), 16, 16]} />
        <meshBasicMaterial color={darkRed} transparent opacity={(1 - progress) * 0.5} />
      </mesh>
    </group>
  );
};

// Motion Trail - Bright arc/slash effect for Commander attack
const MotionTrail: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 0.2) {
      onComplete();
      return;
    }

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 10;
    }
  });

  const t = timeRef.current;
  const progress = t / 0.2;
  const dx = fx.endX - fx.startX;
  const dy = fx.endY - fx.startY;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const midX = (fx.startX + fx.endX) * 0.5;
  const midY = (fx.startY + fx.endY) * 0.5;

  const brightOrange = fx.color || '#FF6B35';
  const brightYellow = '#FFD700';

  return (
    <group ref={groupRef} position={[midX, 0.8, midY]} visible={false}>
      {/* Bright arc/slash trail */}
      <mesh rotation={[0, Math.atan2(dx, dy), Math.PI / 2]}>
        <torusGeometry args={[distance * 0.5, 0.15 * (1 - progress), 16, 32]} />
        <meshBasicMaterial color={brightOrange} transparent opacity={(1 - progress) * 0.9} side={THREE.DoubleSide} />
      </mesh>

      {/* Inner bright core */}
      <mesh rotation={[0, Math.atan2(dx, dy), Math.PI / 2]}>
        <torusGeometry args={[distance * 0.5, 0.05 * (1 - progress), 16, 32]} />
        <meshBasicMaterial color={brightYellow} transparent opacity={(1 - progress) * 0.7} />
      </mesh>

      {/* Slash particles */}
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        const radius = distance * 0.5 * (1 - progress * 0.5);
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        return (
          <mesh key={i} position={[x, 0, z]}>
            <sphereGeometry args={[0.08 * (1 - progress), 8, 8]} />
            <meshBasicMaterial color={brightOrange} transparent opacity={(1 - progress) * 0.8} />
          </mesh>
        );
      })}
    </group>
  );
};

// Impact Flash - Red-orange flash on hit
const ImpactFlash: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (meshRef.current) {
      meshRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 0.3) {
      onComplete();
      return;
    }

    if (meshRef.current) {
      const progress = timeRef.current / 0.3;
      const scale = 0.3 + (Math.sin(progress * Math.PI) * 1.2);
      meshRef.current.scale.set(scale, scale, scale);
      if (meshRef.current.material instanceof THREE.Material) {
        meshRef.current.material.opacity = 1 - progress;
      }
    }
  });

  const redOrange = fx.color || '#FF6B35';

  return (
    <mesh ref={meshRef} position={[fx.endX, 0.8, fx.endY]} visible={false}>
      <sphereGeometry args={[1, 16, 16]} />
      <meshBasicMaterial color={redOrange} transparent toneMapped={false} />
    </mesh>
  );
};

// Distortion Ripple - Ripple effect at hit position
const DistortionRipple: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 0.4) {
      onComplete();
      return;
    }

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 5;
    }
  });

  const t = timeRef.current;
  const progress = t / 0.4;
  const ringScale = 0.3 + progress * 2;
  const ringOpacity = 1 - Math.pow(progress, 2);

  return (
    <group ref={groupRef} position={[fx.endX, 0.1, fx.endY]} visible={false}>
      {/* Expanding ripple rings */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3 * ringScale, 0.5 * ringScale, 32]} />
        <meshBasicMaterial color={fx.color || '#FF6B35'} transparent opacity={ringOpacity * 0.6} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.4 * ringScale, 0.6 * ringScale, 32]} />
        <meshBasicMaterial color={fx.color || '#FF6B35'} transparent opacity={ringOpacity * 0.4} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
};

// Promotion Glow - Pulsing glow effect on promotion tile
const PromotionGlow: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (meshRef.current) {
      meshRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 1.5) {
      onComplete();
      return;
    }

    if (meshRef.current) {
      const progress = timeRef.current / 1.5;
      const pulse = 0.8 + Math.sin(timeRef.current * 4) * 0.2; // Pulsing effect
      meshRef.current.scale.set(pulse, pulse, pulse);
      if (meshRef.current.material instanceof THREE.Material) {
        meshRef.current.material.opacity = (1 - progress) * 0.8;
      }
    }
  });

  const gold = fx.color || '#FFD700';

  return (
    <mesh ref={meshRef} position={[fx.endX, 0.15, fx.endY]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.4, 0.6, 32]} />
      <meshBasicMaterial color={gold} transparent toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  );
};

// Buff Tile Promotion Effect - Burst effect when unit gets buff tile promotion
const BuffTilePromotion: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 1.0) {
      onComplete();
      return;
    }

    if (groupRef.current) {
      const progress = timeRef.current / 1.0;
      const scale = 0.5 + (Math.sin(progress * Math.PI) * 3.0);
      groupRef.current.scale.set(scale, scale, scale);
      groupRef.current.rotation.y += delta * 10;
    }
  });

  const color = fx.color || '#3B82F6';
  const isRed = color === '#EF4444';

  return (
    <group ref={groupRef} position={[fx.endX, 1.5, fx.endY]} visible={false}>
      {/* Main burst sphere */}
      <mesh>
        <sphereGeometry args={[1.0, 16, 16]} />
        <meshBasicMaterial color={color} transparent toneMapped={false} />
      </mesh>
      {/* Outer glow ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.6, 1.5, 32]} />
        <meshBasicMaterial color={isRed ? '#FF6B6B' : '#60A5FA'} transparent toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {/* Particles */}
      {Array.from({ length: 8 }).map((_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        const radius = 1.2;
        return (
          <mesh key={i} position={[Math.cos(angle) * radius, 0.5, Math.sin(angle) * radius]}>
            <sphereGeometry args={[0.15, 8, 8]} />
            <meshBasicMaterial color={color} transparent toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
};

// Promotion Burst - Light burst effect on promoted unit
const PromotionBurst: React.FC<{ fx: VisualEffect, onComplete: () => void }> = ({ fx, onComplete }) => {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const delayRef = useRef(fx.delay || 0);

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.visible = delayRef.current <= 0;
    }

    if (delayRef.current > 0) {
      delayRef.current -= delta;
      return;
    }

    timeRef.current += delta;
    if (timeRef.current > 0.8) {
      onComplete();
      return;
    }

    if (groupRef.current) {
      const progress = timeRef.current / 0.8;
      const scale = 0.3 + (Math.sin(progress * Math.PI) * 2.5);
      groupRef.current.scale.set(scale, scale, scale);
      groupRef.current.rotation.y += delta * 8;
    }
  });

  const gold = fx.color || '#FFD700';
  const yellow = '#FFFF00';

  return (
    <group ref={groupRef} position={[fx.endX, 1.2, fx.endY]} visible={false}>
      {/* Main burst sphere */}
      <mesh>
        <sphereGeometry args={[0.8, 16, 16]} />
        <meshBasicMaterial color={gold} transparent toneMapped={false} />
      </mesh>
      {/* Outer glow ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.5, 1.2, 32]} />
        <meshBasicMaterial color={yellow} transparent toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
};

const CoreMesh: React.FC<{ playerId: number; x: number; y: number; damage: number }> = ({ playerId, x, y, damage }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const color = PLAYER_HEX_COLORS[playerId];

  useFrame((state) => {
    if (meshRef.current) {
      meshRef.current.rotation.y += 0.02;
      meshRef.current.position.y = 0.5 + Math.sin(state.clock.elapsedTime * 2) * 0.1;
    }
  });

  return (
    <group position={[x, 0, y]}>
      {/* Damage Counter */}
      {damage > 0 && (
        <Billboard position={[0, 1.8, 0]}>
          <Text fontSize={0.6} color="red" outlineWidth={0.04} outlineColor="white">
            {damage}/{CORE_MAX_OVERLOAD}
          </Text>
        </Billboard>
      )}

      {/* Core Crystal - Cartoon Style */}
      <mesh ref={meshRef} position={[0, 0.5, 0]}>
        <octahedronGeometry args={[0.35]} />
        <meshToonMaterial color={color} emissive={color} emissiveIntensity={0.8 + (damage * 0.5)} />
        <Outlines thickness={0.05} color="white" />
      </mesh>
      {/* Base */}
      <mesh position={[0, 0.1, 0]}>
        <cylinderGeometry args={[0.4, 0.5, 0.2, 6]} />
        <meshToonMaterial color="#64748b" />
        <Outlines thickness={0.02} color="#1e293b" />
      </mesh>
    </group>
  );
};

const TileMeshInner: React.FC<{
  tile: Tile;
  color: string;
  isInteractive: boolean;
  highlightColor?: string;
  isCoreTile?: boolean;
  isCoreAccess?: boolean; // New prop for adjacency
  isValidSpawn?: boolean;
  coreOwnerId?: number;
  aoeHighlight?: boolean;
  aoeColor?: string;
  isError?: boolean;
  isDestination?: boolean;
  isDestinationValid?: boolean;
  obstacleColors: { base: string, foliage: string, accent: string };
  holeColor: string;
  onHover: (tile: Tile) => void;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  showOutlines?: boolean;
  showWalls?: boolean;
  chessMode?: boolean;
  actionMode?: 'MOVE' | 'ATTACK' | 'ABILITY';
}> = ({ tile, color, isInteractive, highlightColor, isCoreTile, isCoreAccess, isValidSpawn, coreOwnerId, aoeHighlight, aoeColor, isError, isDestination, isDestinationValid, obstacleColors, holeColor, onHover, onClick, showOutlines, showWalls = true, chessMode = false, actionMode }) => {
  const [hovered, setHover] = React.useState(false);
  const meshRef = useRef<THREE.Mesh>(null);

  const isWall = tile.type === 'wall';
  const isHole = tile.type === 'hole';
  const isPromotion = tile.type === 'promotion';
  const isBuffTileP1 = tile.type === 'buff_tile_p1';
  const isBuffTileP2 = tile.type === 'buff_tile_p2';
  const isBuffTile = isBuffTileP1 || isBuffTileP2;

  // Celestial Ruins: Holes are empty space
  if (isHole) return null;

  // Cartoon Board Style: Flat tiles with slight extrusion
  // Walls are taller pillars
  const boxHeight = isWall ? 1.5 : 0.15; // Flatter tiles for cartoon board game feel
  const boxY = isWall ? 0.75 : 0.075;

  // Hover Animation Logic
  const targetScale = hovered && isInteractive && !isWall ? 1.05 : 1;
  const targetYOffset = hovered && isInteractive && !isWall ? 0.1 : 0;

  const _tempVec = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, delta) => {
    if (meshRef.current) {
      meshRef.current.scale.lerp(_tempVec.set(targetScale, targetScale, targetScale), delta * 10);
      meshRef.current.position.y = THREE.MathUtils.lerp(meshRef.current.position.y, boxY + targetYOffset, delta * 10);
    }
  });

  // Pastel Color Palette - Clean and Readable
  // Base color is light pastel blue for neutral tiles
  let baseColor = color; // Use the color passed from parent (theme-based)
  
  // Spawn zone highlighting with soft pastel colors
  if (isValidSpawn && coreOwnerId !== undefined) {
    // Player 1: Soft yellow, Player 2: Soft coral
    baseColor = coreOwnerId === 0 ? '#F6E089' : '#F7A4A4';
  }
  
  let finalColor = new THREE.Color(baseColor);
  let emissiveColor = new THREE.Color(0, 0, 0);
  let emissiveIntensity = 0;

  // Highlight Logic - Subtle glows for gameplay feedback
  if (highlightColor === 'blue') {
    // Movement highlight - soft blue glow
    emissiveColor.set('#7DD3FC');
    emissiveIntensity = 0.4;
    finalColor.lerp(new THREE.Color('#7DD3FC'), 0.3);
  }
  else if (highlightColor === 'red') {
    // Attack highlight - soft red
    emissiveColor.set('#FF9999');
    emissiveIntensity = 0.4;
    finalColor.lerp(new THREE.Color('#FF9999'), 0.3);
  }
  else if (highlightColor === 'yellow') {
    emissiveColor.set('#FFE45E');
    emissiveIntensity = 0.3;
  }

  if (aoeHighlight) {
    emissiveColor.set(aoeColor || '#D8BFD8'); // Soft purple for abilities
    emissiveIntensity = 0.4;
    finalColor.lerp(new THREE.Color(aoeColor || '#D8BFD8'), 0.3);
  }

  if (isError) {
    emissiveColor.set('#FF9999');
    emissiveIntensity = 0.5;
    finalColor.lerp(new THREE.Color('#FF9999'), 0.3);
  }

  // Interactive Hover - subtle brightness increase
  if (hovered && isInteractive) {
    emissiveIntensity += 0.2;
    finalColor.offsetHSL(0, 0, 0.08);
  }

  // Promotion Tile - soft gold glow
  if (isPromotion) {
    emissiveColor.set('#FFD700');
    emissiveIntensity = 0.5 + Math.sin(Date.now() / 500) * 0.2;
    finalColor.lerp(new THREE.Color('#FFD700'), 0.3);
  }

  // Buff Tile - soft player colors
  if (isBuffTile) {
    const buffColor = isBuffTileP1 ? '#A8D5F0' : '#FFB3BA';
    emissiveColor.set(buffColor);
    emissiveIntensity = 0.4 + Math.sin(Date.now() / 400) * 0.2;
    finalColor.lerp(new THREE.Color(buffColor), 0.4);
  }

  // Core Zone - subtle gold tint
  if (isCoreTile) {
    finalColor.set('#FFE6A5');
    emissiveColor.set('#FFD700');
    emissiveIntensity = 0.3;
  }

  return (
    <group position={[tile.x, 0, tile.y]}>
      {isWall && showWalls ? (
        <group onClick={onClick} onPointerOver={(e) => { e.stopPropagation(); setHover(true); onHover(tile); }} onPointerOut={() => setHover(false)}>
          <ObstacleModel colors={obstacleColors} />
        </group>
      ) : isWall && !showWalls ? (
        // Hidden wall - render invisible floor tile for interaction
        <RoundedBox
          args={[0.95, 0.1, 0.95]}
          position={[0, 0, 0]}
          radius={0.05}
          smoothness={4}
          onClick={onClick}
          onPointerOver={(e) => { e.stopPropagation(); if (isInteractive) { setHover(true); onHover(tile); } }}
          onPointerOut={() => { setHover(false); }}
          receiveShadow
        >
          <meshToonMaterial
            color={color}
            transparent
            opacity={0.3}
          />
        </RoundedBox>
      ) : (
        <>
          <RoundedBox
            ref={meshRef}
            args={[0.95, boxHeight, 0.95]} // Larger for board game feel
            position={[0, boxY, 0]}
            radius={0.02} // Very small bevel for flat look
            smoothness={2}
            onClick={onClick}
            onPointerOver={(e) => { e.stopPropagation(); if (isInteractive) { setHover(true); onHover(tile); } }}
            onPointerOut={() => { setHover(false); }}
            receiveShadow
            castShadow
          >
            {/* Clean Flat Material - pure solid color, no outlines */}
            <meshStandardMaterial
              color={finalColor}
              emissive={emissiveColor}
              emissiveIntensity={emissiveIntensity}
              roughness={0.9}
              metalness={0.0}
              flatShading={false}
            />
          </RoundedBox>

          {/* Promotion tile glow ring */}
          {isPromotion && (
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25, 0]}>
              <ringGeometry args={[0.3, 0.4, 32]} />
              <meshBasicMaterial
                color="#FFD700"
                transparent
                opacity={0.5 + Math.sin(Date.now() / 500) * 0.3}
                side={THREE.DoubleSide}
              />
            </mesh>
          )}
          {/* Buff tile glow ring - Blue for P1, Red for P2 */}
          {isBuffTile && (
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25, 0]}>
              <ringGeometry args={[0.3, 0.4, 32]} />
              <meshBasicMaterial
                color={isBuffTileP1 ? '#3B82F6' : '#EF4444'}
                transparent
                opacity={0.6 + Math.sin(Date.now() / 400) * 0.4}
                side={THREE.DoubleSide}
              />
            </mesh>
          )}
        </>
      )}

      {/* Blocked Tooltip */}
      {hovered && isError && (
        <Html position={[0, 1, 0]} center pointerEvents="none" zIndexRange={[100, 0]}>
          <div className="bg-red-600/90 text-white text-[10px] font-bold px-2 py-1 rounded shadow-lg whitespace-nowrap border border-red-400">
            Tile Blocked
          </div>
        </Html>
      )}

      {/* Zone Indicator (Core Access) */}
      {isCoreAccess && !isWall && !highlightColor && (
        <mesh position={[0, 0.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.3, 0.35, 32]} />
          <meshBasicMaterial color={'#e11d48'} transparent opacity={0.3} />
        </mesh>
      )}

      {/* Valid Spawn Indicator */}
      {isValidSpawn && !isWall && (
        <mesh position={[0, 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.8, 0.8]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.45} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Destination Preview Marker */}
      {isDestination && !isWall && (
        <group position={[0, 0.2, 0]}>
          {/* Pulse Ring */}
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.3, 0.4, 32]} />
            <meshBasicMaterial color={isDestinationValid ? '#06b6d4' : '#ef4444'} transparent opacity={0.8} side={THREE.DoubleSide} />
          </mesh>

          {/* Icon */}
          <Billboard position={[0, 0.5, 0]}>
            {isDestinationValid ? (
              <Text fontSize={0.4} color="#06b6d4" outlineWidth={0.02} outlineColor="white">
                ⚑
              </Text>
            ) : (
              <Text fontSize={0.4} color="#ef4444" outlineWidth={0.02} outlineColor="white">
                ✕
              </Text>
            )}
          </Billboard>
        </group>
      )}

      {/* Coordinate text removed for clean visual style */}
    </group>
  );
};

const TileMesh = React.memo(TileMeshInner);

const DamageText: React.FC<{ text: string, color: string, icon?: string }> = ({ text, color, icon }) => {
  const billboardRef = useRef<THREE.Group>(null);
  const textRef = useRef<any>(null);
  const opacityRef = useRef(1);
  const yOffsetRef = useRef(0);
  const [alive, setAlive] = useState(true);

  useFrame((state, delta) => {
    opacityRef.current = Math.max(0, opacityRef.current - delta * 0.8);
    yOffsetRef.current += delta * 0.8;
    if (billboardRef.current) {
      billboardRef.current.position.y = 1.5 + yOffsetRef.current;
    }
    if (textRef.current) {
      textRef.current.fillOpacity = opacityRef.current;
      textRef.current.outlineOpacity = opacityRef.current;
    }
    if (opacityRef.current <= 0 && alive) setAlive(false);
  });

  if (!alive) return null;

  return (
    <Billboard ref={billboardRef} position={[0, 1.5, 0]}>
      <Text ref={textRef} fontSize={0.4} color={color} outlineWidth={0.02} outlineColor="black" fillOpacity={1} outlineOpacity={1} fontWeight="bold">
        {icon ? `${icon} ${text}` : text}
      </Text>
    </Billboard>
  );
};

interface ShadowGhost {
  id: string;
  pos: THREE.Vector3;
  opacity: number;
}

const GhostModelWrapper: React.FC<{ opacity: number; children: React.ReactNode }> = ({ opacity, children }) => {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (groupRef.current) {
      groupRef.current.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          materials.forEach((m) => {
            m.transparent = true;
            m.opacity = opacity;
          });
        }
      });
    }
  });
  return <group ref={groupRef}>{children}</group>;
};

const UnitMeshInner: React.FC<{
  unit: PlacedUnit;
  tiles: Tile[];
  placedUnits: PlacedUnit[];
  width: number;
  height: number;
  isMine: boolean;
  isEnemy: boolean;
  isSelected: boolean;
  isHighlighted: boolean; // NEW PROP
  isBattlePhase: boolean;
  predictedDamage?: { targetId: string; damage: number; heal?: number; isLethal: boolean; bonusHit: boolean; newHp: number } | null;
  turnNumber?: number; // Added
  isHealPreview?: boolean; // Added
  usePreset?: boolean;
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } };
  mode?: '1v1' | '2v2';
  targetTiles?: Set<string>;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onHover: (pos: { x: number, y: number }) => void;
  chessMode?: boolean;
}> = ({ unit, tiles, placedUnits, width, height, isMine, isEnemy, isSelected, isHighlighted, isBattlePhase, predictedDamage, turnNumber, isHealPreview, usePreset, customCores, mode, targetTiles, onClick, onHover, chessMode = false }) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const hoverTimer = useRef<number | null>(null);

  const color = PLAYER_HEX_COLORS[unit.ownerId] || '#ffffff';
  const stats = UNIT_DATA[unit.type];

  // Refs for rendering without state updates in loop
  const groupRef = useRef<THREE.Group>(null);
  const visualRef = useRef<THREE.Group>(null); // For bobbing/sway animations
  const modelRotationRef = useRef<THREE.Group>(null); // For unit facing rotation
  const rotationInitialized = useRef(false); // Track if rotation has been initialized

  const isOnWall = useMemo(() => {
    const t = tiles.find(t => t.x === unit.x && t.y === unit.y);
    return t?.type === 'wall';
  }, [unit.x, unit.y, tiles]);

  // Position Ref
  const posRef = useRef(new THREE.Vector3(unit.x, isOnWall ? 1.6 : 0.1, unit.y));
  const _moveTargetVec = useMemo(() => new THREE.Vector3(), []);
  const _moveDirVec = useMemo(() => new THREE.Vector3(), []);

  const [moveQueue, setMoveQueue] = useState<{ x: number, y: number }[]>([]);
  const [floatingEffects, setFloatingEffects] = useState<{ id: string, text: string, color: string, icon?: string }[]>([]);
  const [dustParticles, setDustParticles] = useState<{ id: string, pos: THREE.Vector3, opacity: number, scale: number }[]>([]);

  const prevHpRef = useRef(unit.currentHp);
  const prevBuffsLength = useRef(unit.buffs.length);

  const [delayedHp, setDelayedHp] = useState(unit.currentHp);

  // Animation States
  const [teleporting, setTeleporting] = useState(false);
  const teleportTimer = useRef(0);
  const opacityRef = useRef(1);
  const [ghosts, setGhosts] = useState<ShadowGhost[]>([]);
  const targetPosRef = useRef<THREE.Vector3 | null>(null);

  // Heal Lock Logic
  const isHealLocked = useMemo(() => {
    if (!isHealPreview || unit.lastRejuvenatedTurn === undefined || turnNumber === undefined) return false;
    return turnNumber - unit.lastRejuvenatedTurn < 3;
  }, [isHealPreview, unit.lastRejuvenatedTurn, turnNumber]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    };
  }, []);

  // Initialize position on spawn/load safely
  useEffect(() => {
    const t = tiles.find(tile => tile.x === unit.x && tile.y === unit.y);
    const y = t?.type === 'wall' ? 1.6 : 0.1;
    // Snap if far away (spawn)
    if (posRef.current.distanceTo(_moveTargetVec.set(unit.x, y, unit.y)) > 4) {
      posRef.current.set(unit.x, y, unit.y);
    }
  }, []);

  // Initialize rotation to face opponent's side on spawn (only once)
  useEffect(() => {
    if (modelRotationRef.current && !rotationInitialized.current) {
      // Determine opponent's core position based on game mode
      let opponentCore: [number, number];

      if (mode === '2v2') {
        // In 2v2: Teams are (0,1) vs (2,3)
        // Team 1: players 0 and 1 (top)
        // Team 2: players 2 and 3 (bottom)
        if (unit.ownerId === 0 || unit.ownerId === 1) {
          // Team 1 faces toward Team 2's core (use player 2's core as reference)
          opponentCore = getCorePosition(2, width, height, usePreset, customCores);
        } else {
          // Team 2 faces toward Team 1's core (use player 0's core as reference)
          opponentCore = getCorePosition(0, width, height, usePreset, customCores);
        }
      } else {
        // 1v1: Direct opponent
        const opponentId = unit.ownerId === 0 ? 1 : 0;
        opponentCore = getCorePosition(opponentId, width, height, usePreset, customCores);
      }

      // Calculate direction vector from unit to opponent core
      const dx = opponentCore[0] - unit.x;
      const dz = opponentCore[1] - unit.y; // unit.y maps to Z in Three.js

      // Calculate rotation angle to face opponent
      // In Three.js: rotation.y = 0 means facing +Z direction
      // Math.atan2(dx, dz) calculates angle to face target
      let targetRotation = Math.atan2(dx, dz);

      // Set rotation immediately on spawn - ensure no random rotation
      modelRotationRef.current.rotation.y = targetRotation;
      rotationInitialized.current = true;
    }
  }, [unit.x, unit.y, width, height, usePreset, customCores, mode, unit.ownerId]);

  // HP Changes
  useEffect(() => {
    if (unit.currentHp < prevHpRef.current) {
      const dmg = prevHpRef.current - unit.currentHp;
      const id = Math.random().toString();
      setFloatingEffects(prev => [...prev, { id, text: `-${dmg}`, color: '#ef4444' }]);
      setTimeout(() => setFloatingEffects(prev => prev.filter(e => e.id !== id)), 1500);
    } else if (unit.currentHp > prevHpRef.current) {
      const heal = unit.currentHp - prevHpRef.current;
      const id = Math.random().toString();
      setFloatingEffects(prev => [...prev, { id, text: `+${heal}`, color: '#22c55e', icon: '✚' }]);
      setTimeout(() => setFloatingEffects(prev => prev.filter(e => e.id !== id)), 1500);
    }
    prevHpRef.current = unit.currentHp;
  }, [unit.currentHp]);

  // Buff Detection (New Buff Added)
  useEffect(() => {
    if (unit.buffs.length > prevBuffsLength.current) {
      const newBuff = unit.buffs[unit.buffs.length - 1];
      const id = Math.random().toString();
      let text = "Buffed!";
      let col = "#facc15";

      if (newBuff.type === 'damage_boost') text = "Rallied!";
      if (newBuff.type === 'shield') { text = "Shielded!"; col = "#60a5fa"; }
      if (newBuff.type === 'stun') { text = "Stunned!"; col = "#94a3b8"; }
      if (newBuff.type === 'extract') { text = "Marked!"; col = "#a855f7"; }
      if (newBuff.type === 'slow') { text = "Slowed!"; col = "#cbd5e1"; }

      setFloatingEffects(prev => [...prev, { id, text, color: col }]);
      setTimeout(() => setFloatingEffects(prev => prev.filter(e => e.id !== id)), 2000);
    }
    prevBuffsLength.current = unit.buffs.length;
  }, [unit.buffs]);

  // Bash Animation State
  const bashTimeRef = useRef(0);
  const isBashingRef = useRef(false);

  // Monitor for Bash Trigger
  useEffect(() => {
    if (unit.lastMovementType === 'perform_bash') {
      isBashingRef.current = true;
      bashTimeRef.current = 0;
    } else {
      isBashingRef.current = false;
    }
  }, [unit.lastMovementType]);

  // Crimson Drain Animation State
  const crimsonDrainTimeRef = useRef(0);
  const isCrimsonDrainingRef = useRef(false);

  // Monitor for Crimson Drain Trigger
  useEffect(() => {
    if (unit.lastMovementType === 'perform_crimson_drain') {
      isCrimsonDrainingRef.current = true;
      crimsonDrainTimeRef.current = 0;
    } else {
      isCrimsonDrainingRef.current = false;
    }
  }, [unit.lastMovementType]);

  // Commander Attack Animation State
  const commanderAttackTimeRef = useRef(0);
  const isCommanderAttackingRef = useRef(false);

  // Monitor for Commander Attack Trigger
  useEffect(() => {
    if (unit.lastMovementType === 'perform_commander_attack') {
      isCommanderAttackingRef.current = true;
      commanderAttackTimeRef.current = 0;
    } else {
      isCommanderAttackingRef.current = false;
    }
  }, [unit.lastMovementType]);

  // Movement & Teleport Logic - Queue Generation
  useEffect(() => {
    // If we have a teleport event
    if (unit.lastMovementType === 'teleport') {
      setTeleporting(true);
      teleportTimer.current = 0;
      const targetIsWall = tiles.find(t => t.x === unit.x && t.y === unit.y)?.type === 'wall';
      const targetBaseY = targetIsWall ? 1.6 : 0.1;
      targetPosRef.current = new THREE.Vector3(unit.x, targetBaseY, unit.y);
      setMoveQueue([]); // Clear regular move queue
    } else {
      // Calculate Path for Regular Movement
      // Start from current visual tile rounded to integer
      const startX = Math.round(posRef.current.x);
      const startY = Math.round(posRef.current.z);

      // Only queue if we aren't already there
      if (startX !== unit.x || startY !== unit.y) {
        const otherUnits = placedUnits.filter(u => u.id !== unit.id);
        // Skip pathfinding if knockback (straight line)
        if (unit.lastMovementType === 'knockback') {
          setMoveQueue([{ x: unit.x, y: unit.y }]);
        } else {
          const path = getPath(startX, startY, unit.x, unit.y, tiles, otherUnits, width, height);
          if (path.length > 0) {
            setMoveQueue(path);
          } else {
            setMoveQueue([{ x: unit.x, y: unit.y }]);
          }
        }
      }
    }
  }, [unit.x, unit.y, unit.lastMovementType, tiles, width, height]);

  // Main Animation Loop
  useFrame((state, delta) => {
    // HP Bar Smooth
    if (delayedHp > unit.currentHp) setDelayedHp(prev => Math.max(unit.currentHp, prev - delta * 10));
    else setDelayedHp(unit.currentHp);

    // -- BASH ANIMATION --
    if (isBashingRef.current && visualRef.current) {
      bashTimeRef.current += delta;
      const t = bashTimeRef.current;

      // Ensure unit faces target during bash - find adjacent enemy unit
      if (modelRotationRef.current && t < 0.5) {
        const targetUnit = placedUnits.find(u => u.ownerId !== unit.ownerId && getManhattanDistance(unit.x, unit.y, u.x, u.y) === 1);
        if (targetUnit) {
          // Calculate direction to target
          const dx = targetUnit.x - unit.x;
          const dz = targetUnit.y - unit.y;
          const targetRot = Math.atan2(dx, dz);

          // Smoothly rotate to face target during bash
          let rotDiff = targetRot - modelRotationRef.current.rotation.y;
          while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
          while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
          modelRotationRef.current.rotation.y += rotDiff * delta * 15; // Fast rotation during bash
        }
      }

      // Total duration ~0.4s
      // 0.0-0.15: Lean back (Anticipation)
      // 0.15-0.25: Surge Forward (Bash)
      // 0.25-0.4: Return to idle
      if (t < 0.15) {
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, -0.4, delta * 15);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, -0.2, delta * 10);
      } else if (t < 0.25) {
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0.5, delta * 30);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0.6, delta * 30);
      } else if (t < 0.5) {
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0, delta * 5);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0, delta * 5);
      } else {
        isBashingRef.current = false; // Reset
      }
    }

    // -- CRIMSON DRAIN ANIMATION (Assassin only) --
    if (isCrimsonDrainingRef.current && visualRef.current && unit.type === 'Assassin') {
      crimsonDrainTimeRef.current += delta;
      const t = crimsonDrainTimeRef.current;

      // Ensure unit faces target during drain
      if (modelRotationRef.current && t < 0.8) {
        const targetUnit = placedUnits.find(u => u.ownerId !== unit.ownerId && getManhattanDistance(unit.x, unit.y, u.x, u.y) === 1);
        if (targetUnit) {
          const dx = targetUnit.x - unit.x;
          const dz = targetUnit.y - unit.y;
          const targetRot = Math.atan2(dx, dz);

          let rotDiff = targetRot - modelRotationRef.current.rotation.y;
          while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
          while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
          modelRotationRef.current.rotation.y += rotDiff * delta * 10;
        }
      }

      // Total duration ~0.8s
      // 0.0-0.2: Lean forward (predatory pose)
      // 0.2-0.6: Hold pose (draining)
      // 0.6-0.8: Return to idle
      if (t < 0.2) {
        // Lean forward - rotate forward and lower slightly
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0.6, delta * 8);
        visualRef.current.position.y = THREE.MathUtils.lerp(visualRef.current.position.y, -0.15, delta * 8);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0.3, delta * 8);
      } else if (t < 0.6) {
        // Hold predatory pose
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0.6, delta * 5);
        visualRef.current.position.y = THREE.MathUtils.lerp(visualRef.current.position.y, -0.15, delta * 5);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0.3, delta * 5);
      } else if (t < 0.8) {
        // Return to idle
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0, delta * 5);
        visualRef.current.position.y = THREE.MathUtils.lerp(visualRef.current.position.y, 0, delta * 5);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0, delta * 5);
      } else {
        isCrimsonDrainingRef.current = false; // Reset
      }
    }

    // -- COMMANDER ATTACK ANIMATION --
    if (isCommanderAttackingRef.current && visualRef.current && unit.type === 'Commander') {
      commanderAttackTimeRef.current += delta;
      const t = commanderAttackTimeRef.current;

      // Ensure unit faces target during attack
      if (modelRotationRef.current && t < 0.5) {
        const targetUnit = placedUnits.find(u => u.ownerId !== unit.ownerId && getManhattanDistance(unit.x, unit.y, u.x, u.y) === 1);
        if (targetUnit) {
          const dx = targetUnit.x - unit.x;
          const dz = targetUnit.y - unit.y;
          const targetRot = Math.atan2(dx, dz);

          let rotDiff = targetRot - modelRotationRef.current.rotation.y;
          while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
          while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
          modelRotationRef.current.rotation.y += rotDiff * delta * 15; // Fast rotation
        }
      }

      // Total duration ~0.5s
      // 0.0-0.15: Pull arm/weapon back (charging pose)
      // 0.15-0.25: Anticipation pause
      // 0.25-0.35: Fast forward strike
      // 0.35-0.5: Return to idle
      if (t < 0.15) {
        // Pull arm back - rotate body back, arm back
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, -0.3, delta * 12);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, -0.15, delta * 12);
      } else if (t < 0.25) {
        // Anticipation pause - hold charging pose
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, -0.3, delta * 8);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, -0.15, delta * 8);
      } else if (t < 0.35) {
        // Fast forward strike - strong body movement forward
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0.4, delta * 25);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0.4, delta * 25);
      } else if (t < 0.5) {
        // Return to idle - smooth blend
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0, delta * 8);
        visualRef.current.position.z = THREE.MathUtils.lerp(visualRef.current.position.z, 0, delta * 8);
      } else {
        isCommanderAttackingRef.current = false; // Reset
      }
    }

    // -- ATTACK/ABILITY CAST FACING --
    if (unit.lastMovementType === 'face_target' && modelRotationRef.current) {
      // Find target position from stored faceTargetPosition, targetTiles, or nearest enemy unit
      let targetX = unit.x;
      let targetY = unit.y;

      // First priority: use stored target position (most accurate for attacks)
      if (unit.faceTargetPosition) {
        targetX = unit.faceTargetPosition.x;
        targetY = unit.faceTargetPosition.y;
      }
      // Second priority: try to find target from targetTiles (attack/ability target area)
      else if (targetTiles && targetTiles.size > 0) {
        // For attacks, prefer tiles with enemy units on them
        const tilesWithEnemies: { x: number, y: number }[] = [];
        targetTiles.forEach(tileKey => {
          const [x, y] = tileKey.split(',').map(Number);
          const enemyOnTile = placedUnits.find(u => u.x === x && u.y === y && u.ownerId !== unit.ownerId);
          if (enemyOnTile) {
            tilesWithEnemies.push({ x, y });
          }
        });

        if (tilesWithEnemies.length > 0) {
          // Use enemy unit positions if available (more accurate for attacks)
          let sumX = 0, sumY = 0;
          tilesWithEnemies.forEach(t => {
            sumX += t.x;
            sumY += t.y;
          });
          targetX = sumX / tilesWithEnemies.length;
          targetY = sumY / tilesWithEnemies.length;
        } else {
          // Calculate center of target tiles (for abilities with area effects)
          let sumX = 0, sumY = 0, count = 0;
          targetTiles.forEach(tileKey => {
            const [x, y] = tileKey.split(',').map(Number);
            sumX += x;
            sumY += y;
            count++;
          });
          if (count > 0) {
            targetX = sumX / count;
            targetY = sumY / count;
          }
        }
      } else {
        // Fallback: find nearest enemy unit (for attacks without targetTiles set)
        const enemies = placedUnits.filter(u => u.ownerId !== unit.ownerId);
        if (enemies.length > 0) {
          let nearest = enemies[0];
          let minDist = getManhattanDistance(unit.x, unit.y, nearest.x, nearest.y);
          enemies.forEach(e => {
            const dist = getManhattanDistance(unit.x, unit.y, e.x, e.y);
            if (dist < minDist) {
              minDist = dist;
              nearest = e;
            }
          });
          targetX = nearest.x;
          targetY = nearest.y;
        } else {
          // Final fallback: rotate toward opponent core
          const opponentCore = getCorePosition(unit.ownerId === 0 ? 1 : 0, width, height, usePreset, customCores);
          targetX = opponentCore[0];
          targetY = opponentCore[1];
        }
      }

      // Calculate direction to target
      const dx = targetX - unit.x;
      const dz = targetY - unit.y;
      // Calculate rotation to face target (match spawn orientation)
      let targetRot = Math.atan2(dx, dz);

      // Smooth rotation (0.15s settle time)
      let rotDiff = targetRot - modelRotationRef.current.rotation.y;
      while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
      while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
      modelRotationRef.current.rotation.y += rotDiff * delta * 6.67; // ~6.67 = 1/0.15 for 0.15s settle
    }

    // -- TELEPORT ANIMATION --
    else if (teleporting && targetPosRef.current) {
      teleportTimer.current += delta;
      const t = teleportTimer.current;

      // Phase 1: Fade Out
      if (t < 0.2) {
        opacityRef.current = 1 - (t / 0.2);
      }
      // Phase 2: Move & Spawn Ghosts
      else if (t < 0.25) {
        if (posRef.current.distanceTo(targetPosRef.current) > 0.1) {
          const oldPos = posRef.current.clone();
          const newPos = targetPosRef.current.clone();

          const ghost1Pos = oldPos.clone().sub(newPos);
          const ghost2Pos = oldPos.clone().lerp(newPos, 0.5).sub(newPos);
          const ghost3Pos = oldPos.clone().lerp(newPos, 0.8).sub(newPos);

          setGhosts([
            { id: 'g1', pos: ghost1Pos, opacity: 0.6 },
            { id: 'g2', pos: ghost2Pos, opacity: 0.4 },
            { id: 'g3', pos: ghost3Pos, opacity: 0.2 }
          ]);

          posRef.current.copy(newPos);
        }
        opacityRef.current = 0;
      }
      // Phase 3: Fade In
      else if (t < 0.6) {
        opacityRef.current = (t - 0.25) / 0.35;
      }
      else {
        setTeleporting(false);
        opacityRef.current = 1;
        targetPosRef.current = null;
      }
    }
    // -- REGULAR MOVEMENT --
    else if (moveQueue.length > 0) {
      const target = moveQueue[0];
      const targetIsWall = tiles.find(t => t.x === target.x && t.y === target.y)?.type === 'wall';
      const targetHeight = targetIsWall ? 1.6 : 0.1;
      _moveTargetVec.set(target.x, targetHeight, target.y);

      _moveDirVec.copy(_moveTargetVec).sub(posRef.current);
      const dist = _moveDirVec.length();
      _moveDirVec.normalize();
      const dir = _moveDirVec;

      // Speed settings
      let speed = 6 * delta;
      if (unit.lastMovementType === 'dash') speed = 25 * delta;
      if (unit.lastMovementType === 'jump') speed = 8 * delta;
      if (unit.lastMovementType === 'knockback') speed = 15 * delta; // Fast slide

      // --- Knight Charge Strike Logic (Lean & Dust) ---
      if (unit.type === 'Knight' && unit.lastMovementType === 'dash') {
        if (visualRef.current) visualRef.current.rotation.x = 0.4; // Forward Lean
        if (Math.random() < 0.4) {
          setDustParticles(prev => [...prev, {
            id: Math.random().toString(),
            pos: posRef.current.clone(),
            opacity: 0.8,
            scale: 0.2
          }]);
        }
        if (Math.random() < 0.3) {
          const ghostPos = posRef.current.clone();
          setGhosts(prev => [...prev, { id: Math.random().toString(), pos: ghostPos, opacity: 0.3 }]);
        }
      }

      // --- Knockback Visuals ---
      if (unit.lastMovementType === 'knockback' && visualRef.current) {
        // Tilt backward to simulate being hit
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, -0.5, delta * 10);
        if (Math.random() < 0.2) {
          setDustParticles(prev => [...prev, {
            id: Math.random().toString(),
            pos: posRef.current.clone(),
            opacity: 0.5,
            scale: 0.2
          }]);
        }
      }

      if (dist < speed) {
        // Arrived at node
        posRef.current.copy(_moveTargetVec);
        setMoveQueue(prev => prev.slice(1)); // Pop queue

        // Reset animations when stopped
        if (visualRef.current) {
          visualRef.current.rotation.z = 0;
          visualRef.current.rotation.x = 0; // Reset lean
          visualRef.current.position.y = 0;
        }
      } else {
        // Move
        posRef.current.add(dir.multiplyScalar(speed));

        // Face direction (Skip for knockback to keep facing forward while sliding back)
        // UPDATE: We now rotate modelRotationRef instead of groupRef to avoid rotating the team ring
        if (modelRotationRef.current && unit.lastMovementType !== 'knockback' && unit.lastMovementType !== 'face_target') {
          // Calculate rotation to face movement direction (match spawn orientation)
          let targetRot = Math.atan2(dir.x, dir.z);
          let rotDiff = targetRot - modelRotationRef.current.rotation.y;
          while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
          while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
          modelRotationRef.current.rotation.y += rotDiff * delta * 10;
        }

        // Walking Animation (Bob & Sway)
        if (unit.lastMovementType === 'walk' && visualRef.current) {
          const walkCycle = state.clock.elapsedTime * 15;
          visualRef.current.position.y = Math.abs(Math.sin(walkCycle)) * 0.15;
          visualRef.current.rotation.z = Math.cos(walkCycle) * 0.1; // Side tilt
        }
      }
    }
    // -- IDLE --
    else {
      // Idle Animation (Breathing)
      if (visualRef.current && !isBashingRef.current && !isCrimsonDrainingRef.current && !isCommanderAttackingRef.current) {
        visualRef.current.position.y = Math.sin(state.clock.elapsedTime * 2 + unit.x) * 0.03;
        visualRef.current.rotation.x = THREE.MathUtils.lerp(visualRef.current.rotation.x, 0, delta * 5); // Smooth reset lean
      }
    }

    // Apply PosRef to Mesh
    if (groupRef.current) {
      groupRef.current.position.copy(posRef.current);

      const targetOpacity = opacityRef.current;
      // Update opacity for unit model parts
      if (visualRef.current) {
        visualRef.current.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach(m => {
              m.transparent = true;
              m.opacity = targetOpacity;
            });
          }
        });
      }
    }

    // Update Ghosts
    if (ghosts.length > 0) {
      setGhosts(prev => prev.map(g => ({ ...g, opacity: Math.max(0, g.opacity - delta * 2.5) })).filter(g => g.opacity > 0));
    }
    // Update Dust
    if (dustParticles.length > 0) {
      setDustParticles(prev => prev.map(d => ({
        ...d,
        opacity: d.opacity - delta * 1.5,
        scale: d.scale + delta * 1.5
      })).filter(d => d.opacity > 0));
    }
  });

  const handlePointerOver = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (onHover) onHover({ x: unit.x, y: unit.y });

    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setShowTooltip(true), 700);
  };
  const handlePointerOut = () => {
    setShowTooltip(false);
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };

  const currentHpPercent = Math.max(0, unit.currentHp / unit.maxHp);
  const delayedHpPercent = Math.max(0, delayedHp / unit.maxHp);
  const shieldAmount = unit.buffs.find(b => b.type === 'shield')?.value || 0;
  const shieldPercent = Math.min(1, shieldAmount / unit.maxHp);

  const teamRingColor = unit.ownerId === 0 ? '#3A7DFF' : '#FF4A4A';
  const ringScale = isSelected ? 1.1 : 1.0;
  const ringOpacity = isSelected ? 0.9 : 0.6;

  // Predict Bar Calculation
  // If predictedDamage exists and targets this unit, show it on bar
  const predDmg = (predictedDamage && predictedDamage.targetId === unit.id) ? predictedDamage.damage : 0;
  const predHeal = (predictedDamage && predictedDamage.targetId === unit.id) ? predictedDamage.heal : 0;
  const predHp = (predictedDamage && predictedDamage.targetId === unit.id) ? predictedDamage.newHp : unit.currentHp;
  const predPercent = Math.max(0, predHp / unit.maxHp);
  const isLethal = predHp === 0 && predDmg > 0;

  return (
    <group ref={groupRef} position={[unit.x, 0.1, unit.y]}>
      {/* Note: Initial position is just fallback, useFrame overwrites it immediately via posRef */}

      {floatingEffects.map(effect => (
        <DamageText key={effect.id} text={effect.text} color={effect.color} icon={effect.icon} />
      ))}

      {/* Team Ring (Replaces Halo) */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.05, 0]}
        scale={ringScale}
      >
        <circleGeometry args={[0.42, 32]} />
        <meshBasicMaterial
          color={teamRingColor}
          transparent
          opacity={ringOpacity}
          depthWrite={false}
        />
      </mesh>

      {/* HUD Hover Highlight Ring */}
      {isHighlighted && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
          <ringGeometry args={[0.5, 0.55, 32]} />
          <meshBasicMaterial color="white" transparent opacity={0.8} />
        </mesh>
      )}

      {/* Heavenly Light (Selection) */}
      {isSelected && (
        <group position={[0, 5, 0]}>
          <SpotLight
            position={[0, 0, 0]}
            target-position={[0, -5, 0]}
            angle={0.3}
            penumbra={0.5}
            intensity={2}
            color="#fcd34d" // Amber-300
            castShadow
          />
          {/* Light Shaft Visual */}
          <mesh position={[0, -2.5, 0]}>
            <cylinderGeometry args={[0.1, 0.8, 5, 16, 1, true]} />
            <meshBasicMaterial color="#fcd34d" transparent opacity={0.15} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        </group>
      )}

      {/* Heal Lock Icon */}
      {isHealLocked && (
        <Billboard position={[0, 1.8, 0]}>
          <Text fontSize={0.5} color="#ef4444" outlineWidth={0.05} outlineColor="black">
            🔒
          </Text>
        </Billboard>
      )}

      {/* Buff Tile Promotion Crown/Aura */}
      {unit.hasBuffTilePromotion && (
        <group>
          {/* Crown Icon */}
          <Billboard position={[0, 2.2, 0]}>
            <Text fontSize={0.6} color={unit.ownerId === 0 ? '#3B82F6' : '#EF4444'} outlineWidth={0.05} outlineColor="white">
              👑
            </Text>
          </Billboard>
          {/* Aura Ring */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.1, 0]}>
            <ringGeometry args={[0.55, 0.6, 32]} />
            <meshBasicMaterial
              color={unit.ownerId === 0 ? '#3B82F6' : '#EF4444'}
              transparent
              opacity={0.4 + Math.sin(Date.now() / 500) * 0.2}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      )}

      {/* Dust Particles */}
      {dustParticles.map(d => (
        <mesh key={d.id} position={d.pos.clone().sub(posRef.current)} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[d.scale, 8]} />
          <meshBasicMaterial color="#e5e7eb" transparent opacity={d.opacity} />
        </mesh>
      ))}

      {/* Ghost Trails */}
      {ghosts.map(g => (
        <group key={g.id} position={g.pos.clone().sub(posRef.current)}>
          <GhostModelWrapper opacity={g.opacity}>
            <UnitModel type={unit.type} color={color} />
          </GhostModelWrapper>
        </group>
      ))}

      {/* Unit Visuals - Rotated via modelRotationRef */}
      <group ref={modelRotationRef}>
        <group
          ref={visualRef}
          onClick={onClick}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
        >
          <UnitModel
            type={unit.type}
            color={color}
            isWalking={unit.lastMovementType === 'walk'}
            isMoving={moveQueue.length > 0}
          />
        </group>
      </group>

      {/* Floating Icon */}
      <Billboard position={[0, 1.2, 0]}>
        <Text
          fontSize={0.6}
          color="white"
          outlineWidth={0.04}
          outlineColor="#000000"
          anchorY="middle"
          fillOpacity={opacityRef.current}
          outlineOpacity={opacityRef.current}
        >
          {stats.icon}
        </Text>
      </Billboard>

      {/* PREDICTION FLOATING TEXT */}
      {predictedDamage && predictedDamage.targetId === unit.id && (
        <Billboard position={[0, 2.8, 0]}>
          {predHeal ? (
            <Text fontSize={0.35} color="#4ade80" outlineWidth={0.04} outlineColor="black" fontWeight="bold">
              +{predHeal} HP
            </Text>
          ) : (
            <Text fontSize={0.35} color={isLethal ? "#ef4444" : "#fcd34d"} outlineWidth={0.04} outlineColor="black" fontWeight="bold">
              {isLethal ? "LETHAL" : `-${predDmg} HP`}
            </Text>
          )}

          <Text position={[0, -0.35, 0]} fontSize={0.25} color="#94a3b8" outlineWidth={0.03} outlineColor="black">
            {`${unit.currentHp} → ${predHp}`}
          </Text>
          {predictedDamage.bonusHit && (
            <Text position={[0, 0.4, 0]} fontSize={0.25} color="#facc15" outlineWidth={0.03} outlineColor="black">
              (Wall Hit!)
            </Text>
          )}
        </Billboard>
      )}

      {isBattlePhase && (
        <Billboard position={[0, 1.6, 0]}>
          <group position={[0, 0, 0]} scale={[1, opacityRef.current, 1]}>
            {/* BG */}
            <mesh position={[0, 0, 0]}><planeGeometry args={[1, 0.15]} /><meshBasicMaterial color="#1f2937" transparent opacity={opacityRef.current} /></mesh>

            {/* Delayed Red Bar */}
            <mesh position={[-0.5 + (delayedHpPercent / 2), 0, 0.01]}><planeGeometry args={[delayedHpPercent, 0.12]} /><meshBasicMaterial color="#f87171" transparent opacity={opacityRef.current} /></mesh>

            {/* Current HP Green Bar */}
            <mesh position={[-0.5 + (currentHpPercent / 2), 0, 0.02]}><planeGeometry args={[currentHpPercent, 0.12]} /><meshBasicMaterial color="#22c55e" transparent opacity={opacityRef.current} /></mesh>

            {/* Prediction Ghost Bar (Flash Red for Dmg, Green for Heal) */}
            {predDmg > 0 && (
              <mesh position={[-0.5 + (currentHpPercent / 2) + ((predPercent - currentHpPercent) / 2), 0, 0.03]}>
                <planeGeometry args={[Math.abs(currentHpPercent - predPercent), 0.12]} />
                <meshBasicMaterial color="#ef4444" transparent opacity={opacityRef.current * 0.8} />
              </mesh>
            )}
            {predHeal > 0 && (
              <mesh position={[-0.5 + (currentHpPercent) + ((predPercent - currentHpPercent) / 2), 0, 0.03]}>
                <planeGeometry args={[Math.abs(predPercent - currentHpPercent), 0.12]} />
                <meshBasicMaterial color="#4ade80" transparent opacity={opacityRef.current * 0.8} />
              </mesh>
            )}

            {shieldAmount > 0 && (<mesh position={[-0.5 + currentHpPercent + (shieldPercent / 2), 0, 0.03]}><planeGeometry args={[shieldPercent, 0.12]} /><meshBasicMaterial color="#3b82f6" transparent opacity={opacityRef.current} /></mesh>)}
          </group>
        </Billboard>
      )}
      {showTooltip && (
        <Html position={[0, 2.5, 0]} center zIndexRange={[100, 0]}>
          <div className="bg-slate-900/95 text-white text-xs p-3 rounded-lg w-52 backdrop-blur-sm border border-slate-600 shadow-xl pointer-events-none">
            <div className="flex items-center gap-2 mb-2 border-b border-slate-700 pb-1">
              <span className="text-lg">{stats.icon}</span>
              <span className="font-bold text-emerald-400 text-sm">{unit.type}</span>
            </div>
            <div className="space-y-1 mb-2">
              <div className="flex justify-between"><span className="text-slate-400">HP</span><span className="font-mono">{unit.currentHp}/{unit.maxHp}</span></div>
              {unit.lastRejuvenatedTurn !== undefined && (<div className="flex justify-between text-yellow-400"><span>Heal Lock</span><span className="font-mono">T:{unit.lastRejuvenatedTurn}</span></div>)}
              {shieldAmount > 0 && (<div className="flex justify-between text-blue-400"><span>Shield</span><span className="font-mono">+{shieldAmount}</span></div>)}
            </div>
            {unit.buffs.length > 0 && (
              <div className="mb-2">
                <span className="text-[10px] text-slate-500 uppercase font-bold">Effects</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {unit.buffs.map((b, i) => (
                    <span key={i} className="px-1.5 py-0.5 bg-blue-900/50 text-blue-300 rounded text-[10px] border border-blue-800">{b.type.replace('_', ' ')} ({b.value})</span>
                  ))}
                </div>
              </div>
            )}
            {stats.abilities.map((ability, idx) => {
              const cd = unit.abilityCooldowns[idx] || 0;
              return (
                <div key={idx} className="text-[10px] bg-slate-800 p-1.5 rounded border border-slate-700 mb-1 last:mb-0">
                  <div className="flex justify-between mb-0.5"><span className="text-amber-400 font-bold">{ability.name}</span><span className={cd > 0 ? "text-red-400" : "text-green-400"}>{cd > 0 ? `CD: ${cd}` : "READY"}</span></div>
                </div>
              );
            })}
          </div>
        </Html>
      )}
    </group>
  );
};

const UnitMesh = React.memo(UnitMeshInner);

// -- Camera Control Rig --
const CameraRig: React.FC<{
  centerX: number,
  centerZ: number,
  currentPlayerId: number | undefined,
  shakeIntensity: number,
  width: number,
  height: number,
  usePreset?: boolean,
  customCores?: { p1: { x: number, y: number }, p2: { x: number, y: number } },
  mode?: '1v1' | '2v2'
}> = ({ centerX, centerZ, currentPlayerId, shakeIntensity, width, height, usePreset, customCores, mode }) => {
  const { camera, controls } = useThree();
  const targetPos = useRef(new THREE.Vector3(centerX, 12, centerZ + 8));
  const targetLookAt = useRef(new THREE.Vector3(centerX, 0, centerZ));
  const isAnimating = useRef(false);
  const previousPlayerId = useRef<number | undefined>(undefined);
  const lerpSpeed = useRef(2.5);
  const targetAzimuth = useRef(0);
  const targetPolar = useRef(Math.PI / 3); // 60 degrees default
  const isRotating = useRef(false);
  const rotationSpeed = useRef(5.0); // Rotation speed multiplier

  // Smooth shake decay
  const currentShake = useRef(0);
  const baseCameraPosition = useRef(new THREE.Vector3());
  const shakeOffset = useRef(new THREE.Vector3());

  // Calculate enemy core position to face
  const getEnemyCorePosition = useMemo(() => {
    if (currentPlayerId === undefined) return [centerX, centerZ];

    let enemyCore: [number, number];
    if (mode === '2v2') {
      // In 2v2: Teams are (0,1) vs (2,3)
      if (currentPlayerId === 0 || currentPlayerId === 1) {
        // Team 1 faces toward Team 2's core (use player 2's core)
        enemyCore = getCorePosition(2, width, height, usePreset, customCores);
      } else {
        // Team 2 faces toward Team 1's core (use player 0's core)
        enemyCore = getCorePosition(0, width, height, usePreset, customCores);
      }
    } else {
      // 1v1: Direct opponent
      const opponentId = currentPlayerId === 0 ? 1 : 0;
      enemyCore = getCorePosition(opponentId, width, height, usePreset, customCores);
    }
    return enemyCore;
  }, [currentPlayerId, width, height, usePreset, customCores, mode, centerX, centerZ]);

  // Initialize base camera position on mount and when player changes
  useEffect(() => {
    if (currentPlayerId !== undefined) {
      // Fixed isometric view: 20-25 degree angle from top, centered above board
      const isometricAngle = Math.PI / 7.5; // ~24 degrees from horizontal (66 degrees from vertical)
      const distance = Math.max(width, height) * 1.2; // Distance based on board size
      const cameraHeight = distance * Math.tan(Math.PI / 2 - isometricAngle);
      
      // Position camera above and behind to create isometric view
      let zOffset = -distance * Math.cos(isometricAngle);
      if (currentPlayerId === 1 || currentPlayerId === 3) {
        zOffset = distance * Math.cos(isometricAngle);
      }
      
      const initialPos = new THREE.Vector3(centerX, cameraHeight, centerZ + zOffset);
      baseCameraPosition.current.copy(initialPos);
      targetPos.current.copy(initialPos);
      camera.position.copy(initialPos);

      // Look at center of board
      const [enemyX, enemyZ] = getEnemyCorePosition;
      if (controls) {
        // @ts-ignore
        controls.target.set(centerX, 0, centerZ);
        // @ts-ignore
        controls.update();
      }
      targetLookAt.current.set(centerX, 0, centerZ);

      // Set fixed isometric angle
      targetAzimuth.current = currentPlayerId === 1 || currentPlayerId === 3 ? Math.PI : 0;
      targetPolar.current = Math.PI / 2 - isometricAngle; // Polar angle from vertical

      // Initialize rotation if controls exist
      if (controls) {
        // @ts-ignore
        if (controls.setAzimuthalAngle) {
          // @ts-ignore
          controls.setAzimuthalAngle(targetAzimuth.current);
        }
        // @ts-ignore
        if (controls.setPolarAngle) {
          // @ts-ignore
          controls.setPolarAngle(targetPolar.current);
        }
        // @ts-ignore
        controls.update();
      }
    } else {
      baseCameraPosition.current.copy(camera.position);
    }
  }, [currentPlayerId, centerX, centerZ, camera, controls, getEnemyCorePosition, width, height]);

  useEffect(() => {
    if (currentPlayerId === undefined) return;

    // Detect turn change
    const isTurnChange = previousPlayerId.current !== undefined && previousPlayerId.current !== currentPlayerId;
    const wasUndefined = previousPlayerId.current === undefined;
    previousPlayerId.current = currentPlayerId;

    // Default: P1 (0) & P3 (2) -> Top View (Z - 8)
    // Flip:    P2 (1) & P4 (3) -> Bottom View (Z + 8)
    let zOffset = -8;
    if (currentPlayerId === 1 || currentPlayerId === 3) {
      zOffset = 8;
    }

    const newTarget = new THREE.Vector3(centerX, 12, centerZ + zOffset);

    // Calculate enemy core position to look at
    const [enemyX, enemyZ] = getEnemyCorePosition;
    const newLookAt = new THREE.Vector3(enemyX, 0, enemyZ);

    // On turn change or initial load, perform 180-degree rotation
    if (isTurnChange || wasUndefined) {
      // Set target position and look-at
      targetPos.current.copy(newTarget);
      targetLookAt.current.copy(newLookAt);
      baseCameraPosition.current.copy(newTarget); // Update base position
      camera.position.copy(newTarget); // Snap camera immediately
      lerpSpeed.current = 5.0; // Faster animation on turn change
      isAnimating.current = true;

      // Get current azimuth angle
      let currentAzimuth = 0;
      if (controls && controls.getAzimuthalAngle) {
        // @ts-ignore
        currentAzimuth = controls.getAzimuthalAngle();
      }

      // For 180-degree rotation: add PI to current azimuth
      // This ensures smooth rotation from previous player's view
      if (isTurnChange) {
        // Rotate 180 degrees from current position
        targetAzimuth.current = currentAzimuth + Math.PI;
      } else {
        // Initial load: calculate angle to face enemy
        const directionToEnemy = new THREE.Vector3().subVectors(newLookAt, newTarget).normalize();
        targetAzimuth.current = Math.atan2(directionToEnemy.x, directionToEnemy.z) + Math.PI;
      }

      // Normalize azimuth to [-PI, PI]
      while (targetAzimuth.current > Math.PI) targetAzimuth.current -= Math.PI * 2;
      while (targetAzimuth.current < -Math.PI) targetAzimuth.current += Math.PI * 2;

      // Calculate polar angle (vertical rotation from horizontal)
      const directionToEnemy = new THREE.Vector3().subVectors(newLookAt, newTarget).normalize();
      const horizontalDist = Math.sqrt(directionToEnemy.x * directionToEnemy.x + directionToEnemy.z * directionToEnemy.z);
      targetPolar.current = Math.atan2(directionToEnemy.y, horizontalDist);

      // Clamp polar angle to reasonable bounds (between 0.1 and PI/2.2)
      targetPolar.current = Math.max(0.1, Math.min(Math.PI / 2.2, targetPolar.current));

      // If polar is too flat, use a default nice viewing angle
      if (targetPolar.current < 0.3) {
        targetPolar.current = Math.PI / 3; // 60 degrees default
      }

      // Use faster rotation speed on turn change for smooth 180-degree rotation
      rotationSpeed.current = 6.0;
      isRotating.current = true;

      // Update OrbitControls target to look at enemy core
      if (controls) {
        // @ts-ignore
        controls.target.set(newLookAt.x, newLookAt.y, newLookAt.z);
        // @ts-ignore
        controls.update();
      }
    } else if (targetPos.current.distanceTo(newTarget) > 0.5 || targetLookAt.current.distanceTo(newLookAt) > 0.5) {
      // Normal movement - slower animation (also check if look-at target changed)
      targetPos.current.copy(newTarget);
      targetLookAt.current.copy(newLookAt);
      lerpSpeed.current = 2.5;
      isAnimating.current = true;
    }
  }, [currentPlayerId, centerX, centerZ, controls, camera, getEnemyCorePosition]);

  useFrame((state, delta) => {
    // Update shake intensity smoothly
    currentShake.current = THREE.MathUtils.lerp(currentShake.current, shakeIntensity, delta * 10);

    // Apply camera movement
    if (isAnimating.current) {
      baseCameraPosition.current.lerp(targetPos.current, lerpSpeed.current * delta);

      // Update OrbitControls target to look at center
      if (controls) {
        // @ts-ignore
        const currentTarget = controls.target;
        currentTarget.lerp(targetLookAt.current, lerpSpeed.current * delta);
        // @ts-ignore
        controls.update();
      }

      // Check if we're close enough to target
      if (baseCameraPosition.current.distanceTo(targetPos.current) < 0.1) {
        isAnimating.current = false;
        lerpSpeed.current = 2.5; // Reset to normal speed
        baseCameraPosition.current.copy(targetPos.current);
      }

      // During animation, set camera position directly (OrbitControls will be overridden)
      camera.position.copy(baseCameraPosition.current);
    } else {
      // When not animating, let OrbitControls handle camera movement
      // Update base position from current camera position (accounting for shake)
      baseCameraPosition.current.copy(camera.position).sub(shakeOffset.current);
    }

    // Smoothly reset camera rotation when switching players (only during automatic rotation)
    // Once complete, allow players to freely rotate the camera
    if (isRotating.current && controls) {
      // @ts-ignore
      const currentAzimuth = controls.getAzimuthalAngle ? controls.getAzimuthalAngle() : 0;
      // @ts-ignore
      const currentPolar = controls.getPolarAngle ? controls.getPolarAngle() : Math.PI / 3;

      // Lerp azimuth angle with smooth interpolation
      let azimuthDiff = targetAzimuth.current - currentAzimuth;
      // Normalize to [-PI, PI] to find shortest rotation path
      while (azimuthDiff > Math.PI) azimuthDiff -= Math.PI * 2;
      while (azimuthDiff < -Math.PI) azimuthDiff += Math.PI * 2;

      // @ts-ignore
      if (controls.setAzimuthalAngle && Math.abs(azimuthDiff) > 0.01) {
        // Smooth interpolation for 180-degree rotation
        const rotationStep = azimuthDiff * delta * rotationSpeed.current;
        // @ts-ignore
        controls.setAzimuthalAngle(currentAzimuth + rotationStep);
      }

      // Lerp polar angle
      const polarDiff = targetPolar.current - currentPolar;
      // @ts-ignore
      if (controls.setPolarAngle && Math.abs(polarDiff) > 0.01) {
        // @ts-ignore
        controls.setPolarAngle(currentPolar + polarDiff * delta * rotationSpeed.current);
      }

      // @ts-ignore
      controls.update();

      // Check if rotation is complete
      // @ts-ignore
      const finalAzimuth = controls.getAzimuthalAngle ? controls.getAzimuthalAngle() : 0;
      // @ts-ignore
      const finalPolar = controls.getPolarAngle ? controls.getPolarAngle() : Math.PI / 3;
      if (Math.abs(targetAzimuth.current - finalAzimuth) < 0.01 &&
        Math.abs(targetPolar.current - finalPolar) < 0.01) {
        isRotating.current = false;
        // Reset rotation speed to default
        rotationSpeed.current = 5.0;
        // Once rotation is complete, update target angles to current angles
        // so future manual rotations aren't reset
        targetAzimuth.current = finalAzimuth;
        targetPolar.current = finalPolar;
      }
    }

    // Apply Shake offset (non-accumulating, temporary visual effect)
    if (currentShake.current > 0.01) {
      // Generate new shake offset each frame (temporary, doesn't accumulate)
      shakeOffset.current.set(
        (Math.random() - 0.5) * currentShake.current,
        (Math.random() - 0.5) * currentShake.current,
        (Math.random() - 0.5) * currentShake.current
      );

      // Apply shake as a temporary offset
      // If animating, apply to base position
      // If not animating, apply on top of current position (OrbitControls will handle it next frame)
      if (isAnimating.current) {
        camera.position.copy(baseCameraPosition.current).add(shakeOffset.current);
      } else {
        // When not animating, apply shake temporarily
        // OrbitControls updates happen before this, so we add shake after
        const posBeforeShake = baseCameraPosition.current.length() > 0
          ? baseCameraPosition.current.clone()
          : camera.position.clone().sub(shakeOffset.current);
        camera.position.copy(posBeforeShake).add(shakeOffset.current);
        // Update base position for next frame
        baseCameraPosition.current.copy(posBeforeShake);
      }
    } else {
      // No shake - reset offset
      shakeOffset.current.set(0, 0, 0);
      // If animating, use base position; otherwise let OrbitControls handle it
      if (isAnimating.current) {
        camera.position.copy(baseCameraPosition.current);
      }
      // When not animating and no shake, OrbitControls handles position naturally
    }
  });

  return null;
}

const PathLine: React.FC<{ path: { x: number, y: number }[], isValid: boolean }> = ({ path, isValid }) => {
  const points = useMemo(() => path.map(p => new THREE.Vector3(p.x, 0.2, p.y)), [path]);

  if (path.length < 2) return null;

  return (
    <Line
      points={points}
      color={isValid ? "#06b6d4" : "#ef4444"}
      lineWidth={3}
      dashed
      dashScale={2}
      gapSize={0.5}
      opacity={0.6}
      transparent
    />
  );
};

// Cartoon Board Gradient Background
const GradientBackground: React.FC = () => {
  const { scene, gl } = useThree();
  
  useEffect(() => {
    // Create gradient texture for background (lavender → sky blue)
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    
    // Create vertical gradient (lavender to sky blue)
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, '#E6E6FA'); // Lavender (top)
    gradient.addColorStop(1, '#87CEEB'); // Sky blue (bottom)
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    scene.background = texture;
    gl.setClearColor(new THREE.Color('#87CEEB'));
    
    return () => {
      scene.background = null;
    };
  }, [scene, gl]);
  
  return null;
};

// Simple Cartoon Bush - Soft pastel colors
const CartoonBush: React.FC<{ position: [number, number, number] }> = ({ position }) => {
  return (
    <group position={position}>
      {/* Bottom sphere */}
      <mesh position={[0, 0.15, 0]}>
        <sphereGeometry args={[0.25, 8, 6]} />
        <meshStandardMaterial color="#A8D5BA" roughness={0.9} />
        <Edges threshold={15} color="#6B9F7D" linewidth={1.2} />
      </mesh>
      {/* Top sphere */}
      <mesh position={[0, 0.35, 0]}>
        <sphereGeometry args={[0.18, 8, 6]} />
        <meshStandardMaterial color="#C8E6C9" roughness={0.9} />
        <Edges threshold={15} color="#6B9F7D" linewidth={1.2} />
      </mesh>
    </group>
  );
};

// Simple Cartoon Rock - Soft grey-blue
const CartoonRock: React.FC<{ position: [number, number, number], size?: number }> = ({ position, size = 0.2 }) => {
  return (
    <mesh position={position} rotation={[0, Math.random() * Math.PI, 0]}>
      <dodecahedronGeometry args={[size, 0]} />
      <meshStandardMaterial color="#B0C4DE" roughness={0.9} />
      <Edges threshold={15} color="#7B9AA2" linewidth={1.2} />
    </mesh>
  );
};

// Decorative Props Scattered Around Board
const BoardDecorations: React.FC<{ width: number, height: number }> = ({ width, height }) => {
  const props = useMemo(() => {
    const decorations: { type: 'bush' | 'rock', position: [number, number, number] }[] = [];
    const boardCenterX = width / 2;
    const boardCenterY = height / 2;
    const decorRadius = Math.max(width, height) / 2 + 1.5; // Outside board
    
    // Place decorations around the board perimeter
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const x = boardCenterX + Math.cos(angle) * decorRadius;
      const z = boardCenterY + Math.sin(angle) * decorRadius;
      const type = Math.random() > 0.5 ? 'bush' : 'rock';
      decorations.push({ type, position: [x, 0, z] });
    }
    
    return decorations;
  }, [width, height]);
  
  return (
    <group>
      {props.map((prop, i) => (
        prop.type === 'bush' 
          ? <CartoonBush key={i} position={prop.position} />
          : <CartoonRock key={i} position={prop.position} size={0.15 + Math.random() * 0.15} />
      ))}
    </group>
  );
};

const Board: React.FC<BoardProps> = ({
  tiles,
  width,
  height,
  placedUnits,
  currentPlayer,
  players,
  mode,
  usePreset,
  selectedUnitType,
  myPlayerId,
  isBattlePhase,
  highlightedTiles,
  targetTiles,
  errorTiles,
  aoePreviewTiles,
  selectedUnitId,
  highlightedUnitId,
  selectedAbilityIndex,
  actionMode,
  visualEffects,
  predictedDamage,
  destinationPreview,
  onTileClick,
  onHoverTile,
  onUnitRemove,
  onUnitClick,
  onEffectComplete,
  isReadOnly,
  isEditor,
  customCores,
  theme,
  showGridOutlines,
  turnNumber,
  showWalls = true,
  chessMode = false
}) => {
  const controlsRef = useRef<any>(null);

  const centerX = (width - 1) / 2;
  const centerZ = (height - 1) / 2;

  const p1CorePos = getCorePosition(0, width, height, usePreset, customCores);
  const p2CorePos = getCorePosition(1, width, height, usePreset, customCores);

  // Resolve Theme (Guard against invalid theme prop)
  const activeTheme = MAP_THEMES[theme || 'FOREST'] || MAP_THEMES['FOREST'];

  // Memoize obstacle colors to prevent TileMesh re-renders
  const obstacleColors = useMemo(() => ({
    base: activeTheme.wallBase, foliage: activeTheme.wallFoliage, accent: activeTheme.wallAccent
  }), [activeTheme.wallBase, activeTheme.wallFoliage, activeTheme.wallAccent]);

  // Pre-compute tile data map for fast lookups
  const tileDataMap = useMemo(() => {
    const map = new Map<string, { color: string; isCoreTile: boolean; isCoreAccess: boolean; coreOwnerId: number | undefined }>();
    for (const tile of tiles) {
      const key = `${tile.x},${tile.y}`;
      let color = activeTheme.floorEven;
      if (tile.type === 'floor') {
        color = ((tile.x + tile.y) % 2 === 0) ? activeTheme.floorEven : activeTheme.floorOdd;
      } else if (tile.type === 'promotion') {
        color = '#FFD700';
      } else if (tile.type === 'buff_tile_p1') {
        color = '#3B82F6';
      } else if (tile.type === 'buff_tile_p2') {
        color = '#EF4444';
      }

      let isCoreAccess = false;
      let coreOwnerId: number | undefined = undefined;
      if (getManhattanDistance(tile.x, tile.y, p1CorePos[0], p1CorePos[1]) <= 1) {
        if (!(tile.x === p1CorePos[0] && tile.y === p1CorePos[1])) {
          isCoreAccess = true;
          coreOwnerId = 0;
        }
      }
      if (getManhattanDistance(tile.x, tile.y, p2CorePos[0], p2CorePos[1]) <= 1) {
        if (!(tile.x === p2CorePos[0] && tile.y === p2CorePos[1])) {
          isCoreAccess = true;
          coreOwnerId = 1;
        }
      }

      const isCoreTile = (tile.x === p1CorePos[0] && tile.y === p1CorePos[1]) || (tile.x === p2CorePos[0] && tile.y === p2CorePos[1]);

      map.set(key, { color, isCoreTile, isCoreAccess, coreOwnerId });
    }
    return map;
  }, [tiles, activeTheme.floorEven, activeTheme.floorOdd, p1CorePos, p2CorePos]);

  // Fog of War: In placement phase, only show units belonging to myPlayerId
  const visibleUnits = useMemo(() => {
    if (!isBattlePhase && myPlayerId !== null && myPlayerId !== undefined) {
      return placedUnits.filter(u => u.ownerId === myPlayerId);
    }
    return placedUnits;
  }, [placedUnits, isBattlePhase, myPlayerId]);

  const activeUnit = selectedUnitId ? visibleUnits.find(u => u.id === selectedUnitId) : null;
  // Guard ability resolution
  let activeAbility = null;
  if (activeUnit && selectedAbilityIndex !== null) {
    const stats = UNIT_DATA[activeUnit.type];
    if (stats && stats.abilities) {
      activeAbility = stats.abilities[selectedAbilityIndex];
    }
  }
  const isHealPreview = activeAbility?.effect === 'heal';

  // Initialize camera position based on current player
  const initialCameraZ = currentPlayer?.id === 1 || currentPlayer?.id === 3
    ? centerZ + 8  // Player 2/4: Bottom view
    : centerZ - 8; // Player 1/3: Top view

  // Calculate enemy core position for initial camera target
  const getInitialEnemyCore = () => {
    if (!currentPlayer?.id) return [centerX, centerZ];
    let enemyCore: [number, number];
    if (mode === '2v2') {
      if (currentPlayer.id === 0 || currentPlayer.id === 1) {
        enemyCore = getCorePosition(2, width, height, usePreset, customCores);
      } else {
        enemyCore = getCorePosition(0, width, height, usePreset, customCores);
      }
    } else {
      const opponentId = currentPlayer.id === 0 ? 1 : 0;
      enemyCore = getCorePosition(opponentId, width, height, usePreset, customCores);
    }
    return enemyCore;
  };
  const [initialEnemyX, initialEnemyZ] = getInitialEnemyCore();

  // Chess Mode: Calculate orthographic camera size based on board dimensions
  const chessCameraHeight = Math.max(width, height) * 1.2; // Slightly larger than board

  // Chess Mode Camera Component
  const ChessCamera: React.FC = () => {
    const { camera, size, set } = useThree();
    useEffect(() => {
      if (chessMode && camera) {
        const aspect = size.width / size.height;
        const orthoCamera = new THREE.OrthographicCamera(
          -chessCameraHeight / 2 * aspect,
          chessCameraHeight / 2 * aspect,
          chessCameraHeight / 2,
          -chessCameraHeight / 2,
          0.1,
          50
        );
        orthoCamera.position.set(centerX, 20, centerZ);
        orthoCamera.lookAt(centerX, 0, centerZ);
        orthoCamera.updateProjectionMatrix();
        set({ camera: orthoCamera });
      }
    }, [chessMode, centerX, centerZ, chessCameraHeight, camera, size, set]);

    useFrame(() => {
      if (chessMode && camera instanceof THREE.OrthographicCamera) {
        // Keep camera locked at top-down view
        camera.position.set(centerX, 20, centerZ);
        camera.lookAt(centerX, 0, centerZ);
      }
    });

    return null;
  };

  return (
    <Canvas
      shadows={!chessMode}
      camera={chessMode ? undefined : { position: [centerX, 12, initialCameraZ], fov: 45 }}
      className="bg-slate-900"
      gl={{
        outputEncoding: THREE.sRGBEncoding,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
        shadowMap: {
          enabled: !chessMode,
          type: THREE.PCFSoftShadowMap
        }
      }}
    >
      {chessMode && <ChessCamera />}
      <color attach="background" args={[activeTheme.background]} />

      {/* Environment (hidden in chess mode) */}
      {/* Cartoon Board Gradient Background - always show */}
      {!chessMode && <GradientBackground />}

      {/* Soft Cartoon Lighting - Clean and readable */}
      <ambientLight intensity={1.8} color="#ffffff" />
      {/* Fill light from multiple angles for even illumination */}
      <directionalLight
        position={[-10, 15, -5]}
        intensity={0.5}
        color="#ffffff"
      />
      <directionalLight
        position={[10, 15, 5]}
        intensity={0.5}
        color="#ffffff"
      />
      {/* Top light with soft shadows */}
      <directionalLight
        position={[0, 25, 0]}
        intensity={0.4}
        color="#ffffff"
        castShadow={!chessMode}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.1}
        shadow-radius={20}
        shadow-camera-near={1}
        shadow-camera-far={50}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={20}
        shadow-camera-bottom={-20}
      />

      {!chessMode && (
        <OrbitControls
          makeDefault
          ref={controlsRef}
          target={[initialEnemyX, 0, initialEnemyZ]}
          maxPolarAngle={Math.PI / 2.2}
          minDistance={5}
          maxDistance={25}
          enabled={!isReadOnly}
        />
      )}

      {/* Camera Rig handles movement and shake (disabled in chess mode) */}
      {!chessMode && (
        <CameraRig
          centerX={centerX}
          centerZ={centerZ}
          currentPlayerId={currentPlayer?.id}
          shakeIntensity={visualEffects?.some(e => (e.type === 'shockwave' || e.type === 'impact_flash') && (!e.delay || e.delay <= 0.3)) ? 0.15 : 0}
          width={width}
          height={height}
          usePreset={usePreset}
          customCores={customCores}
          mode={mode}
        />
      )}

      {/* Path Line Visualization */}
      {destinationPreview && destinationPreview.path && (
        <PathLine path={destinationPreview.path} isValid={destinationPreview.isValid} />
      )}

      <group>
        {tiles.map((tile) => {
          const key = `${tile.x},${tile.y}`;
          const tileData = tileDataMap.get(key);
          const isHighlighted = highlightedTiles?.has(key);
          const isTarget = targetTiles?.has(key);
          const isError = errorTiles?.has(key);
          const isAoe = aoePreviewTiles?.has(key);
          const aoeColor = isHealPreview ? '#4ade80' : '#f59e0b';

          const highlightColor = isHighlighted ? 'blue' : isTarget ? 'red' : undefined;

          const isSpawnZone = !isBattlePhase && !isEditor && currentPlayer && getValidSpawnZone(tile.x, tile.y, width, height, currentPlayer.id, mode, customCores);

          const isDestination = destinationPreview?.x === tile.x && destinationPreview?.y === tile.y;

          return (
            <TileMesh
              key={key}
              tile={tile}
              color={tileData?.color || activeTheme.floorEven}
              isInteractive={!isReadOnly}
              highlightColor={highlightColor}
              aoeHighlight={isAoe}
              aoeColor={aoeColor}
              isCoreTile={(tileData?.isCoreTile || false) && theme !== 'TEST'}
              isCoreAccess={(tileData?.isCoreAccess || false) && theme !== 'TEST'}
              isValidSpawn={isSpawnZone}
              coreOwnerId={tileData?.coreOwnerId}
              isError={isError}
              isDestination={isDestination}
              isDestinationValid={destinationPreview?.isValid}
              obstacleColors={obstacleColors}
              holeColor={activeTheme.hole}
              onHover={(t) => onHoverTile && onHoverTile(t)}
              onClick={(e) => { e.stopPropagation(); onTileClick(tile); }}
              showOutlines={showGridOutlines}
              showWalls={showWalls}
              chessMode={chessMode}
              actionMode={actionMode}
            />
          );
        })}
      </group>

      {visibleUnits.map((unit) => (
        <UnitMesh
          key={unit.id}
          unit={unit}
          tiles={tiles}
          placedUnits={visibleUnits}
          width={width}
          height={height}
          isMine={currentPlayer ? unit.ownerId === currentPlayer.id : false}
          isEnemy={currentPlayer ? unit.ownerId !== currentPlayer.id : false}
          isSelected={selectedUnitId === unit.id}
          isHighlighted={highlightedUnitId === unit.id}
          isBattlePhase={!!isBattlePhase}
          predictedDamage={predictedDamage}
          usePreset={usePreset}
          customCores={customCores}
          mode={mode}
          targetTiles={targetTiles}
          onClick={(e) => {
            e.stopPropagation();
            if (onUnitClick) onUnitClick(unit);
            if (isBattlePhase && targetTiles?.has(`${unit.x},${unit.y}`)) {
              onTileClick(tiles.find(t => t.x === unit.x && t.y === unit.y)!);
            }
          }}
          onHover={(pos) => {
            if (onHoverTile) {
              // Simulate tile hover when hovering unit
              const tile = tiles.find(t => t.x === pos.x && t.y === pos.y);
              if (tile) onHoverTile(tile);
            }
          }}
          isHealPreview={isHealPreview}
          turnNumber={turnNumber}
          chessMode={chessMode}
        />
      ))}

      {/* Hide Cores in Test Mode */}
      {theme !== 'TEST' && (
        <>
          <CoreMesh playerId={0} x={p1CorePos[0]} y={p1CorePos[1]} damage={players[0]?.coreDamage || 0} />
          <CoreMesh playerId={1} x={p2CorePos[0]} y={p2CorePos[1]} damage={players[1]?.coreDamage || 0} />
        </>
      )}

      {/* Cartoon Board Decorations */}
      {/* Board decorations removed for cleaner look */}

      {visualEffects?.map(fx => {
        if (fx.type === 'arrow') return <ArrowProjectile key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'energy_arrow') return <EnergyArrowProjectile key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'light_burst') return <LightBurst key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'shockwave') return <Shockwave key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'spark') return <SparkParticles key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'heal') return <HealEffect key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'lifesteal') return <LifestealEffect key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'motion_trail') return <MotionTrail key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'impact_flash') return <ImpactFlash key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'distortion_ripple') return <DistortionRipple key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'promotion_glow') return <PromotionGlow key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'promotion_burst') return <PromotionBurst key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        if (fx.type === 'buff_tile_promotion') return <BuffTilePromotion key={fx.id} fx={fx} onComplete={() => onEffectComplete && onEffectComplete(fx.id)} />;
        return null;
      })}

    </Canvas>
  );
};

// Preload the GLB models
useGLTF.preload(`/models/Assasin_model.GLb?v=${ASSASSIN_MODEL_VERSION}`);
useGLTF.preload('/models/Commander.glb');
useGLTF.preload('/models/knight.glb');
useGLTF.preload('/models/support.glb');
useGLTF.preload('/models/archer.glb');

export default Board;