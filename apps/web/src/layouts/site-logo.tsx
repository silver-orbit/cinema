import { Link } from 'react-router';
import logoUrl from '@/assets/logo.svg';

export function SiteLogo() {
  return (
    <Link to="/" aria-label="CVA" className="flex shrink-0 items-center">
      <img src={logoUrl} alt="" width="50.4" height="36" className="h-9 w-auto" />
    </Link>
  );
}
