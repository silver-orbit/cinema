import logo from '@/assets/logo.svg';
import { cn } from '@/lib/cn';

type ChatOrbProps = { active?: boolean; className?: string };

/** The assistant's face. Its ring spins while it works. */
export function ChatOrb({ active = false, className }: ChatOrbProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('relative grid size-9 shrink-0 place-items-center rounded-full', className)}
    >
      <span
        className={cn(
          'absolute inset-0 rounded-full bg-conic from-primary via-primary-strong/30 to-primary motion-reduce:animate-none',
          active ? 'animate-spin' : 'animate-[spin_12s_linear_infinite]',
        )}
      />
      <span className="absolute inset-[2px] rounded-full bg-deep" />
      <img src={logo} alt="" className="relative w-[52%]" />
    </span>
  );
}
