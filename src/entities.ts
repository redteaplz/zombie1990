import * as THREE from 'three';
import { ModelAssets, AnimatedRig } from './models';
import { WorldState } from './world';
import { SoundEngine } from './audio';
import { TownMap } from './mapData';

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const _tmpVec = new THREE.Vector3();
const _dirToPlayer = new THREE.Vector3();

export class Player {
  public position = new THREE.Vector3(0, 0, 5.5);
  public aimDir = new THREE.Vector3(0, 0, -1);
  public radius = 0.42;

  public hp = 100;
  public stamina = 100;
  public hunger = 100;
  public battery = 100;
  public bleeding = false;
  public bandages = 2;
  public food = 2;
  public kills = 0;

  public flashlightOn = true;
  public crouching = false;
  public sprinting = false;
  public isDead = false;

  public rig: AnimatedRig;
  public flashlight: THREE.SpotLight;
  public flashlightTarget: THREE.Object3D;
  private swingMesh: THREE.Mesh;

  private facingAngle = Math.PI;
  private footstepTimer = 0;
  private attackCooldown = 0;
  private shoveCooldown = 0;
  private actionLockTimer = 0;
  private swingVisualTimer = 0;
  private hurtFlashTimer = 0;

  constructor(scene: THREE.Scene, models: ModelAssets) {
    this.rig = models.createRig('survivor');
    this.rig.root.position.copy(this.position);
    this.rig.root.scale.setScalar(1.05);
    scene.add(this.rig.root);

    // Real-time shadow-casting flashlight (512x512 crisp shadow map, auto-disabled when off)
    this.flashlight = new THREE.SpotLight(0xfff1d0, 26, 23, Math.PI / 5.0, 0.55, 1.3);
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.set(512, 512);
    this.flashlight.shadow.camera.near = 0.5;
    this.flashlight.shadow.camera.far = 24;
    this.flashlight.shadow.bias = -0.0015;

    this.flashlightTarget = new THREE.Object3D();
    scene.add(this.flashlight);
    scene.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // Melee swing arc indicator
    const arcGeo = new THREE.RingGeometry(0.75, 1.95, 14, 1, -Math.PI / 3.2, (Math.PI / 3.2) * 2);
    const arcMat = new THREE.MeshBasicMaterial({
      color: 0xf2dfc0,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.swingMesh = new THREE.Mesh(arcGeo, arcMat);
    this.swingMesh.rotation.x = -Math.PI / 2;
    this.swingMesh.position.y = 0.9;
    scene.add(this.swingMesh);
  }

  public setVisible(vis: boolean) {
    this.rig.root.visible = vis;
    this.flashlight.visible = vis && this.flashlightOn && this.battery > 0;
    if (!vis) {
      this.flashlight.castShadow = false;
      (this.swingMesh.material as THREE.MeshBasicMaterial).opacity = 0;
    }
  }

  public reset(map?: TownMap) {
    if (map) {
      this.position.set(
        map.gridToWorldX(map.playerSpawn.gx),
        0,
        map.gridToWorldZ(map.playerSpawn.gz)
      );
    } else {
      this.position.set(0, 0, 5.5);
    }
    this.hp = 100;
    this.stamina = 100;
    this.hunger = 100;
    this.battery = 100;
    this.bleeding = false;
    this.bandages = 2;
    this.food = 2;
    this.kills = 0;
    this.flashlightOn = true;
    this.crouching = false;
    this.isDead = false;
    this.actionLockTimer = 0;
    this.hurtFlashTimer = 0;
    this.rig.root.visible = true;
    this.rig.root.position.copy(this.position);
    this.rig.play('Idle', 0.1);
    this.rig.setVisualState(1.0, false);
  }

  public update(
    dt: number,
    moveInput: THREE.Vector2,
    wantSprint: boolean,
    world: WorldState,
    sound: SoundEngine,
    onNoise: (pos: THREE.Vector3, radius: number) => void
  ) {
    this.rig.mixer.update(dt);
    if (this.isDead) return;

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.shoveCooldown = Math.max(0, this.shoveCooldown - dt);
    this.actionLockTimer = Math.max(0, this.actionLockTimer - dt);

    this.hunger = Math.max(0, this.hunger - dt * 0.16);
    if (this.bleeding) {
      this.hp = Math.max(0, this.hp - dt * 2.4);
    } else if (this.hunger > 45 && this.hp < 100) {
      this.hp = Math.min(100, this.hp + dt * 0.45);
    }

    if (this.hp <= 0) {
      this.isDead = true;
      this.flashlight.intensity = 0;
      this.flashlight.visible = false;
      return;
    }

    const moving = moveInput.lengthSq() > 0.001;
    this.sprinting = moving && wantSprint && !this.crouching && this.stamina > 8;

    let speed = 4.1;
    if (this.crouching) speed = 2.25;
    else if (this.sprinting) speed = 6.9;

    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - dt * 20);
    } else {
      const regen = moving ? 7.5 : 15;
      this.stamina = Math.min(100, this.stamina + dt * regen);
    }

    if (moving) {
      const invLen = 1 / Math.hypot(moveInput.x, moveInput.y);
      this.position.x += moveInput.x * invLen * speed * dt;
      this.position.z += moveInput.y * invLen * speed * dt;
      world.resolveCircleCollision(this.position, this.radius);

      this.footstepTimer -= dt;
      if (this.footstepTimer <= 0) {
        this.footstepTimer = this.sprinting ? 0.27 : this.crouching ? 0.52 : 0.39;
        sound.playFootstep(this.sprinting);
        if (!this.crouching) {
          onNoise(this.position, this.sprinting ? 13.5 : 5.5);
        }
      }
    }

    if (this.actionLockTimer <= 0) {
      if (moving) {
        this.rig.play(this.sprinting ? 'Run' : 'Walk', 0.12);
      } else {
        this.rig.play('Idle', 0.18);
      }
    }

    const targetYaw = Math.atan2(this.aimDir.x, this.aimDir.z);
    this.facingAngle = lerpAngle(this.facingAngle, targetYaw, Math.min(1, dt * 16));
    this.rig.root.rotation.y = this.facingAngle;
    this.rig.root.position.set(this.position.x, 0, this.position.z);

    const targetScaleY = this.crouching ? 0.86 : 1.05;
    this.rig.root.scale.y = THREE.MathUtils.lerp(this.rig.root.scale.y, targetScaleY, Math.min(1, dt * 12));

    // Flashlight battery drain & shadow pass skip when OFF
    const activeLight = this.flashlightOn && this.battery > 0;
    this.flashlight.visible = activeLight;
    this.flashlight.castShadow = activeLight;
    if (activeLight) {
      this.battery = Math.max(0, this.battery - dt * 0.32);
      const lowFlicker = this.battery < 12 ? (Math.random() > 0.2 ? 1 : 0.25) : 1;
      this.flashlight.intensity = 26 * lowFlicker;
      this.flashlight.position.set(
        this.position.x + this.aimDir.x * 0.35,
        1.18,
        this.position.z + this.aimDir.z * 0.35
      );
      this.flashlightTarget.position.set(
        this.position.x + this.aimDir.x * 11.5,
        0.15,
        this.position.z + this.aimDir.z * 11.5
      );
    }

    if (this.hurtFlashTimer > 0) {
      this.hurtFlashTimer -= dt;
      this.rig.setVisualState(1.0, true);
    } else {
      this.rig.setVisualState(1.0, false);
    }

    if (this.swingVisualTimer > 0) {
      this.swingVisualTimer -= dt;
      const mat = this.swingMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, (this.swingVisualTimer / 0.18) * 0.48);
      this.swingMesh.position.set(this.position.x, 0.9, this.position.z);
    }
  }

  public canAttack(): boolean {
    return !this.isDead && this.attackCooldown <= 0 && this.stamina >= 10;
  }

  public triggerAttack(): boolean {
    if (!this.canAttack()) return false;
    this.attackCooldown = 0.5;
    this.actionLockTimer = 0.44;
    this.stamina = Math.max(0, this.stamina - 12);
    this.swingVisualTimer = 0.18;
    const angle = Math.atan2(-this.aimDir.z, this.aimDir.x);
    this.swingMesh.rotation.z = angle;
    this.rig.play('Attack', 0.06, true);
    return true;
  }

  public canShove(): boolean {
    return !this.isDead && this.shoveCooldown <= 0 && this.stamina >= 8;
  }

  public triggerShove(): boolean {
    if (!this.canShove()) return false;
    this.shoveCooldown = 0.65;
    this.actionLockTimer = 0.42;
    this.stamina = Math.max(0, this.stamina - 10);
    this.rig.play('Shove', 0.06, true);
    return true;
  }

  public takeDamage(amount: number, bleedChance: number, sound: SoundEngine): boolean {
    if (this.isDead) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hurtFlashTimer = 0.18;
    sound.playHurt();
    if (Math.random() < bleedChance) {
      this.bleeding = true;
      return true;
    }
    return false;
  }
}

