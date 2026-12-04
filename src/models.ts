import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface AnimatedRig {
  root: THREE.Object3D;
  skinnedMeshes: THREE.Mesh[];
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  sharedOpaqueMat: THREE.MeshStandardMaterial;
  uniqueMat: THREE.MeshStandardMaterial | null;
  currentAction: string;
  play: (name: string, fadeDuration?: number, loopOnce?: boolean) => void;
  setVisualState: (opacity: number, hitFlash: boolean) => void;
}

export interface ModelAssets {
  sedanGltf: GLTF;
  propsGltf: GLTF;
  survivorGltf: GLTF;
  zombieGltf: GLTF;
  cloneSedan: (paintHex: number) => THREE.Object3D;
  cloneProp: (name: 'StreetLamp' | 'Dumpster' | 'BurnBarrel') => THREE.Object3D;
  createRig: (type: 'survivor' | 'zombie', variantIdx?: number) => AnimatedRig;
}

function configureNearestPalette(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && mat.map) {
        mat.map.magFilter = THREE.NearestFilter;
        mat.map.minFilter = THREE.NearestFilter;
        mat.map.wrapS = THREE.RepeatWrapping;
        mat.map.wrapT = THREE.RepeatWrapping;
        mat.map.generateMipmaps = false;
        mat.map.needsUpdate = true;
      }
    }
  });
}

export async function loadModelAssets(
  onProgress?: (loaded: number, total: number, label: string) => void
): Promise<ModelAssets> {
  const loader = new GLTFLoader();
  const manifest: [string, string][] = [
    ['./models/sedan1990.glb', '1990 復古轎車模型'],
    ['./models/street_props.glb', '街頭路燈與場景道具'],
    ['./models/survivor.glb', '倖存者 3D 骨骼與動作'],
    ['./models/zombie.glb', '屍群 3D 骨骼與動作'],
  ];

  let doneCount = 0;
  const load = (url: string, label: string) =>
    new Promise<GLTF>((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          doneCount++;
          onProgress?.(doneCount, manifest.length, label);
          resolve(gltf);
        },
        undefined,
        reject
      );
    });

  const [sedanGltf, propsGltf, survivorGltf, zombieGltf] = await Promise.all(
    manifest.map(([url, label]) => load(url, label))
  );

  configureNearestPalette(sedanGltf.scene);
  configureNearestPalette(propsGltf.scene);
  configureNearestPalette(survivorGltf.scene);
  configureNearestPalette(zombieGltf.scene);

  // Pre-build 4 shared opaque zombie variant materials (shifts UV row in the 4-row zombie palette)
  let baseZombieMat: THREE.MeshStandardMaterial | null = null;
  zombieGltf.scene.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && !baseZombieMat) {
      baseZombieMat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
    }
  });

  const sharedZombieVariantMats: THREE.MeshStandardMaterial[] = [];
  if (baseZombieMat) {
    const bm = baseZombieMat as THREE.MeshStandardMaterial;
    for (let v = 0; v < 4; v++) {
      const m = bm.clone();
      m.transparent = false;
      m.opacity = 1.0;
      if (m.map) {
        const tex = m.map.clone();
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.offset.set(0, v * 0.25);
        tex.needsUpdate = true;
        m.map = tex;
      }
      sharedZombieVariantMats.push(m);
    }
  }

  let sharedSurvivorMat: THREE.MeshStandardMaterial | null = null;
  survivorGltf.scene.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && !sharedSurvivorMat) {
      sharedSurvivorMat = ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).clone();
    }
  });

  const cloneSedan = (paintHex: number): THREE.Object3D => {
    const clone = sedanGltf.scene.clone(true);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.name === 'CarPaint') {
          const clonedMat = mat.clone();
          clonedMat.color.setHex(paintHex);
          mesh.material = clonedMat;
        }
      }
    });
    return clone;
  };

  const cloneProp = (name: 'StreetLamp' | 'Dumpster' | 'BurnBarrel'): THREE.Object3D => {
    const src = propsGltf.scene.getObjectByName(name);
    if (!src) return new THREE.Group();
    const clone = src.clone(true);
    clone.position.set(0, 0, 0);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return clone;
  };

  const createRig = (type: 'survivor' | 'zombie', variantIdx = 0): AnimatedRig => {
    const gltf = type === 'survivor' ? survivorGltf : zombieGltf;
    const root = SkeletonUtils.clone(gltf.scene);
    const skinnedMeshes: THREE.Mesh[] = [];

    const sharedOpaqueMat =
      type === 'survivor'
        ? sharedSurvivorMat!
        : sharedZombieVariantMats[variantIdx % sharedZombieVariantMats.length];

    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = false; // Huge shadow self-acne + fragment savings on skinned chars
        mesh.frustumCulled = false;
        mesh.material = sharedOpaqueMat;
        skinnedMeshes.push(mesh);
      }
    });

    const mixer = new THREE.AnimationMixer(root);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of gltf.animations) {
      actions[clip.name] = mixer.clipAction(clip);
    }

    const rig: AnimatedRig = {
      root,
      skinnedMeshes,
      mixer,
      actions,
      sharedOpaqueMat,
      uniqueMat: null,
      currentAction: '',
      play(name: string, fadeDuration = 0.14, loopOnce = false) {
        const next = actions[name];
        if (!next) return;
        if (rig.currentAction === name && !loopOnce) return;

        const prev = rig.currentAction ? actions[rig.currentAction] : null;
        next.reset();
        if (loopOnce) {
          next.setLoop(THREE.LoopOnce, 1);
          next.clampWhenFinished = true;
        } else {
          next.setLoop(THREE.LoopRepeat, Infinity);
        }
        next.play();
        if (prev && prev !== next) {
          prev.crossFadeTo(next, fadeDuration, false);
        }
        rig.currentAction = name;
      },
      setVisualState(opacity: number, hitFlash: boolean) {
        const needsUnique = hitFlash || opacity < 0.98;
        if (!needsUnique) {
          // Fast path: bind shared opaque material (zero transparent sorting, shared WebGL state!)
          for (let i = 0; i < skinnedMeshes.length; i++) {
            if (skinnedMeshes[i].material !== sharedOpaqueMat) {
              skinnedMeshes[i].material = sharedOpaqueMat;
            }
          }
          return;
        }

        if (!rig.uniqueMat) {
          rig.uniqueMat = sharedOpaqueMat.clone();
        }
        const isTrans = opacity < 0.98;
        if (rig.uniqueMat.transparent !== isTrans) {
          rig.uniqueMat.transparent = isTrans;
          rig.uniqueMat.needsUpdate = true;
        }
        rig.uniqueMat.opacity = opacity;
        rig.uniqueMat.emissive.setHex(hitFlash ? 0x8a1e1e : 0x000000);

        for (let i = 0; i < skinnedMeshes.length; i++) {
          if (skinnedMeshes[i].material !== rig.uniqueMat) {
            skinnedMeshes[i].material = rig.uniqueMat;
          }
        }
      },
    };

    if (actions['Idle']) {
      rig.play('Idle', 0);
    }

    return rig;
  };

  return {
    sedanGltf,
    propsGltf,
    survivorGltf,
    zombieGltf,
    cloneSedan,
    cloneProp,
    createRig,
  };
}
