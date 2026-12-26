import type { ReactNode } from 'react';
import { motion } from 'motion/react';

interface AnimatedContentProps {
  children: ReactNode;
  delay?: number;
  distance?: number;
  duration?: number;
  className?: string;
}

export function AnimatedContent({
  children,
  delay = 0,
  distance = 16,
  duration = 0.22,
  className = '',
}: AnimatedContentProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: distance }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
