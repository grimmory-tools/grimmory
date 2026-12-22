import {SortOption} from './sort.model';
import {IconType} from '../../../shared/icons/icon-selection';

export const KOBO_SHELF_NAME = 'Kobo';

export interface Shelf {
  id?: number;
  name: string;
  icon?: string | null;
  iconType?: IconType | null;
  sort?: SortOption;
  publicShelf?: boolean;
  userId?: number;
  bookCount?: number;
}
