'use client';
import { Button } from './ui/button';
import { cloneElement, isValidElement, useId } from 'react';
export function Loading() { return <div role="status" aria-label="Yuklanmoqda" className="skeleton-wrap"><span className="sr-only">Yuklanmoqda…</span><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>; }
export function Failure({ error, retry }: { error: Error; retry: () => void }) { return <div className="error-state" role="alert"><p>{error.message}</p><Button variant="outline" onClick={retry}>Qayta urinish</Button></div>; }
export function Empty({ children }: { children: React.ReactNode }) { return <div className="empty-state">{children}</div>; }
export function Field({ label, children, error }: { label: string; children: React.ReactNode; error?: string }) {
  const generatedId = useId();
  const control = isValidElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>(children) ? children : null;
  const id = control?.props.id ?? generatedId;
  const errorId = `${id}-error`;
  const describedBy = [control?.props['aria-describedby'], error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return <div className="field"><label htmlFor={id}>{label}</label>{control ? cloneElement(control, { id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy }) : children}{error && <small id={errorId} className="field-error">{error}</small>}</div>;
}
