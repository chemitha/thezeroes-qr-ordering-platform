interface IosSwitchProps {
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  ariaLabel: string;
}

/**
 * Reusable Apple HIG 51x31pt toggle switch.
 */
export function IosSwitch({
  checked,
  onToggle,
  disabled = false,
  ariaLabel,
}: IosSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex w-[51px] h-[31px] shrink-0 rounded-full p-[2px] transition-colors duration-200 cursor-pointer disabled:opacity-50 ${
        checked ? 'bg-[#34C759]' : 'bg-[#E9E9EA]'
      }`}
    >
      <span
        className={`inline-block w-[27px] h-[27px] rounded-full bg-white shadow-sm transform transition-transform duration-200 ${
          checked ? 'translate-x-[20px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}