interface Zombie {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rig: AnimatedRig;
  facingAngle: number;
  hp: number;
  speed: number;
  state: 'idle' | 'investigate' | 'chase' | 'dead';
  investigateTarget: THREE.Vector3 | null;
  attackTimer: number;
  attackAnimTimer: number;
  deathSettleTimer: number;
  hitFlash: number;
  groanTimer: number;
  visibilityAlpha: number;
}

interface BloodParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

export class ZombieManager {
  private zombies: Zombie[] = [];
  private particles: BloodParticle[] = [];
  private bloodGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  private bloodMat = new THREE.MeshBasicMaterial({ color: 0x7c1518 });

  constructor(private scene: THREE.Scene, private models: ModelAssets, initialMap: TownMap) {
    this.spawnFromMap(initialMap);
  }

  public clear() {
    for (const z of this.zombies) {
      this.scene.remove(z.rig.root);
      if (z.rig.uniqueMat) z.rig.uniqueMat.dispose();
    }
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.zombies = [];
    this.particles = [];
  }

  public reset(map: TownMap) {
    this.clear();
    this.spawnFromMap(map);
  }

  public getAliveCount(): number {
    let count = 0;
    for (let i = 0; i < this.zombies.length; i++) {
      if (this.zombies[i].state !== 'dead') count++;
    }
    return count;
  }

