import { useId, useRef, useState } from 'react';
import { ApiError } from '../../../infrastructure/api/http-client';

type Props = {
  label: string;
  onCreate: (name: string) => Promise<void>;
  onCancel: () => void;
};

export function CatalogInlineCreate({ label, onCreate, onCancel }: Props) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const inputId = useId();
  const errorId = useId();

  async function submit() {
    if (submitting.current) return;

    const normalizedName = name.trim();
    if (!normalizedName) {
      setError(`El nombre de la ${label.toLowerCase()} es obligatorio.`);
      return;
    }
    if (normalizedName.length < 2) {
      setError(`El nombre de la ${label.toLowerCase()} debe contener al menos 2 caracteres.`);
      return;
    }
    if (normalizedName.length > 100) {
      setError(`El nombre de la ${label.toLowerCase()} no puede superar los 100 caracteres.`);
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      await onCreate(normalizedName);
    } catch (cause) {
      if (cause instanceof ApiError) {
        if (cause.status === 401) setError('La sesión venció o ya no está disponible. Inicie sesión nuevamente.');
        else if (cause.status === 403) setError(`No tiene permiso para crear ${label.toLowerCase()}.`);
        else if (cause.status >= 500) setError(`El servidor no pudo crear la ${label.toLowerCase()}. Inténtelo nuevamente.`);
        else setError(cause.message || `No se pudo crear la ${label.toLowerCase()}.`);
      } else if (cause instanceof TypeError) {
        setError('Error de conexión. Verifique su conexión e inténtelo nuevamente.');
      } else {
        setError(cause instanceof Error ? cause.message : `No se pudo crear la ${label.toLowerCase()}.`);
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="inline-create" role="dialog" aria-label={`Crear nueva ${label.toLowerCase()}`}>
      <strong className="inline-create__title">Crear nueva {label.toLowerCase()}</strong>
      <label htmlFor={inputId}>Nueva {label.toLowerCase()}</label>
      <div className="inline-create__row">
        <input
          id={inputId}
          autoFocus
          maxLength={100}
          value={name}
          onChange={(event) => { setName(event.target.value); setError(''); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
            }
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          disabled={saving}
        />
        <button type="button" className="button button--primary button--small" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Guardando…' : 'Crear'}
        </button>
        <button type="button" className="button button--ghost button--small" disabled={saving} onClick={onCancel}>Cancelar</button>
      </div>
      {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
    </div>
  );
}
