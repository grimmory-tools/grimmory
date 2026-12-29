import { MetadataProviderSpecificFields } from '../model/app-settings.model';
import { METADATA_PROVIDER_FIELDS } from './metadata-fields';

export type FieldType = 'string' | 'number' | 'array' | 'textarea' | 'boolean';

export interface MetadataFieldConfig {
  label?: string;
  labelKey?: string;
  controlName: string;
  lockedKey: string;
  fetchedKey: string;
  type: FieldType;
  providerKey?: keyof MetadataProviderSpecificFields;
}

export const GENERIC_METADATA_FIELDS: MetadataFieldConfig[] = [
  { label: 'Title', controlName: 'title', lockedKey: 'titleLocked', fetchedKey: 'title', type: 'string' },
  { label: 'Subtitle', controlName: 'subtitle', lockedKey: 'subtitleLocked', fetchedKey: 'subtitle', type: 'string' },
  { label: 'Publisher', controlName: 'publisher', lockedKey: 'publisherLocked', fetchedKey: 'publisher', type: 'string' },
  { label: 'Published', controlName: 'publishedDate', lockedKey: 'publishedDateLocked', fetchedKey: 'publishedDate', type: 'string' },
  { label: 'Authors', controlName: 'authors', lockedKey: 'authorsLocked', fetchedKey: 'authors', type: 'array' },
  { label: 'Genres', controlName: 'categories', lockedKey: 'categoriesLocked', fetchedKey: 'categories', type: 'array' },
  { label: 'Moods', controlName: 'moods', lockedKey: 'moodsLocked', fetchedKey: 'moods', type: 'array' },
  { label: 'Tags', controlName: 'tags', lockedKey: 'tagsLocked', fetchedKey: 'tags', type: 'array' },
  { label: 'Description', controlName: 'description', lockedKey: 'descriptionLocked', fetchedKey: 'description', type: 'textarea' },
  { label: 'Series', controlName: 'seriesName', lockedKey: 'seriesNameLocked', fetchedKey: 'seriesName', type: 'string' },
  { label: 'Book #', controlName: 'seriesNumber', lockedKey: 'seriesNumberLocked', fetchedKey: 'seriesNumber', type: 'number' },
  { label: 'Total Books', controlName: 'seriesTotal', lockedKey: 'seriesTotalLocked', fetchedKey: 'seriesTotal', type: 'number' },
  { label: 'Language', controlName: 'language', lockedKey: 'languageLocked', fetchedKey: 'language', type: 'string' },
  { label: 'ISBN-10', controlName: 'isbn10', lockedKey: 'isbn10Locked', fetchedKey: 'isbn10', type: 'string' },
  { label: 'ISBN-13', controlName: 'isbn13', lockedKey: 'isbn13Locked', fetchedKey: 'isbn13', type: 'string' },
  { label: 'Pages', controlName: 'pageCount', lockedKey: 'pageCountLocked', fetchedKey: 'pageCount', type: 'number' },
];

export const ALL_METADATA_FIELDS: MetadataFieldConfig[] = [
  ...GENERIC_METADATA_FIELDS,
  ...METADATA_PROVIDER_FIELDS.map((field): MetadataFieldConfig => ({
    labelKey: field.labelKey,
    controlName: field.name,
    lockedKey: field.lockName,
    fetchedKey: field.name,
    type: field.kind === 'number' ? 'number' : 'string',
    providerKey: field.name,
  })),
];

export const TOP_FIELD_NAMES = ['title', 'subtitle', 'publisher', 'publishedDate'];
export const ARRAY_FIELD_NAMES = ['authors', 'categories', 'moods', 'tags'];
export const TEXTAREA_FIELD_NAMES = ['description'];

export function getArrayFields(): MetadataFieldConfig[] {
  return GENERIC_METADATA_FIELDS.filter(f => f.type === 'array');
}

export function getTextareaFields(): MetadataFieldConfig[] {
  return GENERIC_METADATA_FIELDS.filter(f => f.type === 'textarea');
}

export function getBottomFields(fields: MetadataFieldConfig[], enabledProviderFields?: MetadataProviderSpecificFields | null): MetadataFieldConfig[] {
  const bottomFields = fields.filter(f =>
    !TOP_FIELD_NAMES.includes(f.controlName) &&
    !ARRAY_FIELD_NAMES.includes(f.controlName) &&
    !TEXTAREA_FIELD_NAMES.includes(f.controlName)
  );

  if (enabledProviderFields) {
    return bottomFields.filter(field =>
      !field.providerKey || enabledProviderFields[field.providerKey]
    );
  }

  return bottomFields;
}
