import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../../common/components/toast-context';
import { ClinicalUseForm } from '../components/clinical-use-form';
import { formatConsultationDate } from '../schemas/clinical-use';
import { inventoryApi } from '../services/inventory-api';
import type { ClinicalUseDraft, ClinicalUseResult, Consultation, Product } from '../types';
import './inventory-movements.css';

// HU-07: el Veterinario registra los productos utilizados durante una consulta.
export function ClinicalUsePage() {
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [lastMovement, setLastMovement] = useState<ClinicalUseResult['movement'] | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    let cancelled = false;
    Promise.all([inventoryApi.listConsultations(), inventoryApi.listProducts('')]).then(([loadedConsultations, loadedProducts]) => {
      if (cancelled) return;
      setConsultations(loadedConsultations);
      setProducts(loadedProducts);
      setStatus('ready');
    }).catch(() => {
      if (!cancelled) setStatus('error');
    });
    return () => { cancelled = true; };
  }, [loadAttempt]);

  async function register(draft: ClinicalUseDraft) {
    setLastMovement(null);
    const result = await inventoryApi.registerClinicalUse(draft);
    setProducts((current) => current.map((item) => item.id === result.product.id ? { ...item, stock: result.product.stock } : item));
    setLastMovement(result.movement);
    showToast('Salida por uso clínico registrada correctamente', 'success');
  }

  return (
    <section className="inventory-page inventory-form-page">
      <Link className="back-link" to="/inventory/products">← Volver a productos</Link>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Inventario · Uso clínico</span>
          <h2>Registrar salida por uso clínico</h2>
          <p>Descuenta del inventario los productos utilizados durante una consulta.</p>
        </div>
      </div>
      {lastMovement && (
        <div className="catalog-card batch-entry-summary" role="status">
          <strong>Salida por uso clínico registrada correctamente</strong>
          <span>Se descontaron {lastMovement.quantity} unidades de {lastMovement.batch.product.name}, lote <b>{lastMovement.batch.code}</b>.</span>
          <span>Existencias del lote: <b>{lastMovement.previousBalance}</b> antes, <b>{lastMovement.resultingBalance}</b> ahora.</span>
          <span>{lastMovement.reason} · {formatConsultationDate(lastMovement.occurredAt)} · {lastMovement.user.firstName} {lastMovement.user.lastName}</span>
          <Link to={`/inventory/batches/${encodeURIComponent(lastMovement.batch.id)}`}>Ver movimientos del lote</Link>
        </div>
      )}
      {status === 'loading' && <div className="empty-state" role="status">Cargando consultas y productos…</div>}
      {status === 'error' && (
        <div className="catalog-card empty-state" role="alert">
          <strong>No se pudieron cargar las consultas y los productos</strong>
          <button className="button button--secondary" type="button" onClick={() => { setStatus('loading'); setLoadAttempt((value) => value + 1); }}>Reintentar</button>
        </div>
      )}
      {status === 'ready' && consultations.length === 0 && <div className="catalog-card empty-state" role="status">No hay consultas registradas.</div>}
      {status === 'ready' && consultations.length > 0 && <ClinicalUseForm consultations={consultations} products={products} onSubmit={register} />}
    </section>
  );
}
