import { useState } from 'react';
import { Coffee, Utensils } from 'lucide-react';

interface DishVisualProps {
  imageUrl?: string;
  visualKey?: string;
  name: string;
  className?: string;
}

export function DishVisual({ imageUrl, visualKey, name, className = '' }: DishVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imageUrl && !imgFailed) {
    return (
      <img
        src={imageUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`object-cover w-full h-full ${className}`}
        loading="lazy"
      />
    );
  }

  const isTea = visualKey === 'ceylon_tea';

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center p-4 ${
        isTea
          ? 'bg-gradient-to-br from-amber-50 via-stone-100 to-amber-100 text-amber-900'
          : 'bg-gradient-to-br from-slate-100 via-stone-50 to-slate-200 text-slate-700'
      } ${className}`}
      aria-label={name}
    >
      <div className="w-11 h-11 rounded-full bg-white/80 border border-black/5 flex items-center justify-center mb-2 shadow-xs">
        {isTea ? <Coffee className="w-5 h-5" /> : <Utensils className="w-5 h-5" />}
      </div>
      <span className="text-xs font-medium text-center line-clamp-2 opacity-80 px-2">
        {name}
      </span>
    </div>
  );
}
