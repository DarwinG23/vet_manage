import { Injectable } from '@nestjs/common';

export type VaccineOption = {
  id: string;
  name: string;
  laboratory: string;
  // Producto del inventario (Módulo 3); null mientras se use la lista fija.
  productId: string | null;
  // Especies a las que se aplica (por nombre); null = cualquier especie (DEF-S3-47).
  species: readonly string[] | null;
};

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

// true si la vacuna se puede aplicar a un paciente de esa especie.
export function appliesToSpecies(vaccine: Pick<VaccineOption, 'species'>, speciesName: string): boolean {
  return vaccine.species === null || vaccine.species.some((name) => normalize(name) === normalize(speciesName));
}

// Origen de las vacunas que se pueden elegir. Los servicios dependen solo de esta interfaz.
export interface VaccineCatalog {
  list(): Promise<VaccineOption[]>;
  findById(id: string): Promise<VaccineOption | null>;
}

export const VACCINE_CATALOG = Symbol('VACCINE_CATALOG');

// TEMPORAL (decisión del PO, 02/12/2026): el Módulo 3 todavía no expone sus productos.
// Cuando lo haga, se registra un adaptador del inventario con el token VACCINE_CATALOG en lugar de esta lista.
const STATIC_VACCINES: readonly VaccineOption[] = [
  { id: 'static-rabia', name: 'Rabia', laboratory: 'Zoetis', productId: null, species: null },
  { id: 'static-sextuple-canina', name: 'Séxtuple canina', laboratory: 'Zoetis', productId: null, species: ['Canino'] },
  { id: 'static-parvovirus', name: 'Parvovirus canino', laboratory: 'MSD Salud Animal', productId: null, species: ['Canino'] },
  { id: 'static-moquillo', name: 'Moquillo (distemper)', laboratory: 'MSD Salud Animal', productId: null, species: ['Canino'] },
  { id: 'static-leptospirosis', name: 'Leptospirosis', laboratory: 'Boehringer Ingelheim', productId: null, species: ['Canino'] },
  { id: 'static-triple-felina', name: 'Triple felina', laboratory: 'Boehringer Ingelheim', productId: null, species: ['Felino'] },
  { id: 'static-leucemia-felina', name: 'Leucemia felina', laboratory: 'Virbac', productId: null, species: ['Felino'] },
];

@Injectable()
export class StaticVaccineCatalog implements VaccineCatalog {
  async list(): Promise<VaccineOption[]> {
    return STATIC_VACCINES.map((vaccine) => ({ ...vaccine }));
  }

  async findById(id: string): Promise<VaccineOption | null> {
    const vaccine = STATIC_VACCINES.find((item) => item.id === id);
    return vaccine ? { ...vaccine } : null;
  }
}
