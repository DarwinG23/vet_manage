import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CatalogInlineCreate } from '../components/catalog-inline-create';
import { BrandSearchSelect } from '../components/brand-search-select';
import { ValidatedNumericInput } from '../components/validated-numeric-input';
import { formatMinimumStock, validateMinimumStockInput } from '../schemas/minimum-stock';
import { inventoryApi } from '../services/inventory-api';
import type { CatalogItem, ProductCreateDraft, ProductDraft } from '../types';
import { useToast } from '../../../common/components/toast-context';

type FieldErrors = Partial<Record<'name' | 'description' | 'unitPrice' | 'category' | 'brand', string>>;

const MAX_UNIT_PRICE = 9_999_999_999.99;
const MAX_STOCK = 2_147_483_647;
const MAX_PRODUCT_NAME_LENGTH = 150;
const MAX_PRODUCT_DESCRIPTION_LENGTH = 2000;
const UNIT_PRICE_PARTIAL_PATTERN = /^(?:\d+(?:\.\d{0,2})?|\.\d{0,2})?$/;

function acceptsUnitPricePartial(value: string) {
  if (!UNIT_PRICE_PARTIAL_PATTERN.test(value)) return false;
  if (value === '' || value === '.' || value.endsWith('.')) return true;
  return Number(value) <= MAX_UNIT_PRICE;
}

function unitPriceInputError(value: string) {
  if (value.includes('-')) return 'El precio unitario no puede ser negativo';
  if (value.includes(',')) return 'Utiliza un punto para separar los decimales';
  if ((value.match(/\./g) ?? []).length > 1) return 'El precio unitario solo permite un separador decimal';
  if (/\.\d{3,}/.test(value)) return 'El precio unitario debe tener como máximo dos decimales';
  if (Number(value) > MAX_UNIT_PRICE) return 'El precio unitario excede el máximo de 9999999999.99';
  if (/[a-df-z]/i.test(value)) return 'El precio unitario solo permite números';
  if (/[^\d.]/.test(value) || /e/i.test(value)) return 'El precio unitario no permite caracteres especiales';
  return 'El precio unitario debe ser mayor que cero';
}

function minimumStockInputError(value: string) {
  if (value.includes('-')) return 'El stock mínimo no puede ser negativo';
  if (value.includes('.') || value.includes(',')) return 'El stock mínimo debe ser un número entero';
  if (/e/i.test(value)) return 'El stock mínimo no permite caracteres especiales';
  if (/[a-df-z]/i.test(value)) return 'El stock mínimo solo permite números enteros';
  if (/[^\d]/.test(value)) return 'El stock mínimo no permite caracteres especiales';
  return 'El stock mínimo debe ser un número entero mayor o igual a cero';
}

function validateUnitPrice(raw: string): string | null {
  if (!raw.trim()) {
    return 'El precio unitario debe ser mayor que cero';
  }
  if (!acceptsUnitPricePartial(raw) || raw === '.') return unitPriceInputError(raw);
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 'El precio unitario debe ser mayor que cero';
  if (value > MAX_UNIT_PRICE) return 'El precio unitario excede el máximo de 9999999999.99';
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) {
    return 'El precio unitario debe tener como máximo dos decimales';
  }
  return null;
}

function acceptsMinimumStockPartial(value: string) {
  return /^\d*$/.test(value) && (value === '' || Number(value) <= MAX_STOCK);
}

