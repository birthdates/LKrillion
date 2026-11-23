export type CloudTone = 1 | 2 | 3;

export interface CloudSpan {
  x: number;
  y: number;
  w: number;
  tone: CloudTone;
}

export interface CompiledCloudSprite {
  cols: number;
  rows: number;
  spans: CloudSpan[];
}

export interface PixelCloud {
  x: number;
  yRatio: number;
  scale: number;
  speed: number;
  opacity: number;
  variant: number;
  flipX: boolean;
}

export interface CloudPalette {
  highlight: string;
  midtone: string;
  shadow: string;
}

const CLOUD_CELL_SIZE = 7;
const SUN_CELL_SIZE = 7;
const SUN_GLOW_RADIUS = 118;

const RAW_SUN_PATTERN: readonly string[] = [
  "....1111....",
  "..11222211..",
  ".1222222221.",
  ".1222222221.",
  "122222222221",
  "122222222221",
  "122222222221",
  "122222222221",
  ".1222222221.",
  ".1222222221.",
  "..11222211..",
  "....1111....",
];

// 7 distinct flat-bottomed pixel-art cloud shapes:
// '3' = sunlit top highlight, '2' = bright puffy body, '1' = soft underside base shadow
const RAW_CLOUD_PATTERNS: readonly (readonly string[])[] = [
  // 0: Wide multi-lobe cumulus bank (sprawling flat base, irregular peaks)
  [
    "......33333..............33333....",
    "....333333333..........33333333...",
    "...33322223333..3333..3332223333..",
    "..3322222222333333333322222222333.",
    ".322222222222222222222222222222333",
    ".222222222222222222222222222222222",
    ".11111122222222222222222221111111.",
    ".....111111111111111111111........",
  ],
  // 1: Classic tall billowy cumulus (left shoulder, tall central dome, flat base)
  [
    "...........33333............",
    ".........333333333..........",
    ".....33333222223333.........",
    "...333322222222223333.......",
    "..3322222222222222233333....",
    "..222222222222222222223333..",
    ".22222222222222222222222333.",
    ".111222222222222222222222222",
    "..1111111111111111111111111.",
  ],
  // 2: Asymmetric trailing cumulus (low wispy tail rising into puffy right peak)
  [
    "...................3333.....",
    ".................33333333...",
    "...........3333.3332223333..",
    ".........333333332222222333.",
    "......3333222222222222222333",
    "...3332222222222222222222222",
    ".222222222222222222222222222",
    ".11111111111111111111111111.",
  ],
  // 3: Small puffy cumulus
  [
    "......33333.......",
    "....33333333......",
    "..333222223333....",
    ".32222222222333...",
    ".222222222222222..",
    ".111111111111111..",
  ],
  // 4: Medium asymmetric twin-puff cumulus (flat base, big left dome + lower right puff)
  [
    ".....33333..............",
    "...333333333....3333....",
    "..3322222233333333333...",
    ".322222222222222222333..",
    ".2222222222222222222233.",
    ".2222222222222222222222.",
    ".1111111111111111111111.",
  ],
  // 5: Tiny distant puff
  [
    "....3333.....",
    "..33322333...",
    ".2222222222..",
    ".1111111111..",
  ],
  // 6: Long flat high-altitude stratus
  [
    ".......3333333............",
    "...3333222222333333.......",
    ".22222222222222222223333..",
    ".11111111111111111111111..",
  ],
];

function compileCloudSprite(rows: readonly string[]): CompiledCloudSprite {
  const spans: CloudSpan[] = [];
  let maxCols = 0;

  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    if (row.length > maxCols) maxCols = row.length;

    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === "1" || ch === "2" || ch === "3") {
        const tone = Number(ch) as CloudTone;
        let end = x + 1;
        while (end < row.length && row[end] === ch) {
          end++;
        }
        spans.push({ x, y, w: end - x, tone });
        x = end;
      } else {
        x++;
      }
    }
  }

  return { cols: maxCols, rows: rows.length, spans };
}

export const CLOUD_SPRITES: readonly CompiledCloudSprite[] =
  RAW_CLOUD_PATTERNS.map(compileCloudSprite);

const SUN_SPRITE: CompiledCloudSprite = compileCloudSprite(RAW_SUN_PATTERN);

