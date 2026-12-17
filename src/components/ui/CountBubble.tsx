interface CountBubbleProps {
  count: number;
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'inverted';
  hideZero?: boolean;
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<CountBubbleProps['tone']>, string> = {
  neutral: 'bg-black/8 text-[#3C3C43]',
  blue: 'bg-[#007AFF]/15 text-[#007AFF]',
  green: 'bg-[#34C759]/18 text-[#15803D]',
  amber: 'bg-[#FF9500]/18 text-[#C96A00]',
  red: 'bg-[#FF3B30]/18 text-[#FF3B30]',
  inverted: 'bg-white/20 text-white',
};

export function CountBubble({
  count,
  tone = 'neutral',
  hideZero = false,
  className = '',
}: CountBubbleProps) {
  if (hideZero && count <= 0) return null;
  return (
    <span
      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold tabular-nums leading-none shrink-0 ${TONE_CLASSES[tone]} ${className}`}
    >
      {count}
    </span>
  );
}
