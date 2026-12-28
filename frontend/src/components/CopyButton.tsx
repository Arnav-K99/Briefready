import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button } from './Button';

type Props = Omit<ComponentProps<typeof Button>, 'onClick' | 'onCopy'> & {
  onCopy: () => Promise<boolean>;
  iconSize?: number;
};

export function CopyButton({ children, onCopy, iconSize = 17, ...props }: Props) {
  const [copied, setCopied] = useState(false);
  const reset = useRef<number | undefined>(undefined);
  const attempt = useRef(0);

  useEffect(() => () => {
    attempt.current++;
    window.clearTimeout(reset.current);
  }, []);

  async function copy() {
    const current = ++attempt.current;
    const success = await onCopy();
    if (current !== attempt.current) return;
    window.clearTimeout(reset.current);
    setCopied(success);
    if (success) reset.current = window.setTimeout(() => setCopied(false), 1000);
  }

  return <Button {...props} onClick={() => void copy()} data-copied={copied}>
    <span className="copy-button-icons" aria-hidden="true">
      <Copy size={iconSize} className="copy-button-symbol" />
      <Check size={iconSize} className="copy-button-tick" />
    </span>
    {children}
  </Button>;
}
