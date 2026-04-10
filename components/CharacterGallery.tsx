// @ts-nocheck
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { Mesh } from 'three';
import { Search, Filter, ArrowUpDown, Users, X, Play, MousePointerSquareDashed } from 'lucide-react';
import { UNIT_DATA } from '../constants';
import type { UnitStats, UnitType } from '../types';

type AnimationMode = 'idle' | 'walk' | 'ability';

interface CharacterGalleryProps {
  isOpen: boolean;
  onRequestClose: () => void;
  closeLabel?: string;
  showTeamSlots?: boolean;
  title?: string;
  subtitle?: string;
}

const COLOR_LOOKUP: Record<string, string> = {
  'bg-yellow-400': '#facc15',
  'bg-purple-500': '#a855f7',
  'bg-blue-500': '#3b82f6',
  'bg-orange-400': '#fb923c',
  'bg-teal-400': '#2dd4bf',
};

const UNIT_ENTRIES = Object.entries(UNIT_DATA) as [UnitType, UnitStats][];
const ROLE_OPTIONS = Array.from(new Set(UNIT_ENTRIES.map(([, data]) => data.role))).sort();

const animationModes: AnimationMode[] = ['idle', 'walk', 'ability'];

const getUnitColor = (token: string) => COLOR_LOOKUP[token] ?? '#94a3b8';

const formatAbilitySummary = (abilities: UnitStats['abilities']) => {
  if (!abilities.length) return 'No abilities listed.';
  const summary = abilities[0].description;
  return summary.length > 80 ? `${summary.slice(0, 80)}…` : summary;
};

const UnitOrb: React.FC<{ color: string; mode: AnimationMode; isPlaying: boolean }> = ({ color, mode, isPlaying }) => {
  const meshRef = useRef<Mesh>(null);

  useFrame((state, delta) => {
    if (!meshRef.current) return;
    const speedMap: Record<AnimationMode, number> = { idle: 0.3, walk: 1.5, ability: 2.5 };
    meshRef.current.rotation.y += delta * speedMap[mode];
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.25 : mode === 'walk' ? 0.12 : 0.05;
    const playBoost = isPlaying ? 1.5 : 1;
    meshRef.current.position.y = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    meshRef.current.rotation.x = Math.sin(t * 0.4) * 0.15;
  });

  return (
    <mesh ref={meshRef}>
      <icosahedronGeometry args={[0.9, 0]} />
      <meshStandardMaterial color={color} metalness={0.4} roughness={0.2} />
    </mesh>
  );
};

// Helper to calculate bounding box and center model
const useModelBounds = (scene: THREE.Object3D) => {
  const box = useMemo(() => {
    const bbox = new THREE.Box3().setFromObject(scene);
    const center = bbox.getCenter(new THREE.Vector3());
    const size = bbox.getSize(new THREE.Vector3());
    return { center, size, bbox };
  }, [scene]);
  return box;
};

// GLB Model Viewer for Assassin with Error Handling
// Version number - increment this to force model refresh when you modify the model
// Change this value (e.g., to Date.now() or a new number) to force cache refresh
const ASSASSIN_MODEL_VERSION = 1; // Increment this when you update the Assasin_model.GLb file

// Error Boundary Component for Model Loading
class ModelErrorBoundary extends React.Component<{ children: React.ReactNode; fallback: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode; fallback: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Model loading error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

const AssassinGLBViewer: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  const fallback = <UnitOrb color={getUnitColor(UNIT_DATA.Assassin.color)} mode={mode} isPlaying={isPlaying} />;
  
  return (
    <ModelErrorBoundary fallback={<AssassinGLBViewerFallback mode={mode} isPlaying={isPlaying} />}>
      <AssassinGLBViewerTry2 mode={mode} isPlaying={isPlaying} />
    </ModelErrorBoundary>
  );
};

