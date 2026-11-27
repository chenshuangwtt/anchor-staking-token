import { forwardRef, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { error = false, className = "", type = "text", ...props },
  ref,
) {
  return (
    <input
      {...props}
      ref={ref}
      type={type}
      aria-invalid={error || props["aria-invalid"] || undefined}
      className={`h-control w-full rounded-control border bg-surface px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 ${error ? "border-destructive" : "border-input"} ${className}`}
    />
  );
});
