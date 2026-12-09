// Cada error de un formulario se muestra una sola vez y donde corresponde:
// - bajo su campo, cuando se debe a un único campo;
// - como mensaje general, cuando afecta a varios campos (p. ej., un registro duplicado) o a ninguno.

export type FieldErrors = Partial<Record<string, string>>;

// Mensaje general que aún hay que mostrar: null si ese mismo texto ya está bajo algún campo.
export function generalMessage(fieldErrors: FieldErrors, message: string | null | undefined): string | null {
  if (!message) return null;
  return Object.values(fieldErrors).includes(message) ? null : message;
}

// Errores por campo para un rechazo del API: el mensaje va bajo el campo solo si el API señala exactamente
// uno de los campos del formulario; si señala varios o ninguno, se mostrará como mensaje general.
export function apiFieldErrors<F extends string>(
  fields: readonly string[],
  formFields: ReadonlySet<string>,
  message: string,
): Partial<Record<F, string>> {
  const matched = [...new Set(fields.filter((field) => formFields.has(field)))];
  return matched.length === 1 ? ({ [matched[0]]: message } as Partial<Record<F, string>>) : {};
}