// Try loading Assasin_model.GLb, with fallback to Assasin_model.glb
// Fallback uses Assasin_model.glb if Assasin_model.GLb doesn't exist
const AssassinGLBViewerTry2: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  // Try Assasin_model.GLb first, but if it fails the ErrorBoundary will catch it
  const { scene, animations } = useGLTF(`/models/Assasin_model.GLb?v=${ASSASSIN_MODEL_VERSION}`);
  const groupRef = useRef<any>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  
  if (!scene) {
    return <UnitOrb color={getUnitColor(UNIT_DATA.Assassin.color)} mode={mode} isPlaying={isPlaying} />;
  }

  const clonedScene = useMemo(() => scene ? scene.clone() : null, [scene]);
  
  if (!clonedScene) {
    return <UnitOrb color={getUnitColor(UNIT_DATA.Assassin.color)} mode={mode} isPlaying={isPlaying} />;
  }

  const bounds = useModelBounds(clonedScene);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper rendering - do NOT modify colors or material properties
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup animations
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;
      
      // Find appropriate animation based on mode
      let animToPlay = null;
      if (mode === 'walk') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      } else if (mode === 'ability') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('attack') || a.name.toLowerCase().includes('ability'));
      } else {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('idle'));
      }
      
      if (animToPlay) {
        const action = mixer.clipAction(animToPlay);
        action.setLoop(THREE.LoopRepeat);
        if (isPlaying) {
          action.play();
        }
      }
      
      return () => {
        mixer.stopAllAction();
      };
    }
  }, [animations, clonedScene, mode, isPlaying]);

  // Calculate scale to fit model nicely (target height ~2 units)
  const targetHeight = 2.0;
  const scale = useMemo(() => Math.min(targetHeight / bounds.size.y, 1.2), [bounds.size.y]);
  // Center the model vertically (move up by half its height from bottom)
  const baseYOffset = useMemo(() => -bounds.center.y * scale, [bounds.center.y, scale]);
  const animationYOffset = useRef(0);

  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
    
    if (!groupRef.current) return;
    // Auto-rotate when idle
    if (mode === 'idle' && !isPlaying) {
      groupRef.current.rotation.y += delta * 0.3;
    }
    // Animation effects (bobbing)
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.15 : mode === 'walk' ? 0.08 : 0.03;
    const playBoost = isPlaying ? 1.5 : 1;
    animationYOffset.current = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    groupRef.current.position.y = baseYOffset + animationYOffset.current;
  });

  return (
    <group ref={groupRef} position={[0, baseYOffset, 0]}>
      <primitive 
        object={clonedScene} 
        scale={[scale, scale, scale]} 
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// Fallback to Assasin_model.glb
const AssassinGLBViewerFallback: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  const { scene, animations } = useGLTF('/models/Assasin_model.glb');
  const groupRef = useRef<any>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  
  if (!scene) {
    return <UnitOrb color={getUnitColor(UNIT_DATA.Assassin.color)} mode={mode} isPlaying={isPlaying} />;
  }

  const clonedScene = useMemo(() => scene ? scene.clone() : null, [scene]);
  
  if (!clonedScene) {
    return <UnitOrb color={getUnitColor(UNIT_DATA.Assassin.color)} mode={mode} isPlaying={isPlaying} />;
  }

  const bounds = useModelBounds(clonedScene);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper rendering - do NOT modify colors or material properties
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup animations
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;
      
      // Find appropriate animation based on mode
      let animToPlay = null;
      if (mode === 'walk') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      } else if (mode === 'ability') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('attack') || a.name.toLowerCase().includes('ability'));
      } else {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('idle'));
      }
      
      if (animToPlay) {
        const action = mixer.clipAction(animToPlay);
        action.setLoop(THREE.LoopRepeat);
        if (isPlaying) {
          action.play();
        }
      }
      
      return () => {
        mixer.stopAllAction();
      };
    }
  }, [animations, clonedScene, mode, isPlaying]);

  // Calculate scale to fit model nicely (target height ~2 units)
  const targetHeight = 2.0;
  const scale = useMemo(() => Math.min(targetHeight / bounds.size.y, 1.2), [bounds.size.y]);
  // Center the model vertically (move up by half its height from bottom)
  const baseYOffset = useMemo(() => -bounds.center.y * scale, [bounds.center.y, scale]);
  const animationYOffset = useRef(0);

  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
    
    if (!groupRef.current) return;
    // Auto-rotate when idle
    if (mode === 'idle' && !isPlaying) {
      groupRef.current.rotation.y += delta * 0.3;
    }
    // Animation effects (bobbing)
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.15 : mode === 'walk' ? 0.08 : 0.03;
    const playBoost = isPlaying ? 1.5 : 1;
    animationYOffset.current = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    groupRef.current.position.y = baseYOffset + animationYOffset.current;
  });

  return (
    <group ref={groupRef} position={[0, baseYOffset, 0]}>
      <primitive 
        object={clonedScene} 
        scale={[scale, scale, scale]} 
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Viewer for Support
const SupportGLBViewer: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  const { scene, animations } = useGLTF('/models/support.glb');
  const groupRef = useRef<any>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const bounds = useModelBounds(clonedScene);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper rendering - do NOT modify colors or material properties
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup animations
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;
      
      // Find appropriate animation based on mode
      let animToPlay = null;
      if (mode === 'walk') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      } else if (mode === 'ability') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('attack') || a.name.toLowerCase().includes('ability'));
      } else {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('idle'));
      }
      
      if (animToPlay) {
        const action = mixer.clipAction(animToPlay);
        action.setLoop(THREE.LoopRepeat);
        if (isPlaying) {
          action.play();
        }
      }
      
      return () => {
        mixer.stopAllAction();
      };
    }
  }, [animations, clonedScene, mode, isPlaying]);

  // Calculate scale to fit model nicely (target height ~2 units)
  const targetHeight = 2.0;
  const scale = useMemo(() => Math.min(targetHeight / bounds.size.y, 1.2), [bounds.size.y]);
  // Center the model vertically (move up by half its height from bottom)
  const baseYOffset = useMemo(() => -bounds.center.y * scale, [bounds.center.y, scale]);
  const animationYOffset = useRef(0);

  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
    
    if (!groupRef.current) return;
    // Auto-rotate when idle
    if (mode === 'idle' && !isPlaying) {
      groupRef.current.rotation.y += delta * 0.3;
    }
    // Animation effects (bobbing)
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.15 : mode === 'walk' ? 0.08 : 0.03;
    const playBoost = isPlaying ? 1.5 : 1;
    animationYOffset.current = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    groupRef.current.position.y = baseYOffset + animationYOffset.current;
  });

  return (
    <group ref={groupRef} position={[0, baseYOffset, 0]}>
      <primitive 
        object={clonedScene} 
        scale={[scale, scale, scale]} 
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Viewer for Knight
const KnightGLBViewer: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  const { scene, animations } = useGLTF('/models/knight.glb');
  const groupRef = useRef<any>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const bounds = useModelBounds(clonedScene);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper rendering - do NOT modify colors or material properties
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup animations
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;
      
      // Find appropriate animation based on mode
      let animToPlay = null;
      if (mode === 'walk') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      } else if (mode === 'ability') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('attack') || a.name.toLowerCase().includes('ability'));
      } else {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('idle'));
      }
      
      if (animToPlay) {
        const action = mixer.clipAction(animToPlay);
        action.setLoop(THREE.LoopRepeat);
        if (isPlaying) {
          action.play();
        }
      }
      
      return () => {
        mixer.stopAllAction();
      };
    }
  }, [animations, clonedScene, mode, isPlaying]);

  // Calculate scale to fit model nicely (target height ~2 units)
  const targetHeight = 2.0;
  const scale = useMemo(() => Math.min(targetHeight / bounds.size.y, 1.2), [bounds.size.y]);
  // Center the model vertically (move up by half its height from bottom)
  const baseYOffset = useMemo(() => -bounds.center.y * scale, [bounds.center.y, scale]);
  const animationYOffset = useRef(0);

  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
    
    if (!groupRef.current) return;
    // Auto-rotate when idle
    if (mode === 'idle' && !isPlaying) {
      groupRef.current.rotation.y += delta * 0.3;
    }
    // Animation effects (bobbing)
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.15 : mode === 'walk' ? 0.08 : 0.03;
    const playBoost = isPlaying ? 1.5 : 1;
    animationYOffset.current = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    groupRef.current.position.y = baseYOffset + animationYOffset.current;
  });

  return (
    <group ref={groupRef} position={[0, baseYOffset, 0]}>
      <primitive 
        object={clonedScene} 
        scale={[scale, scale, scale]} 
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Viewer for Commander
const CommanderGLBViewer: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  const { scene, animations } = useGLTF('/models/Commander.glb');
  const groupRef = useRef<any>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const bounds = useModelBounds(clonedScene);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper rendering - do NOT modify colors or material properties
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup animations
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;
      
      // Find appropriate animation based on mode
      let animToPlay = null;
      if (mode === 'walk') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      } else if (mode === 'ability') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('attack') || a.name.toLowerCase().includes('ability'));
      } else {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('idle'));
      }
      
      if (animToPlay) {
        const action = mixer.clipAction(animToPlay);
        action.setLoop(THREE.LoopRepeat);
        if (isPlaying) {
          action.play();
        }
      }
      
      return () => {
        mixer.stopAllAction();
      };
    }
  }, [animations, clonedScene, mode, isPlaying]);

  // Calculate scale to fit model nicely (target height ~2 units)
  const targetHeight = 2.0;
  const scale = useMemo(() => Math.min(targetHeight / bounds.size.y, 1.2), [bounds.size.y]);
  // Center the model vertically (move up by half its height from bottom)
  const baseYOffset = useMemo(() => -bounds.center.y * scale, [bounds.center.y, scale]);
  const animationYOffset = useRef(0);

  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
    
    if (!groupRef.current) return;
    // Auto-rotate when idle
    if (mode === 'idle' && !isPlaying) {
      groupRef.current.rotation.y += delta * 0.3;
    }
    // Animation effects (bobbing)
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.15 : mode === 'walk' ? 0.08 : 0.03;
    const playBoost = isPlaying ? 1.5 : 1;
    animationYOffset.current = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    groupRef.current.position.y = baseYOffset + animationYOffset.current;
  });

  return (
    <group ref={groupRef} position={[0, baseYOffset, 0]}>
      <primitive 
        object={clonedScene} 
        scale={[scale, scale, scale]} 
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

// GLB Model Viewer for Archer
const ArcherGLBViewer: React.FC<{ mode: AnimationMode; isPlaying: boolean }> = ({ mode, isPlaying }) => {
  const { scene, animations } = useGLTF('/models/archer.glb');
  const groupRef = useRef<any>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const bounds = useModelBounds(clonedScene);

  // Preserve original GLB materials - do NOT modify colors, emissive, or material properties
  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.isMeshStandardMaterial) {
            // Only ensure proper rendering - do NOT modify colors or material properties
            material.needsUpdate = true;
          }
        }
      }
    });
  }, [clonedScene]);

  // Setup animations
  useEffect(() => {
    if (animations && animations.length > 0 && clonedScene) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      mixerRef.current = mixer;
      
      // Find appropriate animation based on mode
      let animToPlay = null;
      if (mode === 'walk') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('walk') || a.name.toLowerCase().includes('run'));
      } else if (mode === 'ability') {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('attack') || a.name.toLowerCase().includes('ability'));
      } else {
        animToPlay = animations.find(a => a.name.toLowerCase().includes('idle'));
      }
      
      if (animToPlay) {
        const action = mixer.clipAction(animToPlay);
        action.setLoop(THREE.LoopRepeat);
        if (isPlaying) {
          action.play();
        }
      }
      
      return () => {
        mixer.stopAllAction();
      };
    }
  }, [animations, clonedScene, mode, isPlaying]);

  // Calculate scale to fit model nicely (target height ~2 units)
  const targetHeight = 2.0;
  const scale = useMemo(() => Math.min(targetHeight / bounds.size.y, 1.2), [bounds.size.y]);
  // Center the model vertically (move up by half its height from bottom)
  const baseYOffset = useMemo(() => -bounds.center.y * scale, [bounds.center.y, scale]);
  const animationYOffset = useRef(0);

  useFrame((state, delta) => {
    if (mixerRef.current) {
      mixerRef.current.update(delta);
    }
    
    if (!groupRef.current) return;
    // Auto-rotate when idle
    if (mode === 'idle' && !isPlaying) {
      groupRef.current.rotation.y += delta * 0.3;
    }
    // Animation effects (bobbing)
    const t = state.clock.getElapsedTime();
    const amplitude = mode === 'ability' ? 0.15 : mode === 'walk' ? 0.08 : 0.03;
    const playBoost = isPlaying ? 1.5 : 1;
    animationYOffset.current = Math.sin(t * (mode === 'ability' ? 4 : 2.5)) * amplitude * playBoost;
    groupRef.current.position.y = baseYOffset + animationYOffset.current;
  });

  return (
    <group ref={groupRef} position={[0, baseYOffset, 0]}>
      <primitive 
        object={clonedScene} 
        scale={[scale, scale, scale]} 
        position={[0, 0, 0]}
        rotation={[0, 0, 0]}
      />
    </group>
  );
};

