import { Loader2 } from 'lucide-react';

interface ButtonSpinnerProps {
  className?: string;
}

/**
 * Compact spinning loader for buttons awaiting server confirmation.
 */
export function ButtonSpinner({ className = 'w-3.5 h-3.5' }: ButtonSpinnerProps) {
  return <Loader2 className={`animate-spin shrink-0 ${className}`} aria-hidden="true" />;
}