  private spawnFromMap(map: TownMap) {
    map.zombieSpawns.forEach(({ gx, gz }, idx) => {
      const x = map.gridToWorldX(gx);
      const z = map.gridToWorldZ(gz);
      const rig = this.models.createRig('zombie', idx % 4);
      rig.root.position.set(x, 0, z);
      const scaleVar = 0.96 + (idx % 4) * 0.04;
      rig.root.scale.setScalar(scaleVar);
      const initialYaw = (idx * 1.7) % (Math.PI * 2);
      rig.root.rotation.y = initialYaw;
      rig.root.visible = false;
      this.scene.add(rig.root);

      rig.mixer.update(Math.random() * 1.5);

      this.zombies.push({
        pos: new THREE.Vector3(x, 0, z),
        vel: new THREE.Vector3(),
        rig,
        facingAngle: initialYaw,
        hp: 100,
        speed: 1.75 + Math.random() * 0.9,
        state: 'idle',
        investigateTarget: null,
        attackTimer: 0,
        attackAnimTimer: 0,
        deathSettleTimer: 0,
        hitFlash: 0,
        groanTimer: 2 + Math.random() * 8,
        visibilityAlpha: 0,
      });
    });
  }

  public alertNoise(origin: THREE.Vector3, radius: number) {
    const rSq = radius * radius;
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (z.state === 'dead') continue;
      if (z.pos.distanceToSquared(origin) <= rSq) {
        if (z.state !== 'chase') {
          z.state = 'investigate';
          if (!z.investigateTarget) z.investigateTarget = origin.clone();
          else z.investigateTarget.copy(origin);
        }
      }
    }
  }

  public handlePlayerAttack(
    player: Player,
    sound: SoundEngine,
    isShove: boolean,
    onKill: () => void
  ): number {
    let hits = 0;
    const range = isShove ? 2.2 : 2.4;
    const minDot = isShove ? 0.15 : 0.3;

    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (z.state === 'dead') continue;
      _tmpVec.subVectors(z.pos, player.position);
      const dist = _tmpVec.length();
      if (dist > range || dist < 0.001) continue;
      _tmpVec.multiplyScalar(1 / dist);
      const dot = _tmpVec.x * player.aimDir.x + _tmpVec.z * player.aimDir.z;
      if (dot < minDot) continue;

      hits++;
      const knock = isShove ? 7.8 : 5.4;
      z.vel.x += _tmpVec.x * knock;
      z.vel.z += _tmpVec.z * knock;
      z.state = 'chase';
      z.hitFlash = 0.16;

      if (!isShove) {
        const dmg = 38 + Math.random() * 22;
        z.hp -= dmg;
        this.spawnBlood(z.pos, _tmpVec);
        if (z.hp <= 0) {
          this.killZombie(z, onKill);
        }
      }
    }

    if (hits > 0) {
      sound.playHit(!isShove);
    } else if (isShove) {
      sound.playShove();
    } else {
      sound.playSwing();
    }
    return hits;
  }

  private killZombie(z: Zombie, onKill: () => void) {
    z.state = 'dead';
    z.deathSettleTimer = 0.85;
    z.hitFlash = 0;
    z.rig.setVisualState(1.0, false);
    for (let i = 0; i < z.rig.skinnedMeshes.length; i++) {
      z.rig.skinnedMeshes[i].castShadow = false;
    }
    z.rig.play('Die', 0.08, true);
    onKill();
  }

  private spawnBlood(pos: THREE.Vector3, dir: THREE.Vector3) {
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(this.bloodGeo, this.bloodMat);
      m.position.set(pos.x, 1.0 + Math.random() * 0.35, pos.z);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(
          dir.x * (1.8 + Math.random() * 2.5) + (Math.random() - 0.5) * 1.8,
          1.4 + Math.random() * 2.0,
          dir.z * (1.8 + Math.random() * 2.5) + (Math.random() - 0.5) * 1.8
        ),
        life: 0.45 + Math.random() * 0.25,
      });
    }
  }

  public update(
    dt: number,
    player: Player,
    world: WorldState,
    sound: SoundEngine,
    onPlayerBleed: () => void
  ) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 9.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.05) {
        p.mesh.position.y = 0.05;
        p.vel.multiplyScalar(0.3);
      }
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }

    const zombies = this.zombies;
    const count = zombies.length;

    for (let i = 0; i < count; i++) {
      const z = zombies[i];

      if (z.state === 'dead') {
        // Freeze bone skinning CPU cost once corpse has collapsed!
        if (z.deathSettleTimer > 0) {
          z.deathSettleTimer -= dt;
          z.rig.mixer.update(dt);
        }
        continue;
      }

      const dxP = player.position.x - z.pos.x;
      const dzP = player.position.z - z.pos.z;
      const distSq = dxP * dxP + dzP * dzP;
      const dist = Math.sqrt(distSq);
      if (dist > 0.001) {
        _dirToPlayer.set(dxP / dist, 0, dzP / dist);
      } else {
        _dirToPlayer.set(0, 0, 1);
      }

      // PZ-Style Vision Cone & Wall Line-of-Sight Check
      const maxSightDist = player.flashlightOn && player.battery > 0 ? 20.0 : 12.5;
      let canSee = false;
      if (dist < maxSightDist) {
        const aimDot = -_dirToPlayer.x * player.aimDir.x - _dirToPlayer.z * player.aimDir.z;
        if (aimDot > 0.2 || dist < 2.8) {
          canSee = world.hasLineOfSight(player.position, z.pos);
        }
      }

      const targetAlpha = canSee ? 1.0 : 0.0;
      z.visibilityAlpha = THREE.MathUtils.lerp(z.visibilityAlpha, targetAlpha, Math.min(1, dt * 9));
      const visible = z.visibilityAlpha > 0.04;
      z.rig.root.visible = visible;

      // Only update skeletal animation & material state if visible to camera!
      if (visible) {
        z.rig.mixer.update(dt);
        if (z.hitFlash > 0) z.hitFlash -= dt;
        z.rig.setVisualState(z.visibilityAlpha, z.hitFlash > 0);
        const castShad = z.visibilityAlpha > 0.55;
        for (let k = 0; k < z.rig.skinnedMeshes.length; k++) {
          z.rig.skinnedMeshes[k].castShadow = castShad;
        }
      } else if (z.hitFlash > 0) {
        z.hitFlash = Math.max(0, z.hitFlash - dt);
      }

      // Zombie perception of player
      if (!player.isDead && z.state !== 'chase') {
        const detectRange = player.crouching ? 5.5 : 10.5;
        if (dist < detectRange && world.hasLineOfSight(z.pos, player.position)) {
          z.state = 'chase';
        }
      }

      let moveX = 0;
      let moveZ = 0;

      if (z.state === 'chase' && !player.isDead) {
        if (dist > 0.92) {
          moveX = _dirToPlayer.x * z.speed;
          moveZ = _dirToPlayer.z * z.speed;
        }
        z.groanTimer -= dt;
        if (z.groanTimer <= 0 && dist < 11) {
          z.groanTimer = 4.5 + Math.random() * 6;
          sound.playZombieGroan();
        }
        if (dist > 22) {
          z.state = 'idle';
        }
      } else if (z.state === 'investigate' && z.investigateTarget) {
        const tx = z.investigateTarget.x - z.pos.x;
        const tz = z.investigateTarget.z - z.pos.z;
        const dT = Math.hypot(tx, tz);
        if (dT > 0.85) {
          moveX = (tx / dT) * (z.speed * 0.72);
          moveZ = (tz / dT) * (z.speed * 0.72);
        } else {
          z.state = 'idle';
          z.investigateTarget = null;
        }
      }

      // Soft separation between nearby active zombies
      if (z.state !== 'idle' || z.vel.lengthSq() > 0.01) {
        for (let j = 0; j < count; j++) {
          if (i === j) continue;
          const other = zombies[j];
          if (other.state === 'dead') continue;
          const dx = z.pos.x - other.pos.x;
          const dz = z.pos.z - other.pos.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < 0.75 && dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            const push = (0.87 - d) * 2.2;
            moveX += (dx / d) * push;
            moveZ += (dz / d) * push;
          }
        }
      }

      z.pos.x += (moveX + z.vel.x) * dt;
      z.pos.z += (moveZ + z.vel.z) * dt;
      z.vel.multiplyScalar(Math.exp(-8.5 * dt));

      world.resolveCircleCollision(z.pos, 0.4);
      z.rig.root.position.set(z.pos.x, 0, z.pos.z);

      const speedMag = Math.hypot(moveX, moveZ);
      if (z.state === 'chase' && !player.isDead) {
        const yaw = Math.atan2(_dirToPlayer.x, _dirToPlayer.z);
        z.facingAngle = lerpAngle(z.facingAngle, yaw, Math.min(1, dt * 8));
      } else if (speedMag > 0.2) {
        const yaw = Math.atan2(moveX, moveZ);
        z.facingAngle = lerpAngle(z.facingAngle, yaw, Math.min(1, dt * 6));
      }
      z.rig.root.rotation.y = z.facingAngle;

      z.attackTimer = Math.max(0, z.attackTimer - dt);
      z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);
      if (dist < 1.1 && !player.isDead && z.attackTimer <= 0 && z.hitFlash <= 0) {
        z.attackTimer = 1.2;
        z.attackAnimTimer = 0.65;
        if (visible) z.rig.play('Attack', 0.08, true);
        const causedBleed = player.takeDamage(14, 0.35, sound);
        if (causedBleed) onPlayerBleed();
      }

      if (visible && z.attackAnimTimer <= 0) {
        if (speedMag > 0.25) {
          z.rig.play('Walk', 0.16);
        } else {
          z.rig.play('Idle', 0.2);
        }
      }
    }
  }
}
