type FormValue = string | number | boolean | string[] | null;
type FormValues = Record<string, FormValue>;

export function mergeRefreshedValues(refreshed: FormValues, current: FormValues, known: readonly FormValues[]): FormValues {
  return Object.fromEntries(Object.entries(refreshed).map(([name, value]) =>
    [name, known.some(values => isSameValue(values[name], value)) ? current[name] : value]));
}

function isSameValue(first: FormValue, second: FormValue): boolean {
  return [first].flat().join('\n') === [second].flat().join('\n');
}
