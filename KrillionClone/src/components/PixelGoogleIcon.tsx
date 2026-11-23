import type { SVGProps } from "react";

export interface PixelGoogleIconProps extends SVGProps<SVGSVGElement> {
  size?: number | string;
  color?: string;
}

/**
 * Pixel-art Google "G" logo rendered on a 16x16 crisp-edge grid as an SVG.
 * Defaults to white (#ffffff), or accepts custom accent colors (e.g. #4de3ff) or "currentColor".
 */
export function PixelGoogleIcon({
  size = 20,
  color = "#ffffff",
  className = "",
  style,
  ...props
}: PixelGoogleIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill={color}
      xmlns="http://www.w3.org/2000/svg"
      shapeRendering="crispEdges"
      className={`inline-block shrink-0 select-none ${className}`}
      style={style}
      aria-hidden="true"
      {...props}
    >
      {/* Top Arc */}
      <rect x="5" y="1" width="6" height="1" />
      <rect x="3" y="2" width="3" height="1" />
      <rect x="10" y="2" width="3" height="1" />
      <rect x="2" y="3" width="2" height="1" />
      <rect x="12" y="3" width="2" height="1" />
      <rect x="1" y="4" width="2" height="1" />
      <rect x="13" y="4" width="2" height="1" />

      {/* Left Upper Arc */}
      <rect x="1" y="5" width="2" height="1" />
      <rect x="0" y="6" width="2" height="3" />

      {/* Left Lower & Bottom Arc */}
      <rect x="0" y="9" width="2" height="1" />
      <rect x="1" y="10" width="2" height="1" />
      <rect x="1" y="11" width="2" height="1" />
      <rect x="13" y="11" width="2" height="1" />
      <rect x="2" y="12" width="2" height="1" />
      <rect x="12" y="12" width="2" height="1" />
      <rect x="3" y="13" width="3" height="1" />
      <rect x="10" y="13" width="3" height="1" />
      <rect x="5" y="14" width="6" height="1" />

      {/* Crossbar & Right Post */}
      <rect x="7" y="7" width="8" height="2" />
      <rect x="13" y="9" width="2" height="2" />
    </svg>
  );
}

export default PixelGoogleIcon;
