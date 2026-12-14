import Image from "next/image";
import clsx from "clsx";
import type { Shot } from "@/content/home";

/**
 * A real product screenshot in a thin window frame (Homepage SRS §9). Next/Image serves resized,
 * modern formats; images below the fold are lazy-loaded, the hero image is loaded eagerly.
 */
export default function ProductImage({ shot, eager = false, sizes = "(min-width: 1024px) 60vw, 100vw", className }: {
  shot: Shot;
  eager?: boolean;
  sizes?: string;
  className?: string;
}) {
  return (
    <div className={clsx("overflow-hidden rounded-lg border border-line bg-canvas shadow-[0_30px_80px_-40px_color-mix(in_srgb,var(--color-accent)_35%,transparent)]", className)}>
      <Image
        src={shot.src}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        sizes={sizes}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        className="h-auto w-full"
      />
    </div>
  );
}
