/**
 * Small presentational building blocks. They render the same class names as
 * the Android app's DOM toolkit, so the shared stylesheet applies unchanged.
 */
import { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';

export function Button({ variant, block, small, className = '', children, ...rest }) {
  const cls = ['btn', variant, block && 'block', small && 'small', className].filter(Boolean).join(' ');
  return <button type="button" className={cls} {...rest}>{children}</button>;
}

export function Chip({ active, children, ...rest }) {
  return (
    <button type="button" className={`chip${active ? ' active' : ''}`} aria-pressed={!!active} {...rest}>
      {children}
    </button>
  );
}

export function Badge({ tone, children }) {
  return <span className={`badge${tone ? ` ${tone}` : ''}`}>{children}</span>;
}

export function Card({ tappable, onClick, className = '', children, ...rest }) {
  const cls = ['card', tappable && 'tappable', className].filter(Boolean).join(' ');
  if (onClick) {
    return (
      <div
        className={cls} role="button" tabIndex={0} onClick={onClick}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(e); } }}
        {...rest}
      >
        {children}
      </div>
    );
  }
  return <div className={cls} {...rest}>{children}</div>;
}

export function Banner({ tone = 'info', icon, children, style }) {
  const glyph = icon || { info: 'ℹ', warn: '⚠', danger: '⚠' }[tone];
  return (
    <div className={`banner ${tone}`} style={style} role={tone === 'danger' ? 'alert' : undefined}>
      <span className="banner-icon" aria-hidden="true">{glyph}</span>
      <span>{children}</span>
    </div>
  );
}

export function Section({ title, action, children }) {
  return (
    <section className="block">
      {title ? (
        <div className="block-head">
          <h2 className="block-title">{title}</h2>
          {action || null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function LinkButton({ children, ...rest }) {
  return <button type="button" className="block-link" {...rest}>{children}</button>;
}

/** A labelled control. The label is wired to the control via htmlFor/id. */
export function Field({ label, hint, children, render }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      {render ? render(id) : children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export function Select({ options, value, onChange, ...rest }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      {options.map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const l = typeof o === 'object' ? o.label : o;
        return <option key={String(v)} value={v}>{l}</option>;
      })}
    </select>
  );
}

export function Check({ checked, onChange, children }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function Stars({ value, onPick, label }) {
  const v = Number(value) || 0;
  if (onPick) {
    return (
      <span className="stars" role="radiogroup" aria-label={label || 'Rating'}>
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i} type="button" role="radio" aria-checked={v === i}
            aria-label={`${i} star${i > 1 ? 's' : ''}`}
            className={`star tappable${v >= i ? ' on' : ''}`}
            style={{ border: 0, background: 'none' }}
            onClick={() => onPick(i)}
          >
            {'★'}
          </button>
        ))}
      </span>
    );
  }
  return (
    <span className="stars" aria-label={`${v} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const filled = v >= i - 0.25;
        const half = !filled && v >= i - 0.75;
        return <span key={i} aria-hidden="true" className={`star${filled ? ' on' : half ? ' half' : ''}`}>{'★'}</span>;
      })}
    </span>
  );
}

export function Empty({ icon, children }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">{icon || '○'}</div>
      <p>{children}</p>
    </div>
  );
}

export function Kv({ k, v }) {
  return (
    <div className="kv">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export function Loading() {
  return <div className="loading" role="status">Loading…</div>;
}

export function ErrorBanner({ error }) {
  if (!error) return null;
  return <Banner tone="danger">{error.message || String(error)}</Banner>;
}

/** Bottom sheet, rendered into the app column. Escape and the scrim close it. */
export function Sheet({ title, onClose, actions, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const host = document.querySelector('.app') || document.body;
  return createPortal(
    <div className="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grip" />
        <h3 className="sheet-title">{title}</h3>
        <div className="sheet-body">{children}</div>
        {actions ? <div className="sheet-actions">{actions}</div> : null}
      </div>
    </div>,
    host
  );
}

export function BrandMark({ className = '', size, alt = '' }) {
  return (
    <img
      className={`brand-mark ${className}`.trim()} src="/logo.jpg" alt={alt}
      style={size ? { width: size, height: size } : undefined}
    />
  );
}
