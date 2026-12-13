import { useId, useMemo, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import type { CatalogItem } from '../types';
import './brand-search-select.css';

type Props = {
  value: string;
  options: CatalogItem[];
  error?: string;
  disabled?: boolean;
  onChange: (id: string) => void;
};

function normalizeForSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
}

export function BrandSearchSelect({ value, options, error, disabled = false, onChange }: Props) {
  const inputId = useId();
  const listId = useId();
  const selected = options.find((option) => option.id === value);
  const [query, setQuery] = useState(() => selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const results = useMemo(() => {
    const search = normalizeForSearch(query.trim());
    return search
      ? options.filter((option) => normalizeForSearch(option.name).includes(search))
      : options;
  }, [options, query]);

  function selectOption(option: CatalogItem) {
    onChange(option.id);
    setQuery(option.name);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => results.length === 0 ? -1 : Math.min(index + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => results.length === 0 ? -1 : Math.max(index < 0 ? results.length - 1 : index - 1, 0));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const option = results[activeIndex] ?? (activeIndex < 0 ? results[0] : undefined);
      if (option) selectOption(option);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div className="field catalog-brand-field" onBlur={handleBlur}>
      <label htmlFor={inputId}>Marca <b>*</b></label>
      <div className="catalog-brand-search">
        <input
          id={inputId}
          type="text"
          role="combobox"
          autoComplete="off"
          value={query}
          disabled={disabled}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined}
          aria-invalid={Boolean(error)}
          onFocus={() => {
            setOpen(true);
            setActiveIndex(results.length > 0 ? 0 : -1);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActiveIndex(0);
            // A typed search is not a saved reference. The user must select a real brand.
            onChange('');
          }}
          onKeyDown={handleKeyDown}
        />
        {open && (
          <div className="catalog-brand-search__popup">
            {results.length > 0 ? (
              <ul id={listId} role="listbox" aria-label="Marcas">
                {results.map((option, index) => (
                  <li
                    id={`${listId}-option-${index}`}
                    key={option.id}
                    role="option"
                    aria-selected={option.id === value}
                    className={index === activeIndex ? 'catalog-brand-search__option is-active' : 'catalog-brand-search__option'}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectOption(option)}
                  >
                    {option.name}
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">No se encontraron marcas</p>
            )}
          </div>
        )}
      </div>
      {error && <small className="field-error" role="alert">{error}</small>}
    </div>
  );
}
