import type { ComponentPropsWithoutRef } from "react";

type HomeSectionProps = ComponentPropsWithoutRef<"section"> & {
  contentClassName?: string;
};

export function HomeSection({
  className = "",
  contentClassName = "",
  children,
  ...props
}: HomeSectionProps) {
  return (
    <section className={`home-band ${className}`} {...props}>
      <div className={`home-band-inner ${contentClassName}`}>{children}</div>
    </section>
  );
}
