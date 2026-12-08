import { Link } from 'react-router';
import logoUrl from '@/assets/logo.svg';
import { cn } from '@/lib/cn';

export function SiteLogo({ textClassName }: { textClassName?: string }) {
  return (
    <Link to="/" aria-label="CTS Cinema" className="flex shrink-0 items-center gap-2">
      <img src={logoUrl} alt="" width="37.44" height="36" className="h-9 w-[37.44px]" />
      <span
        className={cn(
          'text-[18px]/7 font-bold tracking-[-0.45px] whitespace-nowrap drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]',
          textClassName,
        )}
      >
        <span className="text-white">CTS </span>
        <span className="text-primary">Cinema</span>
      </span>
    </Link>
  );
}
