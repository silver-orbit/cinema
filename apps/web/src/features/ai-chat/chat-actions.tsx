import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const COPIED_MS = 1500;

export function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation(['public', 'common']);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      // `clipboard` is missing on insecure origins, which must also be reported.
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      toast.error(t('Could not copy the answer.'));
    }
  }

  return (
    <ActionButton aria-label={copied ? t('Copied') : t('Copy answer')} onClick={() => void copy()}>
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </ActionButton>
  );
}

export function ActionButton(props: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className="grid size-8 place-items-center rounded-lg text-faint-foreground transition-colors hover:bg-white/10 hover:text-white"
      {...props}
    />
  );
}
