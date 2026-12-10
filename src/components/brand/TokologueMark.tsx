interface TokologueMarkProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeClasses = {
  sm: 'h-8 w-8 rounded-[10px] text-base',
  md: 'h-10 w-10 rounded-2xl text-lg',
  lg: 'h-14 w-14 rounded-2xl text-[28px]',
}

export function TokologueMark({ size = 'md', className = '' }: TokologueMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center bg-brand font-bold text-white ${sizeClasses[size]} ${className}`}
    >
      t
    </span>
  )
}