export function drawPixelSun(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  isGoldenHour: boolean
): void {
  const sx = Math.round(cx);
  const sy = Math.round(cy);

  // Soft atmospheric halo behind the pixel disc
  const sunGlow = ctx.createRadialGradient(
    sx,
    sy,
    SUN_CELL_SIZE * 4,
    sx,
    sy,
    SUN_GLOW_RADIUS
  );
  sunGlow.addColorStop(
    0,
    isGoldenHour ? "rgba(255, 195, 110, 0.56)" : "rgba(255, 240, 175, 0.52)"
  );
  sunGlow.addColorStop(
    0.5,
    isGoldenHour ? "rgba(255, 175, 100, 0.2)" : "rgba(255, 232, 155, 0.18)"
  );
  sunGlow.addColorStop(1, "rgba(255, 224, 130, 0)");
  ctx.fillStyle = sunGlow;
  ctx.beginPath();
  ctx.arc(sx, sy, SUN_GLOW_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  const originX = Math.round(sx - (SUN_SPRITE.cols * SUN_CELL_SIZE) / 2);
  const originY = Math.round(sy - (SUN_SPRITE.rows * SUN_CELL_SIZE) / 2);

  const rimColor = isGoldenHour ? "#ffad5c" : "#f7d983";
  const coreColor = isGoldenHour ? "#ffd68a" : "#fff0b5";

  ctx.fillStyle = rimColor;
  for (const span of SUN_SPRITE.spans) {
    if (span.tone === 1) {
      ctx.fillRect(
        originX + span.x * SUN_CELL_SIZE,
        originY + span.y * SUN_CELL_SIZE,
        span.w * SUN_CELL_SIZE,
        SUN_CELL_SIZE
      );
    }
  }

  ctx.fillStyle = coreColor;
  for (const span of SUN_SPRITE.spans) {
    if (span.tone === 2) {
      ctx.fillRect(
        originX + span.x * SUN_CELL_SIZE,
        originY + span.y * SUN_CELL_SIZE,
        span.w * SUN_CELL_SIZE,
        SUN_CELL_SIZE
      );
    }
  }
}

export function getCloudPixelWidth(cloud: PixelCloud): number {
  const sprite = CLOUD_SPRITES[cloud.variant % CLOUD_SPRITES.length];
  return sprite.cols * CLOUD_CELL_SIZE * cloud.scale;
}

/**
 * Creates a diverse, parallax-layered sky of pixel-art clouds in varied shapes and sizes.
 */
export function createInitialClouds(canvasWidth: number): PixelCloud[] {
  return [
    // Large sprawling bank near top-left
    {
      x: canvasWidth * 0.05,
      yRatio: 0.02,
      scale: 1.35,
      speed: 10,
      opacity: 0.94,
      variant: 0,
      flipX: false,
    },
    // Compact high wispy puff near top-center
    {
      x: canvasWidth * 0.54,
      yRatio: 0.01,
      scale: 0.95,
      speed: 7,
      opacity: 0.85,
      variant: 3,
      flipX: false,
    },
    // Tall billowy cumulus behind center title area
    {
      x: canvasWidth * 0.34,
      yRatio: 0.28,
      scale: 1.25,
      speed: 13,
      opacity: 0.92,
      variant: 1,
      flipX: false,
    },
    // Asymmetric trailing wedge on the lower right
    {
      x: canvasWidth * 0.78,
      yRatio: 0.34,
      scale: 1.15,
      speed: 12,
      opacity: 0.9,
      variant: 2,
      flipX: false,
    },
    // Chunky twin-dome cloud drifting in from the left edge
    {
      x: -canvasWidth * 0.04,
      yRatio: 0.32,
      scale: 1.05,
      speed: 11,
      opacity: 0.86,
      variant: 4,
      flipX: false,
    },
    // Long sleek cirrus streak high in the distance
    {
      x: canvasWidth * 0.66,
      yRatio: 0.14,
      scale: 0.8,
      speed: 6,
      opacity: 0.68,
      variant: 6,
      flipX: true,
    },
    // Tiny distant puff for depth
    {
      x: canvasWidth * 0.22,
      yRatio: 0.18,
      scale: 0.7,
      speed: 6.5,
      opacity: 0.62,
      variant: 5,
      flipX: false,
    },
    // Lower horizon mid-sized mirrored wedge
    {
      x: canvasWidth * 0.12,
      yRatio: 0.52,
      scale: 0.85,
      speed: 9,
      opacity: 0.74,
      variant: 2,
      flipX: true,
    },
    // Distant small mirrored tuft near right sky
    {
      x: canvasWidth * 0.88,
      yRatio: 0.12,
      scale: 0.65,
      speed: 5.5,
      opacity: 0.58,
      variant: 5,
      flipX: true,
    },
  ];
}

export function getCloudPalette(
  alpha: number,
  options: { isNight: boolean; isGoldenHour: boolean; isStorm: boolean }
): CloudPalette {
  if (options.isNight) {
    return {
      highlight: `rgba(170, 200, 232, ${alpha * 0.62})`,
      midtone: `rgba(128, 158, 196, ${alpha * 0.54})`,
      shadow: `rgba(74, 98, 136, ${alpha * 0.48})`,
    };
  }
  if (options.isGoldenHour) {
    return {
      highlight: `rgba(255, 240, 220, ${alpha * 0.96})`,
      midtone: `rgba(255, 212, 184, ${alpha * 0.92})`,
      shadow: `rgba(224, 146, 128, ${alpha * 0.86})`,
    };
  }
  if (options.isStorm) {
    return {
      highlight: `rgba(192, 212, 232, ${alpha * 0.92})`,
      midtone: `rgba(154, 178, 204, ${alpha * 0.88})`,
      shadow: `rgba(104, 128, 158, ${alpha * 0.84})`,
    };
  }
  return {
    highlight: `rgba(255, 255, 255, ${alpha})`,
    midtone: `rgba(243, 249, 252, ${alpha * 0.98})`,
    shadow: `rgba(208, 232, 244, ${alpha * 0.94})`,
  };
}

export function drawPixelCloudSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cloud: PixelCloud,
  palette: CloudPalette
): void {
  const sprite = CLOUD_SPRITES[cloud.variant % CLOUD_SPRITES.length];
  const cell = CLOUD_CELL_SIZE;

  ctx.save();
  if (cloud.flipX) {
    ctx.translate(Math.round(cx + sprite.cols * cell * cloud.scale), Math.round(cy));
    ctx.scale(-cloud.scale, cloud.scale);
  } else {
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.scale(cloud.scale, cloud.scale);
  }

  // Batch fills by tone to minimize fillStyle state changes
  const tones: readonly [CloudTone, string][] = [
    [1, palette.shadow],
    [2, palette.midtone],
    [3, palette.highlight],
  ];

  for (const [tone, color] of tones) {
    ctx.fillStyle = color;
    for (const span of sprite.spans) {
      if (span.tone === tone) {
        ctx.fillRect(span.x * cell, span.y * cell, span.w * cell, cell);
      }
    }
  }

  ctx.restore();
}
