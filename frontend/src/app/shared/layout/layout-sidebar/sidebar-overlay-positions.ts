import type { ConnectedPosition } from '@angular/cdk/overlay';

import { OVERLAY_ABOVE_CLASS } from '../../ui/connected-overlay';

export const ABOVE_ALIGN_LEFT: ConnectedPosition[] = [
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8, panelClass: OVERLAY_ABOVE_CLASS },
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
];

export const RIGHT_ALIGN_BOTTOM: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'start', overlayY: 'bottom', offsetX: 8, panelClass: OVERLAY_ABOVE_CLASS },
  { originX: 'end', originY: 'top', overlayX: 'start', overlayY: 'top', offsetX: 8 },
  { originX: 'start', originY: 'bottom', overlayX: 'end', overlayY: 'bottom', offsetX: -8, panelClass: OVERLAY_ABOVE_CLASS },
  { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top', offsetX: -8 },
];

export const BELOW_ALIGN_END: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 8 },
  { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: 8 },
];
