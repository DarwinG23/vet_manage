import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../../common/components/toast-context';
import { formatConsultationDate, pickClinicalUseBatch, unitsLabel, validateClinicalUseDraft } from '../schemas/clinical-use';
import type { ClinicalUseFieldErrors, ClinicalUseFormInput } from '../schemas/clinical-use';
import { inventoryApi } from '../services/inventory-api';
import type { ClinicalUseDraft, Consultation, Product, ProductDetail } from '../types';

type Props = {
  consultations: Consultation[];
  products: Product[];
  onSubmit: (draft: ClinicalUseDraft) => Promise<void>;
};
type ProductLoad =
  | { status: 'idle' | 'loading' | 'error'; product: null }
  | { status: 'ready'; product: ProductDetail };

const EMPTY: ClinicalUseFormInput = { appointmentId: '', productId: '', quantity: '' };

export function ClinicalUseForm({ consultations, products, onSubmit }: Props) {
  const [draft, setDraft] = useState<ClinicalUseFormInput>(EMPTY);
  const [errors, setErrors] = useState<ClinicalUseFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Lotes del producto seleccionado, para avisar de la falta de existencias antes de confirmar.
  const [productLoad, setProductLoad] = useState<ProductLoad>({ status: 'idle', product: null });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const submitting = useRef(false);
  const { confirm } = useToast();
  const productId = draft.productId;

  useEffect(() => {
    if (!productId) return;
    let cancelled = false;
    inventoryApi.getProduct(productId).then((product) => {
      if (!cancelled) setProductLoad({ status: 'ready', product });
    }).catch(() => {
      if (!cancelled) setProductLoad({ status: 'error', product: null });
    });
    return () => { cancelled = true; };
  }, [productId, loadAttempt]);

  function update(field: keyof ClinicalUseFormInput, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError(null);
    if (field === 'productId') setProductLoad({ status: value ? 'loading' : 'idle', product: null });
  }

  function reloadProduct() {
    setProductLoad({ status: 'loading', product: null });
    setLoadAttempt((value) => value + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const validation = validateClinicalUseDraft(draft);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    if (productLoad.status !== 'ready') return;
    const { batch, error } = pickClinicalUseBatch(productLoad.product.batches, validation.value.quantity);
    if (!batch) {
      setErrors({ quantity: error });
      return;
    }
    submitting.current = true;
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const consultation = consultations.find(({ id }) => id === draft.appointmentId);
      const accepted = await confirm(
        `Se descontará${validation.value.quantity === 1 ? '' : 'n'} ${unitsLabel(validation.value.quantity)} de ${productLoad.product.name} del lote ${batch.code} por uso en la consulta N.º ${consultation?.number} de ${consultation?.patientName}.`,
        'Confirmar salida',
        'success',
        'No',
        'Confirmar salida por uso clínico',
      );
      if (!accepted) return;
      await onSubmit(validation.value);
      // Conserva la consulta para registrar otro producto utilizado en ella.
      setDraft((current) => ({ ...EMPTY, appointmentId: current.appointmentId }));
      setProductLoad({ status: 'idle', product: null });
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'No se pudo registrar la salida por uso clínico');
      reloadProduct();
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
            <div><h3>Producto utilizado</h3><p>El sistema descuenta de un único lote vigente: el que caduca primero y cubre toda la cantidad.</p></div>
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
          {productLoad.status === 'loading' && <p className="write-off-hint" role="status">Cargando existencias del producto…</p>}
          {productLoad.status === 'error' && (
            <div className="write-off-load-error" role="alert">
              <span>No se pudieron cargar las existencias del producto.</span>
              <button className="button button--ghost button--small" type="button" onClick={reloadProduct}>Reintentar</button>
            </div>
          )}
          {formError && <p className="write-off-error" role="alert">{formError}</p>}
        </div>

        <div className="form-actions">
          <Link className="button button--ghost" to="/inventory/products">Cancelar</Link>
          <button className="button button--primary" type="submit" disabled={productLoad.status === 'loading' || productLoad.status === 'error'}>{busy ? 'Registrando…' : 'Registrar salida'}</button>
        </div>
      </fieldset>
    </form>
  );
}