export function ProductFormPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const [categories, setCategories] = useState<CatalogItem[]>([]);
  const [brands, setBrands] = useState<CatalogItem[]>([]);
  const [productCode, setProductCode] = useState('');
  const [draft, setDraft] = useState<ProductDraft>({ name: '', description: '', unitPrice: '', category: {}, brand: {} });
  const [loadedVersion, setLoadedVersion] = useState<{ id: string; updatedAt: string } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [loadedProductId, setLoadedProductId] = useState<string | null>(null);
  const [productLoadErrorId, setProductLoadErrorId] = useState<string | null>(null);
  const [productLoadAttempt, setProductLoadAttempt] = useState(0);
  const [versionConflict, setVersionConflict] = useState<string | null>(null);
  const [inlineCreate, setInlineCreate] = useState<'category' | 'brand' | null>(null);
  const [creatingReference, setCreatingReference] = useState(false);
  // HU-03: el mínimo se puede establecer al crear y actualizar después.
  const [minimumStockValue, setMinimumStockValue] = useState<number | null>(null);
  const [minimumStockDraft, setMinimumStockDraft] = useState('');
  const [minimumStockError, setMinimumStockError] = useState<string | null>(null);
  const [priceInputRejected, setPriceInputRejected] = useState(false);
  const [minimumStockInputRejected, setMinimumStockInputRejected] = useState(false);
  const submitting = useRef(false);
  const creatingReferenceLock = useRef(false);
  const loadingProduct = Boolean(id && loadedProductId !== id && productLoadErrorId !== id);
  const productLoadError = Boolean(id && productLoadErrorId === id);

  useEffect(() => {
    let current = true;

    void (async () => {
      try {
        const [loadedCategories, loadedBrands, loadedProduct] = await Promise.all([
          inventoryApi.listCategories(),
          inventoryApi.listBrands(),
          id ? inventoryApi.getProduct(id) : Promise.resolve(undefined),
        ]);
        if (!current) return;

        setCategories(loadedCategories);
        setBrands(loadedBrands);
        if (loadedProduct) {
          setProductCode(loadedProduct.code);
          setLoadedVersion({ id: loadedProduct.id, updatedAt: loadedProduct.updatedAt });
          setDraft({
            name: loadedProduct.name,
            description: loadedProduct.description ?? '',
            unitPrice: loadedProduct.unitPrice,
            category: { id: loadedProduct.category.id },
            brand: { id: loadedProduct.brand.id },
          });
          setMinimumStockValue(loadedProduct.minimumStock);
          setMinimumStockDraft(loadedProduct.minimumStock === null ? '' : String(loadedProduct.minimumStock));
          setLoadedProductId(id ?? null);
          setProductLoadErrorId(null);
        } else {
          setProductCode('');
          setLoadedVersion(null);
          setDraft({ name: '', description: '', unitPrice: '', category: {}, brand: {} });
          setMinimumStockValue(null);
          setMinimumStockDraft('');
        }
      } catch {
        if (current && id) setProductLoadErrorId(id);
        else if (current) showToast('No se pudieron cargar las categorías y marcas.', 'error');
      }
    })();

    return () => { current = false; };
  }, [id, productLoadAttempt, showToast]);

  function update(field: 'name' | 'description', value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function selectReference(field: 'category' | 'brand', id: string) {
    setDraft((current) => ({ ...current, [field]: id ? { id } : {} }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function createReference(type: 'category' | 'brand', name: string) {
    if (creatingReferenceLock.current) return;
    creatingReferenceLock.current = true;
    setCreatingReference(true);
    try {
      const item = type === 'category' ? await inventoryApi.createCategory(name) : await inventoryApi.createBrand(name);
      if (type === 'category') {
        setCategories((current) => [...current.filter(({ id: currentId }) => currentId !== item.id), item]
          .sort((a, b) => a.name.localeCompare(b.name)));
      } else {
        setBrands((current) => [...current.filter(({ id: currentId }) => currentId !== item.id), item]
          .sort((a, b) => a.name.localeCompare(b.name)));
      }
      setDraft((current) => ({ ...current, [type]: { id: item.id } }));
      setErrors((current) => ({ ...current, [type]: undefined }));
      setInlineCreate(null);
    } finally {
      creatingReferenceLock.current = false;
      setCreatingReference(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (loadingProduct || productLoadError || versionConflict || inlineCreate || creatingReference || submitting.current) return;
    if (isEditing && (!id || loadedVersion?.id !== id)) return;
    const validationErrors: FieldErrors = {};
    if (!draft.name.trim()) validationErrors.name = 'El nombre del producto es obligatorio';
    else if (draft.name.length > MAX_PRODUCT_NAME_LENGTH) {
      validationErrors.name = `El nombre del producto no puede superar los ${MAX_PRODUCT_NAME_LENGTH} caracteres`;
    }
    if (draft.description.length > MAX_PRODUCT_DESCRIPTION_LENGTH) {
      validationErrors.description = `La descripción no puede superar los ${MAX_PRODUCT_DESCRIPTION_LENGTH} caracteres`;
    }
    if (!draft.category.id) validationErrors.category = 'La categoría es obligatoria';
    if (!draft.brand.id) validationErrors.brand = 'La marca es obligatoria';
    const unitPriceError = validateUnitPrice(draft.unitPrice);
    if (unitPriceError) validationErrors.unitPrice = unitPriceError;
    if (priceInputRejected) validationErrors.unitPrice = errors.unitPrice ?? unitPriceInputError(draft.unitPrice);
    if (Object.keys(validationErrors).length > 0) { setErrors(validationErrors); return; }

    let initialMinimumStock: number | undefined;
    if (minimumStockInputRejected) {
      setMinimumStockError(minimumStockError ?? 'El stock mínimo debe ser un número entero mayor o igual a cero');
      return;
    }
    if (isEditing && minimumStockValue !== null && minimumStockDraft.trim() === '') {
      setMinimumStockError('El stock mínimo debe ser un número entero mayor o igual a cero');
      return;
    }
    if (minimumStockDraft.trim() !== '') {
      const minimumStockValidation = validateMinimumStockInput(minimumStockDraft);
      if (!minimumStockValidation.valid) {
        setMinimumStockError(minimumStockValidation.error);
        return;
      }
      initialMinimumStock = minimumStockValidation.value;
    }

    setMinimumStockError(null);
    setErrors({});
    submitting.current = true;
    setSaving(true);
    try {
      if (isEditing && id) {
        const updated = await inventoryApi.updateProduct(id, {
          ...draft,
          ...(initialMinimumStock === undefined ? {} : { minimumStock: initialMinimumStock }),
        }, loadedVersion!.updatedAt);
        setProductCode(updated.code);
        setMinimumStockValue(updated.minimumStock);
        setMinimumStockDraft(updated.minimumStock === null ? '' : String(updated.minimumStock));
        showToast('Producto actualizado correctamente', 'success');
      } else {
        const createDraft: ProductCreateDraft = {
          name: draft.name,
          description: draft.description,
          unitPrice: draft.unitPrice,
          category: draft.category,
          brand: draft.brand,
          ...(initialMinimumStock === undefined ? {} : { minimumStock: initialMinimumStock }),
        };
        const created = await inventoryApi.createProduct(createDraft);
        showToast(`Producto registrado correctamente. Código asignado: ${created.code}`, 'success');
      }
      window.setTimeout(() => navigate('/inventory/products'), 700);
    } catch (cause) {
      const apiError = cause as { message?: string; errors?: string[]; status?: number };
      const message = apiError.message ?? (isEditing ? 'No se pudo actualizar el producto.' : 'No se pudo registrar el producto.');
      if (isEditing && apiError.status === 409) {
        setVersionConflict(message);
        return;
      }
      const backendErrors = apiError.errors?.length ? apiError.errors : [message];
      const findFieldError = (...keys: string[]) => backendErrors.find((item) => {
        const normalized = item.toLocaleLowerCase();
        return keys.some((key) => normalized.includes(key));
      });
      const minimumStockErrorFromServer = findFieldError('stock mínimo', 'minimumstock');
      const fieldErrors: FieldErrors = {
        name: findFieldError('nombre', 'name'),
        description: findFieldError('descripción', 'description'),
        category: findFieldError('categoría', 'category'),
        brand: findFieldError('marca', 'brand'),
        unitPrice: findFieldError('precio', 'unitprice'),
      };
      setMinimumStockError(minimumStockErrorFromServer ?? null);
      setErrors(fieldErrors);
      if (Object.values(fieldErrors).every((fieldError) => !fieldError) && !minimumStockErrorFromServer) {
        showToast(message, 'error');
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function reloadProductVersion() {
    if (!id) return;
    setVersionConflict(null);
    setLoadedProductId(null);
    setProductLoadErrorId(null);
    setProductLoadAttempt((attempt) => attempt + 1);
  }

  return (
    <section className="inventory-page inventory-form-page">
      <Link className="back-link" to="/inventory/products">← Volver a productos</Link>
      <div className="page-heading"><div><span className="eyebrow">Inventario · Productos</span><h2>{isEditing ? 'Editar producto' : 'Registrar producto'}</h2><p>{isEditing ? 'Los datos generales y el stock mínimo se guardan juntos en una sola operación.' : 'Completa la información esencial; el código se asignará automáticamente.'}</p></div></div>
      {versionConflict && <div className="batch-entry-summary" role="alert"><span>{versionConflict}</span><button type="button" className="button button--secondary button--small" onClick={reloadProductVersion}>Recargar datos</button></div>}
      <form className="product-form" onSubmit={submit} noValidate>
        {loadingProduct && isEditing ? (
          <p className="form-section" role="status">Cargando datos del producto…</p>
        ) : productLoadError ? (
          <div className="form-section" role="alert">
            <p>No se pudieron cargar los datos del producto.</p>
            <button type="button" className="button button--secondary" onClick={() => {
              setProductLoadErrorId(null);
              setProductLoadAttempt((attempt) => attempt + 1);
            }}>Reintentar</button>
          </div>
        ) : (
          <>
            <div className="form-section">
              <div className="form-section__heading"><span className="section-number">01</span><div><h3>Identificación</h3><p>El código lo asigna el sistema y no se puede modificar.</p></div></div>
              <div className="form-grid">
                {isEditing ? (
                  <Field label="Código del producto" hint="Identificador permanente del producto">
                    <output className="product-code-value" aria-label="Código del producto">{productCode}</output>
                  </Field>
                ) : (
                  <div className="field form-grid__full"><span>Código del producto</span><small>Se generará automáticamente al registrar el producto.</small></div>
                )}
                <Field label="Nombre del producto" required error={errors.name} hint="Máximo 150 caracteres">
                  <input maxLength={MAX_PRODUCT_NAME_LENGTH} value={draft.name} onChange={(event) => update('name', event.target.value)} placeholder="Ej. Alimento para perro" aria-invalid={Boolean(errors.name)} />
                </Field>
                <Field className="form-grid__full" label="Descripción" error={errors.description} hint="Opcional; máximo 2000 caracteres">
                  <textarea maxLength={MAX_PRODUCT_DESCRIPTION_LENGTH} value={draft.description} onChange={(event) => update('description', event.target.value)} placeholder="Describe brevemente el producto (opcional)" rows={3} aria-invalid={Boolean(errors.description)} />
                </Field>
              </div>
            </div>
            <div className="form-section">
              <div className="form-section__heading"><span className="section-number">02</span><div><h3>Clasificación</h3><p>Relaciona el producto con una categoría y una marca.</p></div></div>
              <div className="form-grid">
                {inlineCreate === 'category' ? (
                  <CatalogInlineCreate label="Categoría" onCreate={(name) => createReference('category', name)} onCancel={() => setInlineCreate(null)} />
                ) : (
                  <CatalogField label="Categoría" value={draft.category.id ?? ''} options={categories} error={errors.category} disabled={saving || inlineCreate !== null} onChange={(value) => selectReference('category', value)} onCreate={() => setInlineCreate('category')} />
                )}
                {inlineCreate === 'brand' ? (
                  <CatalogInlineCreate label="Marca" onCreate={(name) => createReference('brand', name)} onCancel={() => setInlineCreate(null)} />
                ) : (
                  <div className="catalog-field">
                    <BrandSearchSelect
                      value={draft.brand.id ?? ''}
                      options={brands}
                      error={errors.brand}
                      disabled={saving || inlineCreate !== null}
                      onChange={(value) => selectReference('brand', value)}
                    />
                    <button className="create-link" type="button" disabled={saving || inlineCreate !== null} onClick={() => setInlineCreate('brand')}>
                      ＋ Crear nueva marca
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="form-section">
              <div className="form-section__heading"><span className="section-number">03</span><div><h3>Precio</h3><p>Usa punto decimal y hasta dos decimales; no se redondean importes.</p></div></div>
              <div className="form-grid"><Field label="Precio unitario" required error={errors.unitPrice} hint="Mayor que cero; máximo 2 decimales"><div className="currency-input"><span aria-hidden="true">$</span><ValidatedNumericInput inputMode="decimal" autoComplete="off" maxLength={13} value={draft.unitPrice} accepts={acceptsUnitPricePartial} onValueChange={(value) => setDraft((current) => ({ ...current, unitPrice: value }))} onRejected={(value) => { setPriceInputRejected(true); setErrors((current) => ({ ...current, unitPrice: unitPriceInputError(value) })); }} onResetRejected={() => { setPriceInputRejected(false); setErrors((current) => ({ ...current, unitPrice: undefined })); }} placeholder="0.00" aria-label="Precio unitario" aria-invalid={Boolean(errors.unitPrice)} /></div></Field></div>
            </div>
            <div className="form-section">
              <div className="form-section__heading"><span className="section-number">04</span><div><h3>Stock mínimo</h3><p>{isEditing ? 'Se guardará junto con los datos del producto.' : 'Opcional. Puedes configurarlo al crear el producto y cambiarlo después.'}</p></div></div>
              <div className="form-grid"><Field label="Stock mínimo" hint={isEditing ? `Valor actual: ${formatMinimumStock(minimumStockValue)}` : 'Deja el campo vacío para mantenerlo sin configurar.'} error={minimumStockError ?? undefined}><ValidatedNumericInput inputMode="numeric" autoComplete="off" maxLength={10} value={minimumStockDraft} accepts={acceptsMinimumStockPartial} onValueChange={setMinimumStockDraft} onRejected={(candidate) => { setMinimumStockInputRejected(true); setMinimumStockError(minimumStockInputError(candidate)); }} onResetRejected={() => { setMinimumStockInputRejected(false); setMinimumStockError(null); }} placeholder="Ej. 10" aria-label="Stock mínimo" aria-invalid={Boolean(minimumStockError)} /></Field></div>
            </div>
          </>
        )}
        <div className="form-actions"><Link className="button button--ghost" to="/inventory/products">Cancelar</Link><button className="button button--primary" type="submit" disabled={saving || loadingProduct || productLoadError || versionConflict !== null || (isEditing && loadedVersion?.id !== id) || inlineCreate !== null || creatingReference}>{saving ? (isEditing ? 'Guardando…' : 'Registrando…') : (isEditing ? 'Guardar cambios' : 'Registrar producto')}</button></div>
      </form>
    </section>
  );
}

function Field({ label, required, hint, error, className = '', children }: { label: string; required?: boolean; hint?: string; error?: string; className?: string; children: React.ReactNode }) { return <label className={`field ${className}`}><span>{label}{required && <b> *</b>}</span>{children}{hint && !error && <small>{hint}</small>}{error && <small className="field-error" role="alert">{error}</small>}</label>; }
function CatalogField({ label, value, options, error, disabled = false, onChange, onCreate }: { label: string; value: string; options: CatalogItem[]; error?: string; disabled?: boolean; onChange: (value: string) => void; onCreate: () => void }) { return <div className="catalog-field"><label className="field"><span>{label}<b> *</b></span><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)}><option value="">Selecciona una opción</option>{options.map((option) => <option value={option.id} key={option.id}>{option.name}</option>)}</select>{error && <small className="field-error" role="alert">{error}</small>}</label><button type="button" className="create-link" disabled={disabled} onClick={onCreate}>＋ Crear nueva {label.toLowerCase()}</button></div>; }
