type FormValues = Record<string, string | number | boolean | string[] | null>;

export function mergeRefreshedValues(refreshed: FormValues, previous: FormValues, current: FormValues): FormValues {
  return Object.fromEntries(Object.entries(refreshed).map(([name, value]) => {
    const unchanged = JSON.stringify(value) === JSON.stringify(previous[name]);
    return [name, unchanged && !name.endsWith('Locked') ? current[name] : value];
  }));
}
