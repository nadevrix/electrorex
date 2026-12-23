import { THINGS, type ThingName } from "@/lib/art";

interface Props {
  name: ThingName;
  /** Only when the picture says something the words beside it do not. */
  alt?: string;
  /** Widest it is shown, in pixels, to choose the file. */
  width?: number;
  className?: string;
  eager?: boolean;
}

export function Thing({ name, alt = "", width = 280, className = "", eager = false }: Props) {
  const [w, h] = THINGS[name];
  const small = Math.round((176 * w) / Math.max(w, h));
  return (
    <img
      src={`/art/things/${name}.webp`}
      srcSet={`/art/things/${name}-s.webp ${small}w, /art/things/${name}.webp ${w}w`}
      sizes={`${width}px`}
      alt={alt}
      width={w}
      height={h}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={`object-contain ${className}`}
    />
  );
}
