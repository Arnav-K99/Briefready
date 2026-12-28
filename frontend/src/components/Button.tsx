import { Check, FileText, LoaderCircle, Rocket } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';

type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'quiet';
};

export function Button({ variant = 'secondary', type = 'button', className = '', ...props }: ButtonProps) {
  return <button type={type} className={`button button--${variant} ${className}`} {...props} />;
}

type ActionButtonProps = ButtonProps & {
  pending: boolean;
  pendingLabel: string;
  motion?: 'send' | 'generate' | 'rocket';
  completed?: boolean;
};

export function ActionButton({ pending, pendingLabel, motion = 'send', completed = false, children, disabled, className = '', ...props }: ActionButtonProps) {
  const state = completed ? 'done' : pending ? 'pending' : 'idle';
  const Icon = motion === 'generate' ? FileText : motion === 'rocket' ? Rocket : LoaderCircle;
  return <Button {...props} className={`action-motion-button ${className}`} disabled={state !== 'idle' || disabled}
    data-action-motion={motion} data-action-state={state} aria-busy={pending || undefined}>
    <span className="action-motion-label" aria-hidden={state !== 'idle' || undefined}>
      {motion === 'rocket' && <Rocket size={16} aria-hidden="true" />}{children}
    </span>
    <span className="action-motion-pending" aria-hidden={state !== 'pending' || undefined}>
      <Icon size={17} aria-hidden="true" /><span className="action-motion-pending-text">{pendingLabel}</span>
    </span>
    {motion === 'send' && state === 'pending' && <span aria-hidden="true" className="action-motion-particles">
      <i /><i /><i /><i /><i />
    </span>}
    {motion === 'rocket' && state === 'done' && <span className="action-motion-done">
      <Check size={17} aria-hidden="true" />Done
    </span>}
  </Button>;
}
