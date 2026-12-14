import { getImageProps } from "next/image";
import { SHOTS } from "@/content/home";

/**
 * The real interface under the hero (Homepage SRS §4.2, §9.3 "mobile layouts must display suitable
 * previews"). Art direction with <picture>: phones get the phone screenshot, larger screens the
 * desktop one, and each device downloads only its own image. Loaded eagerly (it is the hero image).
 */
export default function HeroProductPreview() {
  const desktop = SHOTS.interface;
  const phone = SHOTS.phone;
  const { props: { srcSet: wide } } = getImageProps({ src: desktop.src, alt: desktop.alt, width: desktop.width, height: desktop.height, sizes: "(min-width: 1152px) 1152px, 100vw" });
  const { props: { srcSet: narrow, ...img } } = getImageProps({ src: phone.src, alt: desktop.alt, width: phone.width, height: phone.height, sizes: "320px", loading: "eager", fetchPriority: "high" });
  return (
    <div className="mx-auto max-w-[20rem] overflow-hidden rounded-[1.6rem] border border-line-strong bg-canvas p-1.5 shadow-[0_40px_120px_-50px_color-mix(in_srgb,var(--color-accent)_50%,transparent)] sm:max-w-none sm:rounded-lg sm:p-0">
      <picture>
        <source media="(min-width: 640px)" srcSet={wide} width={desktop.width} height={desktop.height} />
        <source media="(max-width: 639px)" srcSet={narrow} />
        {/* eslint-disable-next-line jsx-a11y/alt-text -- alt comes from getImageProps */}
        <img {...img} className="h-auto w-full rounded-[1.2rem] sm:rounded-none" />
      </picture>
    </div>
  );
}
