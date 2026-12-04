import * as THREE from 'three';

function makePixelTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  draw(ctx, width, height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

function seededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface TextureBundle {
  grass: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  asphaltLineH: THREE.CanvasTexture;
  asphaltLineV: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  woodFloor: THREE.CanvasTexture;
  tileFloor: THREE.CanvasTexture;
  brickWall: THREE.CanvasTexture;
  brickBump: THREE.CanvasTexture;
  plasterWall: THREE.CanvasTexture;
  woodWall: THREE.CanvasTexture;
  roofTar: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  shelf: THREE.CanvasTexture;
  shelfMed: THREE.CanvasTexture;
  doorWood: THREE.CanvasTexture;
}

export function createProceduralTextures(): TextureBundle {
  const rand = seededRandom(1990);

  // 1. Overgrown 1990s Lawn Grass (repeats across 120m base terrain)
  const grass = makePixelTexture(
    32,
    32,
    (ctx, w, h) => {
      ctx.fillStyle = '#2b3626';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const n = rand();
          if (n > 0.78) ctx.fillStyle = '#394830';
          else if (n > 0.65) ctx.fillStyle = '#444b31';
          else if (n < 0.2) ctx.fillStyle = '#1f281b';
          else continue;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    36,
    36
  );

  // 2. Damp 1990s Asphalt 1m Tile (16x16 px)
  const drawAsphaltBase = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#262930';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = rand();
        if (n > 0.76) {
          ctx.fillStyle = '#31353e';
          ctx.fillRect(x, y, 1, 1);
        } else if (n < 0.2) {
          ctx.fillStyle = '#1c1f25';
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  };

  const asphalt = makePixelTexture(16, 16, drawAsphaltBase);

  const asphaltLineH = makePixelTexture(16, 16, (ctx, w, h) => {
    drawAsphaltBase(ctx, w, h);
    ctx.fillStyle = '#c49d48';
    ctx.fillRect(2, 7, 10, 2);
  });

  const asphaltLineV = makePixelTexture(16, 16, (ctx, w, h) => {
    drawAsphaltBase(ctx, w, h);
    ctx.fillStyle = '#c49d48';
    ctx.fillRect(7, 2, 2, 10);
  });

  // 3. Concrete Sidewalk 1m Tile
  const sidewalk = makePixelTexture(16, 16, (ctx, w, h) => {
    ctx.fillStyle = '#5c5f63';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = rand();
        if (n > 0.82) ctx.fillStyle = '#6b6e72';
        else if (n < 0.16) ctx.fillStyle = '#4d5054';
        else continue;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = '#3c3e42';
    ctx.fillRect(0, 0, w, 1);
    ctx.fillRect(0, 0, 1, h);
  });

  // 4. Interior Wood Plank 1m Tile
  const woodFloor = makePixelTexture(16, 16, (ctx, w, h) => {
    const shades = ['#544030', '#5e4836', '#4a3728', '#664f3c'];
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = shades[Math.floor(rand() * shades.length)];
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = '#312319';
      ctx.fillRect(0, y, w, 1);
      const seam = Math.floor(rand() * 12) + 2;
      ctx.fillRect(seam, y, 1, 4);
    }
  });

  // 5. 1990s Store / Police Checkered Vinyl Tile Floor
  const tileFloor = makePixelTexture(16, 16, (ctx, w, h) => {
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        const light = (tx + ty) % 2 === 0;
        ctx.fillStyle = light ? '#9a9689' : '#4a5258';
        ctx.fillRect(tx * 8, ty * 8, 8, 8);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(tx * 8, ty * 8, 8, 1);
        ctx.fillRect(tx * 8, ty * 8, 1, 8);
      }
    }
  });

  // 6. Weathered Red Brick Wall + Bump
  const brickWall = makePixelTexture(16, 32, (ctx, w, h) => {
    ctx.fillStyle = '#3c3734';
    ctx.fillRect(0, 0, w, h);
    const brickColors = ['#6f3d35', '#62352e', '#78453b', '#59302a', '#6b3f36'];
    const bh = 4;
    const bw = 8;
    for (let row = 0; row < h / bh; row++) {
      const offset = (row % 2) * 4;
      for (let col = -1; col < w / bw + 1; col++) {
        ctx.fillStyle = brickColors[Math.floor(rand() * brickColors.length)];
        ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 1, bh - 1);
      }
    }
    ctx.fillStyle = 'rgba(18, 22, 16, 0.32)';
    ctx.fillRect(0, h - 5, w, 5);
  });

  const brickBump = makePixelTexture(
    16,
    32,
    (ctx, w, h) => {
      ctx.fillStyle = '#303030';
      ctx.fillRect(0, 0, w, h);
      const bh = 4;
      const bw = 8;
      for (let row = 0; row < h / bh; row++) {
        const offset = (row % 2) * 4;
        for (let col = -1; col < w / bw + 1; col++) {
          ctx.fillStyle = '#dcdcdc';
          ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 1, bh - 1);
        }
      }
    },
    1,
    1,
    false
  );

  // 7. Concrete Plaster Wall
  const plasterWall = makePixelTexture(16, 32, (ctx, w, h) => {
    ctx.fillStyle = '#63615b';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = rand();
        if (n > 0.84) ctx.fillStyle = '#737069';
        else if (n < 0.15) ctx.fillStyle = '#504e49';
        else continue;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = '#42433e';
    ctx.fillRect(0, h - 5, w, 5);
  });

  // 8. 1990s Interior Wallpaper + Wood Wainscot Wall
  const woodWall = makePixelTexture(16, 32, (ctx, w, h) => {
    // Upper muted cream/sage wallpaper
    ctx.fillStyle = '#7d7a6c';
    ctx.fillRect(0, 0, w, 20);
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(x, 0, 1, 20);
    }
    // Chair rail trim
    ctx.fillStyle = '#3d2b1d';
    ctx.fillRect(0, 20, w, 2);
    // Lower wood paneling
    ctx.fillStyle = '#543c29';
    ctx.fillRect(0, 22, w, 10);
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = '#3a281b';
      ctx.fillRect(x, 22, 1, 10);
    }
  });

  // 9. Flat Tar / Shingle Roof 1m Tile
  const roofTar = makePixelTexture(16, 16, (ctx, w, h) => {
    ctx.fillStyle = '#292c30';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (rand() > 0.8) {
          ctx.fillStyle = '#35393e';
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, 0, w, 1);
  });

  // 10. Wooden Supply Crate
  const crate = makePixelTexture(16, 16, (ctx, w, h) => {
    ctx.fillStyle = '#6d5034';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#4a3420';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, h - 2, w, 2);
    ctx.fillRect(0, 0, 2, h);
    ctx.fillRect(w - 2, 0, 2, h);
    ctx.fillRect(0, 7, w, 2);
    ctx.fillStyle = '#5a3f27';
    for (let i = 2; i < 14; i++) {
      ctx.fillRect(i, i, 2, 1);
    }
  });

  // 11. Store Food Shelf
  const shelf = makePixelTexture(16, 16, (ctx, w, h) => {
    ctx.fillStyle = '#3a3d42';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#222428';
    ctx.fillRect(1, 2, 14, 3);
    ctx.fillRect(1, 7, 14, 3);
    ctx.fillRect(1, 12, 14, 3);
    ctx.fillStyle = '#9c3e35';
    ctx.fillRect(2, 3, 3, 2);
    ctx.fillStyle = '#b99344';
    ctx.fillRect(6, 3, 2, 2);
    ctx.fillStyle = '#4e7758';
    ctx.fillRect(10, 3, 3, 2);
    ctx.fillStyle = '#4f6d8c';
    ctx.fillRect(3, 8, 4, 2);
    ctx.fillStyle = '#a8643a';
    ctx.fillRect(9, 8, 3, 2);
  });

  // 12. Medical / Pharmacy Cabinet
  const shelfMed = makePixelTexture(16, 16, (ctx, w, h) => {
    ctx.fillStyle = '#aeb6bd';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#6f7982';
    ctx.fillRect(0, 0, w, 1);
    ctx.fillRect(0, 0, 1, h);
    ctx.fillStyle = '#2a3640';
    ctx.fillRect(2, 2, 12, 5);
    // Red cross emblem
    ctx.fillStyle = '#b83232';
    ctx.fillRect(7, 9, 2, 5);
    ctx.fillRect(5, 11, 6, 1);
  });

  // 13. Wooden Door
  const doorWood = makePixelTexture(16, 32, (ctx, w, h) => {
    ctx.fillStyle = '#5a3e28';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3b2718';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, 0, 2, h);
    ctx.fillRect(w - 2, 0, 2, h);
    ctx.fillStyle = '#4c3421';
    ctx.fillRect(3, 4, 10, 10);
    ctx.fillRect(3, 17, 10, 12);
    ctx.fillStyle = '#d4b05c';
    ctx.fillRect(12, 15, 2, 2);
  });

  return {
    grass,
    asphalt,
    asphaltLineH,
    asphaltLineV,
    sidewalk,
    woodFloor,
    tileFloor,
    brickWall,
    brickBump,
    plasterWall,
    woodWall,
    roofTar,
    crate,
    shelf,
    shelfMed,
    doorWood,
  };
}
