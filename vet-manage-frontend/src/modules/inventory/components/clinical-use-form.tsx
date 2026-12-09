import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../../common/components/toast-context';
import { formatConsultationDate, validateClinicalUseDraft } from '../schemas/clinical-use';
import type { ClinicalUseFieldErrors, ClinicalUseFormInput } from '../schemas/clinical-use';
import type { ClinicalUseDraft, Consultation, Product } from '../types';

type Props = {
  consultations: Consultation[];
  products: Product[];
  onSubmit: (draft: ClinicalUseDraft) => Promise<void>;
};

const EMPTY: ClinicalUseFormInput = { appointmentId: '', productId: '', quantity: '' };

export function ClinicalUseForm({ consultations, products, onSubmit }: Props) {
  const [draft, setDraft] = useState<ClinicalUseFormInput>(EMPTY);
  const [errors, setErrors] = useState<ClinicalUseFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const { confirm } = useToast();

  function update(field: keyof ClinicalUseFormInput, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const validation = validateClinicalUseDraft(draft);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const product = products.find(({ id }) => id === draft.productId);
      const consultation = consultations.find(({ id }) => id === draft.appointmentId);
      const accepted = await confirm(
        `Se descontarán ${validation.value.quantity} unidades de ${product?.name} por uso en la consulta N.º ${consultation?.number} de ${consultation?.patientName}.`,
        'Confirmar salida',
        'success',
      );
      if (!accepted) return;
      await onSubmit(validation.value);
      // Conserva la consulta para registrar otro producto utilizado en ella.
      setDraft((current) => ({ ...EMPTY, appointmentId: current.appointmentId }));
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'No se pudo registrar la salida por uso clínico');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="product-form write-off-form" onSubmit={submit} noValidate aria-label="Registrar salida por uso clínico">
      <fieldset disabled={busy} className="write-off-fields">
        <div className="form-section">
          <div className="form-section__heading">
            <span className="section-number">01</span>
            <div><h3>Consulta</h3><p>Selecciona la consulta en la que se utilizó el producto.</p></div>
          </div>
          <div className="form-grid">
            <label className="field form-grid__full">
              <span>Consulta <b>*</b></span>
              <select aria-label="Consulta" value={draft.appointmentId} onChange={(event) => update('appointmentId', event.target.value)} aria-invalid={Boolean(errors.appointmentId)}>
                <option value="">Selecciona una consulta</option>
                {consultations.map((item) => (
                  <option key={item.id} value={item.id}>N.º {item.number} · {formatConsultationDate(item.date)} · {item.patientName} · {item.veterinarianName}</option>
                ))}
              </select>
              {errors.appointmentId && <small className="field-error" role="alert">{errors.appointmentId}</small>}
            </label>
          </div>
        </div>

        <div className="form-section">
          <div className="form-section__heading">
            <span className="section-number">02</span>
            <div><h3>Producto utilizado</h3><p>El sistema elige automáticamente el lote vigente que caduca primero.</p></div>
          </div>
          <div className="form-grid">
            <label className="field">
              <span>Producto <b>*</b></span>
              <select aria-label="Producto" value={draft.productId} onChange={(event) => update('productId', event.target.value)} aria-invalid={Boolean(errors.productId)}>
                <option value="">Selecciona un producto</option>
                {products.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name} (Existencias: {item.stock})</option>)}
              </select>
              {errors.productId && <small className="field-error" role="alert">{errors.productId}</small>}
            </label>
            <label className="field">
              <span>Cantidad utilizada <b>*</b></span>
              <input aria-label="Cantidad utilizada" inputMode="numeric" value={draft.quantity} onChange={(event) => update('quantity', event.target.value)} placeholder="Ej. 3" aria-invalid={Boolean(errors.quantity)} />
              {errors.quantity ? <small className="field-error" role="alert">{errors.quantity}</small> : <small>Número entero mayor que cero.</small>}
            </label>
          </div>
          {formError && <p className="write-off-error" role="alert">{formError}</p>}
        </div>

        <div className="form-actions">
          <Link className="button button--ghost" to="/inventory/products">Cancelar</Link>
          <button className="button button--primary" type="submit">{busy ? 'Registrando…' : 'Registrar salida'}</button>
        </div>
      </fieldset>
    </form>
  );
}
