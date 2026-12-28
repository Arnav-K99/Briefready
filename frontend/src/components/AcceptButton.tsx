import { useEffect, useRef, useState } from 'react';
import { Button } from './Button';

export function AcceptButton({ onAccept, disabled, accepted = false }: {
  onAccept: () => void;
  disabled?: boolean;
  accepted?: boolean;
}) {
  const [highlighting, setHighlighting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function accept() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onAccept();
      return;
    }
    setHighlighting(true);
    timer.current = window.setTimeout(() => {
      setHighlighting(false);
      onAccept();
    }, 320);
  }

  return <Button variant="quiet" className="spec-accept-button" data-highlighting={highlighting}
    disabled={disabled || accepted || highlighting} onClick={accept}>
    {accepted ? 'Accepted' : highlighting ? 'Accepting…' : 'Accept'}
  </Button>;
}
