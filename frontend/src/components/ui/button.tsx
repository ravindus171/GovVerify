import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
const buttonVariants = cva(
  "btn inline-flex items-center justify-center gap-2 rounded-full font-semibold motion-safe:transition-[background-color,border-color,transform] motion-safe:duration-200 motion-safe:ease-out focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "btn-primary border border-transparent bg-orange text-ink",
        outline: "btn-outline border border-line-strong bg-white text-ink",
        ghost: "btn-ghost border border-transparent bg-transparent text-ink",
      },
      size: { default: "min-h-12 px-5", compact: "min-h-11 px-4" },
      loading: { true: "opacity-70", false: "" },
    },
    defaultVariants: { variant: "default", size: "default", loading: false },
  },
);
export function Button({
  asChild,
  variant,
  size,
  loading,
  disabled,
  className,
  ...props
}: ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      aria-busy={loading || undefined}
      disabled={asChild ? undefined : disabled || loading || undefined}
      className={buttonVariants({ variant, size, loading, className })}
      {...props}
    />
  );
}
