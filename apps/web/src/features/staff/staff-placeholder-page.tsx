import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

function Placeholder({ title, body }: { title: string; body: string }) {
  return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-6">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{body}</p>
      <Button asChild variant="outline" className="mt-4">
        <Link to="/staff">Back to staff workspace</Link>
      </Button>
    </div>
  );
}

export function CounterPage() {
  return (
    <Placeholder title="Counter" body="Order lookup and counter sales are not available yet." />
  );
}

export function CheckInPage() {
  return (
    <Placeholder title="Check-in" body="Ticket scanning and check-in are not available yet." />
  );
}
