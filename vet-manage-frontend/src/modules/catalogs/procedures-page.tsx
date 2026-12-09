import { useEffect, useState } from 'react';
import { PlusIcon } from '../../common/components/icons';
import { useToast } from '../../common/components/toast-context';
import { useAuth } from '../auth/auth-context';
import { inventoryApi } from '../inventory/services/inventory-api';
import type { Product } from '../inventory/types';
import { procedureTypesApi } from './procedure-types.service';
import type { ProcedureType } from './procedure-types.service';
import { proceduresApi } from './procedures.service';
import type { ClinicalProcedure, RegisterClinicalProcedureDraft } from './procedures.service';
import './procedures-page.css';

type SupplyDraft = { productId: string; quantity: number; productName: string };

function ProcedureForm({
  types,
  onSubmit,
  onCancel,
  isLoading,
}: {
  types: Pick<ProcedureType, 'id' | 'name'>[];
  onSubmit: (draft: RegisterClinicalProcedureDraft) => Promise<void>;
  onCancel: () => void;
  isLoading: boolean;
}) {
  const [procedureTypeId, setProcedureTypeId] = useState(types[0]?.id ?? '');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [prerequisites, setPrerequisites] = useState('');
  const [requiresHospitalization, setRequiresHospitalization] = useState(false);
  const [supplies, setSupplies] = useState<SupplyDraft[]>([]);
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);

  useEffect(() => {
    const query = search.trim();
    if (!query) return;

    let cancelled = false;
    const timeout = window.setTimeout(() => {
      setLoadingProducts(true);
      inventoryApi.listProducts(query)
        .then((result) => {
          if (!cancelled) setProducts(result);
        })
        .catch((cause: unknown) => {
          if (!cancelled) {
            setProducts([]);
            setError(cause instanceof Error ? cause.message : 'No se pudieron buscar los insumos.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingProducts(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [search]);

  const addSupply = (product: Product) => {
    if (supplies.some((supply) => supply.productId === product.id)) return;
    setSupplies((current) => [...current, { productId: product.id, quantity: 1, productName: product.name }]);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const normalizedName = name.trim();
    const numericPrice = Number(price);

    // Validar todos los campos a la vez
    const newTypeError = !procedureTypeId ? 'Selecciona un tipo de procedimiento' : null;
    const newNameError = !normalizedName ? 'El nombre es obligatorio' : null;
    let newPriceError: string | null = null;
    if (!price.trim() || !Number.isFinite(numericPrice) || numericPrice < 0 || !/^\d+(\.\d{1,2})?$/.test(price.trim())) {
      newPriceError = 'Ingresa un precio válido (máximo 10,000.00)';
    } else if (numericPrice > 10000) {
      newPriceError = 'El precio base no puede exceder 10,000.00';
    }

    setTypeError(newTypeError);
    setNameError(newNameError);
    setPriceError(newPriceError);

    if (newTypeError || newNameError || newPriceError) {
      return;
    }

    if (supplies.some((supply) => !Number.isInteger(supply.quantity) || supply.quantity < 1)) {
      setError('La cantidad de cada insumo debe ser un número entero mayor que cero');
      return;
    }

    setError(null);
    try {
      await onSubmit({
        procedureTypeId,
        name: normalizedName,
        description: description.trim() || undefined,
        basePrice: numericPrice,
        prerequisites: prerequisites.trim() || undefined,
        requiresHospitalization,
        supplies: supplies.map(({ productId, quantity }) => ({ productId, quantity })),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Error al registrar el procedimiento');
    }
  };

  return (
    <form onSubmit={submit}>
      <label className="field" htmlFor="procedure-type">
        <span>Tipo de procedimiento <b>*</b></span>
        <select
          id="procedure-type"
          value={procedureTypeId}
          onChange={(event) => { setProcedureTypeId(event.target.value); if (typeError) setTypeError(null); setError(null); }}
          disabled={isLoading}
          aria-invalid={Boolean(typeError)}
        >
          <option value="">Selecciona un tipo</option>
          {types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
        </select>
        {typeError && <small className="field-error" role="alert">{typeError}</small>}
      </label>
      <label className="field" htmlFor="procedure-name">
        <span>Nombre <b>*</b></span>
        <input
          id="procedure-name"
          value={name}
          maxLength={150}
          onChange={(event) => { setName(event.target.value); if (nameError) setNameError(null); setError(null); }}
          disabled={isLoading}
          placeholder="Ej. Castración Felina"
          aria-invalid={Boolean(nameError)}
        />
        {nameError && <small className="field-error" role="alert">{nameError}</small>}
      </label>
      <label className="field" htmlFor="procedure-price">
        <span>Precio base <b>*</b></span>
        <input
          id="procedure-price"
          type="text"
          inputMode="decimal"
          value={price}
          onChange={(event) => {
            const next = event.target.value.replace(',', '.');
            if (next === '' || (/^\d{0,5}(\.\d{0,2})?$/.test(next) && Number(next) <= 10000)) {
              setPrice(next);
              if (priceError) setPriceError(null);
              setError(null);
            }
          }}
          disabled={isLoading}
          placeholder="0.00"
          aria-invalid={Boolean(priceError)}
          aria-describedby={priceError ? 'price-error' : undefined}
        />
        {priceError && (
          <small id="price-error" className="field-error" role="alert">{priceError}</small>
        )}
      </label>
      <label className="field" htmlFor="procedure-description">
        <span>Descripción <small>Opcional</small></span>
        <textarea id="procedure-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} disabled={isLoading} />
      </label>
      <label className="field" htmlFor="procedure-prerequisites">
        <span>Requisitos previos <small>Opcional</small></span>
        <textarea id="procedure-prerequisites" rows={3} value={prerequisites} onChange={(event) => setPrerequisites(event.target.value)} disabled={isLoading} placeholder="Ej. Ayuno de 8 horas" />
      </label>
      <label className="procedure-option" htmlFor="procedure-hospitalization">
        <input id="procedure-hospitalization" type="checkbox" checked={requiresHospitalization} onChange={(event) => setRequiresHospitalization(event.target.checked)} disabled={isLoading} />
        Requiere hospitalización
      </label>

      <section className="procedure-supplies" aria-labelledby="procedure-supplies-title">
        <h4 id="procedure-supplies-title">Insumos indispensables <small>Opcional</small></h4>
        <label className="field" htmlFor="procedure-supply-search">
          <span>Buscar insumos del inventario</span>
          <input
            id="procedure-supply-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setProducts([]);
              setLoadingProducts(false);
            }}
            disabled={isLoading}
            placeholder="Busca por nombre o código..."
          />
        </label>
        {loadingProducts && <p role="status">Buscando insumos...</p>}
        {!loadingProducts && search.trim() && products.length === 0 && <p role="status">No se encontraron insumos.</p>}
        {products.length > 0 && (
          <ul className="procedure-supply-results">
            {products.filter((product) => !supplies.some((supply) => supply.productId === product.id)).map((product) => (
              <li key={product.id}>
                <span>{product.name} <small>{product.code}</small></span>
                <button type="button" className="button button--ghost" onClick={() => addSupply(product)} disabled={isLoading}>Agregar</button>
              </li>
            ))}
          </ul>
        )}
        {supplies.length > 0 && (
          <div className="procedure-supply-selected">
            <h5>Insumos seleccionados</h5>
            {supplies.map((supply) => (
                <div className="procedure-supply-row" key={supply.productId}>
                  <span>{supply.productName}</span>
                  <label>
                    <span>Cantidad</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={supply.quantity}
                      disabled={isLoading}
                      onChange={(event) => setSupplies((current) => current.map((item) => (
                        item.productId === supply.productId
                          ? { ...item, quantity: Number(event.target.value) }
                          : item
                      )))}
                    />
                  </label>
                  <button type="button" className="button button--ghost" onClick={() => setSupplies((current) => current.filter((item) => item.productId !== supply.productId))} disabled={isLoading}>
                    Quitar
                  </button>
                </div>
            ))}
          </div>
        )}
      </section>

      {error && <small className="field-error" role="alert">{error}</small>}
      <div className="form-actions">
        <button type="button" className="button button--ghost" onClick={onCancel} disabled={isLoading}>Cancelar</button>
        <button type="submit" className="button button--primary" disabled={isLoading || types.length === 0}>
          {isLoading ? 'Guardando...' : 'Guardar procedimiento'}
        </button>
      </div>
    </form>
  );
}

export function ProceduresPage() {
  const [items, setItems] = useState<ClinicalProcedure[]>([]);
  const [types, setTypes] = useState<Pick<ProcedureType, 'id' | 'name'>[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { showToast, confirm } = useToast();
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('procedures:create');
  const canDeactivate = hasPermission('procedures:deactivate');

  useEffect(() => {
    let cancelled = false;
    proceduresApi.list()
      .then((result) => {
        if (!cancelled) {
          setItems(result);
          setListError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) setListError(cause instanceof Error ? cause.message : 'No se pudo cargar el catálogo.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    procedureTypesApi.listActive()
      .then((result) => {
        if (!cancelled) setTypes(result);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setTypeError(cause instanceof Error ? cause.message : 'No se pudieron cargar los tipos.');
      });
    return () => { cancelled = true; };
  }, []);

  const handleRegister = async (draft: RegisterClinicalProcedureDraft) => {
    setSubmitting(true);
    try {
      const created = await proceduresApi.register(draft);
      if (created) {
        setItems((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      }
      setFormOpen(false);
      showToast('Procedimiento registrado exitosamente', 'success');
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Error al registrar el procedimiento', 'error');
      throw cause;
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (procedure: ClinicalProcedure) => {
    const activating = !procedure.isActive;
    const action = activating ? 'activar' : 'inactivar';
    const accepted = await confirm(
      `¿Confirmas que deseas ${action} el procedimiento "${procedure.name}"?`,
      `Sí, ${action}`,
      activating ? 'success' : 'danger',
    );
    if (!accepted) return;

    try {
      const updated = activating
        ? await proceduresApi.activate(procedure.id)
        : await proceduresApi.deactivate(procedure.id);
      setItems((current) => current.map((item) => (item.id === procedure.id ? updated : item)));
      showToast(
        activating ? 'Procedimiento activado correctamente' : 'Procedimiento inactivado correctamente',
        'success',
      );
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Error al actualizar el estado del procedimiento', 'error');
    }
  };

  return (
    <div className="procedures-page">
      <div className="species-toolbar">
        <div className="procedure-types-page__toolbar-copy">
          <strong>Procedimientos clínicos</strong>
          <p>Define servicios, precios, requisitos e insumos indispensables.</p>
        </div>
        {canCreate && (
          <button type="button" className="button button--primary" onClick={() => setFormOpen(true)}>
            <PlusIcon size={16} /> Nuevo procedimiento
          </button>
        )}
      </div>

      {loading ? (
        <div className="empty-state">Cargando procedimientos...</div>
      ) : listError ? (
        <div className="inline-notice inline-notice--error" role="alert">{listError}</div>
      ) : items.length === 0 ? (
        <div className="catalog-empty" role="status">
          <strong>No hay procedimientos registrados</strong>
          <p>Registra un procedimiento para configurar el catálogo clínico.</p>
        </div>
      ) : (
        <div className="catalog-card">
          <div className="catalog-card__heading">
            <div><h3>Procedimientos registrados</h3></div>
            <span className="species-count-badge">{items.length} {items.length === 1 ? 'procedimiento' : 'procedimientos'}</span>
          </div>
          <div className="product-table-wrap">
            <table className="product-table" aria-label="Procedimientos clínicos">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Tipo</th>
                  <th>Precio base</th>
                  <th>Hospitalización</th>
                  <th>Insumos</th>
                  <th>Estado</th>
                  {canDeactivate && <th>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.name}</strong></td>
                    <td>{item.procedureType.name}</td>
                    <td>{Number(item.basePrice).toFixed(2)}</td>
                    <td>{item.requiresHospitalization ? 'Sí' : 'No'}</td>
                    <td>{item.supplies.map((supply) => `${supply.quantity} × ${supply.product.name}`).join(', ') || 'Ninguno'}</td>
                    <td>
                      <span className={`status-badge status-badge--${item.isActive ? 'active' : 'inactive'}`}>
                        {item.isActive ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    {canDeactivate && (
                      <td>
                        <button
                          type="button"
                          className="button button--ghost"
                          onClick={() => handleToggleStatus(item)}
                        >
                          {item.isActive ? 'Inactivar' : 'Activar'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {typeError && <div className="inline-notice inline-notice--error" role="alert">{typeError}</div>}
      {!typeError && types.length === 0 && !loading && <div className="inline-notice">Registra al menos un tipo activo para crear procedimientos.</div>}

      {formOpen && (
        <div className="modal-overlay" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !submitting) setFormOpen(false);
        }}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="procedure-title">
            <div className="modal-card__heading">
              <div>
                <span className="eyebrow">Catálogo</span>
                <h3 id="procedure-title">Registrar procedimiento clínico</h3>
                <p>Completa la información del procedimiento y sus insumos.</p>
              </div>
              <button type="button" className="modal-card__close" aria-label="Cerrar formulario" onClick={() => setFormOpen(false)} disabled={submitting}>×</button>
            </div>
            {typeError && <div className="inline-notice inline-notice--error" role="alert">{typeError}</div>}
            <div className="modal-card__body">
              <ProcedureForm types={types} onSubmit={handleRegister} onCancel={() => setFormOpen(false)} isLoading={submitting} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
