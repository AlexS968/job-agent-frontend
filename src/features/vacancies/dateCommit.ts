type DateField = Pick<HTMLInputElement, 'addEventListener' | 'removeEventListener' | 'value' | 'disabled' | 'validity'>;

// The browser owns in-progress date segments. Only its native change event commits
// the whole value. Keep the last accepted value to suppress duplicate commit events.
export function listenForDateCommit(input: DateField, initial: string, commit: (value: string) => void) {
  let committed = initial;
  const change = () => {
    if (input.disabled || !input.validity.valid || input.value === committed) return;
    committed = input.value;
    commit(committed);
  };
  input.addEventListener('change', change);
  return () => input.removeEventListener('change', change);
}