const MiniPreview: React.FC<{ color: string; unitType?: UnitType }> = ({ color, unitType }) => {
  const CameraController = () => {
    const { camera } = useThree();
    useEffect(() => {
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
    }, [camera]);
    return null;
  };

  return (
    <div className="h-28 rounded-2xl border border-white/10 overflow-hidden bg-slate-900/70">
      <Canvas camera={{ position: [0, 1.0, 3.2], fov: 55 }} gl={{ outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}>
        <CameraController />
        <ambientLight intensity={0.8} color="#ffffff" />
        <pointLight position={[2, 3, 2]} intensity={1.2} color="#ffffff" />
        <pointLight position={[-2, 3, 2]} intensity={0.6} color="#ffffff" />
        <directionalLight position={[5, 5, 5]} intensity={0.4} color="#ffffff" />
      {unitType === 'Assassin' ? (
        <AssassinGLBViewer mode="idle" isPlaying={false} />
      ) : unitType === 'Commander' ? (
        <CommanderGLBViewer mode="idle" isPlaying={false} />
      ) : unitType === 'Knight' ? (
        <KnightGLBViewer mode="idle" isPlaying={false} />
      ) : unitType === 'Support' ? (
        <SupportGLBViewer mode="idle" isPlaying={false} />
      ) : unitType === 'Archer' ? (
        <ArcherGLBViewer mode="idle" isPlaying={false} />
      ) : (
        <UnitOrb color={color} mode="idle" isPlaying={false} />
      )}
    </Canvas>
  </div>
  );
};

const CharacterGallery: React.FC<CharacterGalleryProps> = ({
  isOpen,
  onRequestClose,
  closeLabel,
  showTeamSlots,
  title,
  subtitle
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | string>('ALL');
  const [sortBy, setSortBy] = useState<'cost' | 'hp'>('cost');
  const [selectedUnit, setSelectedUnit] = useState<UnitType>(UNIT_ENTRIES[0]?.[0] ?? 'Commander');
  const [animationMode, setAnimationMode] = useState<AnimationMode>('idle');
  const [isAnimationPlaying, setIsAnimationPlaying] = useState(false);
  const [selectedSlots, setSelectedSlots] = useState<(UnitType | null)[]>([null, null, null, null]);
  const [draggingUnit, setDraggingUnit] = useState<UnitType | null>(null);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const animationTimeoutRef = useRef<number | null>(null);

  const filteredUnits = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    let entries = [...UNIT_ENTRIES];
    if (roleFilter !== 'ALL') {
      entries = entries.filter(([, stats]) => stats.role === roleFilter);
    }
    if (term) {
      entries = entries.filter(([name, stats]) => name.toLowerCase().includes(term) || stats.role.toLowerCase().includes(term));
    }
    entries.sort((a, b) => {
      if (sortBy === 'cost') return a[1].cost - b[1].cost;
      return b[1].maxHp - a[1].maxHp;
    });
    return entries;
  }, [roleFilter, searchQuery, sortBy]);

  useEffect(() => {
    if (!isOpen) {
      setDraggingUnit(null);
      setActiveSlot(null);
      return;
    }
    if (filteredUnits.length && !filteredUnits.some(([unit]) => unit === selectedUnit)) {
      setSelectedUnit(filteredUnits[0][0]);
    }
  }, [filteredUnits, isOpen, selectedUnit]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onRequestClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onRequestClose]);

  useEffect(() => {
    return () => {
      if (animationTimeoutRef.current) {
        window.clearTimeout(animationTimeoutRef.current);
      }
    };
  }, []);

  const handlePlayExample = () => {
    if (animationTimeoutRef.current) {
      window.clearTimeout(animationTimeoutRef.current);
    }
    setIsAnimationPlaying(true);
    animationTimeoutRef.current = window.setTimeout(() => {
      setIsAnimationPlaying(false);
      animationTimeoutRef.current = null;
    }, 1200);
  };

  const handleDropOnSlot = (slotIdx: number, payload?: string) => {
    const unitFromPayload = (payload as UnitType) || draggingUnit;
    if (!unitFromPayload || !UNIT_DATA[unitFromPayload]) return;
    setSelectedSlots(prev => {
      const next = [...prev];
      next[slotIdx] = unitFromPayload;
      return next;
    });
    setActiveSlot(null);
    setDraggingUnit(null);
  };

  if (!isOpen) return null;

  const selectedUnitStats = UNIT_DATA[selectedUnit];
  const headerSubtitle = subtitle ?? 'Codex';
  const headerTitle = title ?? 'Playable Characters';
  const shouldShowTeamSlots = showTeamSlots ?? true;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-end p-4 sm:p-6">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onRequestClose} />
      <section
        id="character-gallery-panel"
        className="relative z-10 w-full max-w-6xl bg-slate-950/90 text-white rounded-3xl border border-slate-800 shadow-[0_25px_80px_rgba(2,6,23,0.55)] overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Character gallery"
        onClick={e => e.stopPropagation()}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-white/5 bg-slate-900/40">
          <div>
            <p className="text-xs uppercase tracking-[0.4em] text-slate-400">{headerSubtitle}</p>
            <h2 className="text-2xl font-black tracking-tight text-white">{headerTitle}</h2>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center text-xs font-bold text-slate-400 uppercase tracking-widest">
              <Users className="w-4 h-4 mr-2 text-emerald-400" />
              {filteredUnits.length} Available
            </div>
            {closeLabel ? (
              <button
                onClick={onRequestClose}
                className="px-4 py-2 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 text-sm font-semibold tracking-wide transition-colors"
              >
                {closeLabel}
              </button>
            ) : (
              <button
                onClick={onRequestClose}
                className="h-10 w-10 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors"
                aria-label="Close gallery"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </header>

        <div className="flex flex-col lg:flex-row gap-6 px-6 py-6 max-h-[calc(100vh-6rem)] overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col gap-4">
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-2xl px-4 py-2 flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  type="search"
                  className="bg-transparent w-full text-sm placeholder:text-slate-500 focus:outline-none"
                  placeholder="Search by name..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-2xl px-4 py-2">
                <Filter className="w-4 h-4 text-slate-400" />
                <select
                  className="bg-transparent text-sm focus:outline-none"
                  value={roleFilter}
                  onChange={e => setRoleFilter(e.target.value)}
                >
                  <option value="ALL">All Roles</option>
                  {ROLE_OPTIONS.map(role => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-2xl px-4 py-2">
                <ArrowUpDown className="w-4 h-4 text-slate-400" />
                <select className="bg-transparent text-sm focus:outline-none" value={sortBy} onChange={e => setSortBy(e.target.value as 'cost' | 'hp')}>
                  <option value="cost">Sort by Cost (Asc)</option>
                  <option value="hp">Sort by HP (Desc)</option>
                </select>
              </label>
            </div>

            {shouldShowTeamSlots && (
              <div className="bg-slate-900/40 border border-white/5 rounded-2xl p-3 text-xs text-slate-400 flex items-center gap-3">
                <MousePointerSquareDashed className="w-5 h-5 text-emerald-400" />
                Drag a card into the team slots to earmark a character. This is a visual note only and does not affect gameplay.
              </div>
            )}

            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 overflow-y-auto pr-2 pb-2"
                 style={{ maxHeight: 'calc(100vh - 16rem)' }}>
              {filteredUnits.map(([unitType, stats]) => {
                const isSelected = unitType === selectedUnit;
                const primaryAbility = stats.abilities[0];
                return (
                  <article
                    key={unitType}
                    className={`rounded-3xl border px-4 py-4 cursor-pointer transition-all backdrop-blur bg-white/5 ${
                      isSelected ? 'border-emerald-400 shadow-[0_0_25px_rgba(16,185,129,0.25)]' : 'border-white/5 hover:border-white/20'
                    }`}
                    onClick={() => setSelectedUnit(unitType)}
                    draggable
                    onDragStart={event => {
                      event.dataTransfer.setData('text/plain', unitType);
                      event.dataTransfer.effectAllowed = 'move';
                      setDraggingUnit(unitType);
                    }}
                    onDragEnd={() => {
                      setDraggingUnit(null);
                      setActiveSlot(null);
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="text-3xl">{stats.icon}</div>
                      <span className="text-xs font-mono text-slate-400">Cost {stats.cost}</span>
                    </div>
                    <div className="mt-3">
                      <MiniPreview color={getUnitColor(stats.color)} unitType={unitType} />
                    </div>
                    <h3 className="mt-4 text-lg font-bold text-white">{unitType}</h3>
                    <p className="text-xs uppercase tracking-widest text-slate-400">{stats.role}</p>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-[11px] font-mono text-slate-200">
                      <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/5 text-center">
                        HP <span className="text-emerald-300 font-bold">{stats.maxHp}</span>
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/5 text-center">
                        MOVE <span className="text-cyan-300 font-bold">{stats.movementRange}</span>
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-white/5 border border-white/5 text-center">
                        RNG <span className="text-yellow-300 font-bold">{stats.attackRange}</span>
                      </span>
                    </div>
                    {primaryAbility && (
                      <div className="mt-3 text-xs text-slate-300">
                        <span className="font-bold text-emerald-300">Ability:</span> {primaryAbility.name}
                        <span className="text-slate-500"> • {primaryAbility.description}</span>
                      </div>
                    )}
                    <p className="mt-3 text-sm text-slate-300">{stats.description}</p>
                  </article>
                );
              })}
            </div>
          </div>

          <div className="w-full lg:w-[420px] flex-shrink-0 flex flex-col gap-4">
            <div className="border border-white/10 rounded-3xl p-4 bg-gradient-to-b from-slate-900/80 to-slate-950/90">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs uppercase tracking-[0.4em] text-slate-500">Selected</p>
                  <h3 className="text-2xl font-black">{selectedUnit}</h3>
                  <p className="text-sm text-slate-400">{selectedUnitStats.role}</p>
                </div>
                <span className="text-sm font-mono text-slate-400">Cost {selectedUnitStats.cost}</span>
              </div>

              <div className="mt-4 rounded-2xl border border-white/10 h-64 overflow-hidden relative bg-slate-900">
                <Canvas camera={{ position: [0, 1.2, 3.5], fov: 45 }} gl={{ outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}>
                  <ambientLight intensity={0.5} color="#ffffff" />
                  <pointLight position={[2, 4, 3]} intensity={0.8} color="#ffffff" />
                  <pointLight position={[-2, 3, 2]} intensity={0.4} color="#ffffff" />
                  <directionalLight position={[5, 5, 5]} intensity={0.3} color="#ffffff" />
                  {selectedUnit === 'Assassin' ? (
                    <AssassinGLBViewer mode={animationMode} isPlaying={isAnimationPlaying} />
                  ) : selectedUnit === 'Commander' ? (
                    <CommanderGLBViewer mode={animationMode} isPlaying={isAnimationPlaying} />
                  ) : selectedUnit === 'Knight' ? (
                    <KnightGLBViewer mode={animationMode} isPlaying={isAnimationPlaying} />
                  ) : selectedUnit === 'Support' ? (
                    <SupportGLBViewer mode={animationMode} isPlaying={isAnimationPlaying} />
                  ) : (
                    <UnitOrb color={getUnitColor(selectedUnitStats.color)} mode={animationMode} isPlaying={isAnimationPlaying} />
                  )}
                  <OrbitControls enablePan={false} enableZoom minDistance={2} maxDistance={6} />
                </Canvas>
                <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-slate-900/70 text-xs font-bold text-slate-200 uppercase tracking-widest">
                  3D Preview
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {animationModes.map(mode => (
                  <button
                    key={mode}
                    onClick={() => setAnimationMode(mode)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wide transition-colors ${
                      animationMode === mode ? 'bg-emerald-500 text-slate-900 shadow-lg' : 'bg-white/5 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
                <button
                  onClick={handlePlayExample}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 uppercase tracking-wide transition-colors ${
                    isAnimationPlaying ? 'bg-amber-400 text-slate-900 shadow-lg' : 'bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Play className="w-4 h-4" /> Play Example
                </button>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <dt className="text-xs text-slate-400 uppercase tracking-wide">HP</dt>
                  <dd className="text-xl font-mono text-emerald-300">{selectedUnitStats.maxHp}</dd>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <dt className="text-xs text-slate-400 uppercase tracking-wide">Damage</dt>
                  <dd className="text-xl font-mono text-rose-300">{selectedUnitStats.baseDamage}</dd>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <dt className="text-xs text-slate-400 uppercase tracking-wide">Movement</dt>
                  <dd className="text-xl font-mono text-cyan-300">{selectedUnitStats.movementRange}</dd>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <dt className="text-xs text-slate-400 uppercase tracking-wide">Range</dt>
                  <dd className="text-xl font-mono text-yellow-300">{selectedUnitStats.attackRange}</dd>
                </div>
              </dl>

              <div className="mt-4">
                <h4 className="text-xs uppercase tracking-[0.4em] text-slate-400 mb-2">Abilities</h4>
                <div className="space-y-2">
                  {selectedUnitStats.abilities.map(ability => (
                    <div key={ability.name} className="p-3 rounded-2xl bg-slate-900/60 border border-white/10">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-white">{ability.name}</span>
                        <span className="text-[10px] font-mono text-slate-400">CD {ability.cooldown}</span>
                      </div>
                      <p className="text-xs text-slate-300 mt-1">{ability.description}</p>
                      <div className="mt-2 flex gap-2 text-[10px] uppercase tracking-wide text-slate-400">
                        <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10">Range {ability.range}</span>
                        <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10">Cost {ability.apCost} PA</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {shouldShowTeamSlots && (
              <div className="border border-dashed border-emerald-500/40 rounded-3xl p-4 bg-emerald-500/5">
                <div className="flex items-center justify-between">
                  <p className="text-xs uppercase tracking-[0.4em] text-emerald-300">Team slots</p>
                  <button
                    className="text-[10px] uppercase tracking-wider text-emerald-200 hover:text-white"
                    onClick={() => setSelectedSlots([null, null, null, null])}
                  >
                    Clear
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {selectedSlots.map((slot, idx) => (
                    <div
                      key={idx}
                      onDragOver={event => {
                        event.preventDefault();
                        setActiveSlot(idx);
                        event.dataTransfer.dropEffect = 'move';
                      }}
                      onDrop={event => {
                        event.preventDefault();
                        handleDropOnSlot(idx, event.dataTransfer.getData('text/plain'));
                      }}
                      onDragLeave={() => setActiveSlot(current => (current === idx ? null : current))}
                      className={`h-20 rounded-2xl border flex flex-col items-center justify-center text-center text-xs transition-all ${
                        activeSlot === idx ? 'border-emerald-400 bg-emerald-500/20' : 'border-white/10 bg-white/5'
                      }`}
                    >
                      {slot ? (
                        <>
                          <div className="text-2xl">{UNIT_DATA[slot].icon}</div>
                          <p className="text-sm font-bold text-white">{slot}</p>
                        </>
                      ) : (
                        <>
                          <p className="text-slate-400">Drop character here</p>
                          <span className="text-[10px] uppercase tracking-widest text-slate-500">Slot {idx + 1}</span>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

// Preload the GLB models
useGLTF.preload(`/models/Assasin_model.GLb?v=${ASSASSIN_MODEL_VERSION}`);
useGLTF.preload('/models/Commander.glb');
useGLTF.preload('/models/knight.glb');
useGLTF.preload('/models/support.glb');
useGLTF.preload('/models/archer.glb');

export default CharacterGallery;

