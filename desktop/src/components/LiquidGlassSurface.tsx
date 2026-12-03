import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import LiquidGlass from "liquid-glass-react";

interface LiquidGlassSurfaceProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  padding?: string;
  cornerRadius?: number;
  displacementScale?: number;
  blurAmount?: number;
  saturation?: number;
  aberrationIntensity?: number;
  elasticity?: number;
  mode?: "standard" | "polar" | "prominent" | "shader";
  overLight?: boolean;
  mouseContainer?: RefObject<HTMLElement | null> | null;
  onClick?: () => void;
  title?: string;
  variant?: "default" | "accent" | "subtle";
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Layout-safe & theme-adaptive adapter around `rdev/liquid-glass-react`:
 * - Hosts `<LiquidGlass>` inside a ResizeObserver-measured relative box so it sits cleanly
 *   in normal Flexbox/Grid layouts without shifting sibling elements.
 * - Keeps 100% of `liquid-glass-react`'s authentic SVG `feDisplacementMap` refraction,
 *   RGB edge chromatic aberration, diagonal specular borders, and mouse elasticity.
 * - Uses adaptive light/dark glass tokens instead of `liquid-glass-react`'s fixed black
 *   `overLight` dimming curtain so Light Mode glass stays luminous frosted quartz with >= 7:1 ink.
 */
export function LiquidGlassSurface({
  children,
  className = "",
  style,
  padding = "7px 14px",
  cornerRadius = 999,
  displacementScale = 16,
  blurAmount = 0.08,
  saturation = 150,
  aberrationIntensity = 1.1,
  elasticity = 0.18,
  mode = "shader",
  overLight,
  mouseContainer = null,
  onClick,
  title,
  variant = "default",
}: LiquidGlassSurfaceProps) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    const el = sizerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.ceil(rect.width);
      const h = Math.ceil(rect.height);
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children, padding]);

  // Trigger a synthetic resize tick once dimensions lock in so LiquidGlass updates its SVG filter rect
  useEffect(() => {
    if (size.w > 0 && size.h > 0) {
      window.dispatchEvent(new Event("resize"));
    }
  }, [size.w, size.h]);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      className={`lg-host lg-variant-${variant} ${onClick ? "is-interactive" : ""} ${className}`}
      data-tone={overLight === undefined ? undefined : overLight ? "light" : "dark"}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? handleKeyDown : undefined}
      style={{
        width: size.w || undefined,
        height: size.h || undefined,
        borderRadius: cornerRadius,
        ["--lg-w" as string]: size.w ? `${size.w}px` : undefined,
        ["--lg-h" as string]: size.h ? `${size.h}px` : undefined,
        ...style,
      }}
      title={title}
    >
      {/* Hidden ghost sizer preserves exact intrinsic footprint in normal flex/grid flow */}
      <div
        ref={sizerRef}
        className="lg-sizer"
        aria-hidden="true"
        style={{ padding }}
      >
        <div className="lg-inner-content">{children}</div>
      </div>

      {/* Real rdev/liquid-glass-react optical refraction component centered cleanly inside host */}
      <LiquidGlass
        displacementScale={displacementScale}
        blurAmount={blurAmount}
        saturation={saturation}
        aberrationIntensity={aberrationIntensity}
        elasticity={reduced ? 0 : elasticity}
        cornerRadius={cornerRadius}
        padding={padding}
        overLight={false}
        mode={mode}
        mouseContainer={mouseContainer}
        onClick={onClick}
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
        }}
      >
        <div className="lg-inner-content">{children}</div>
      </LiquidGlass>
    </div>
  );
}
