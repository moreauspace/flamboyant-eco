import type { MouseEvent } from 'react';

const PRESS_ON_BACKDROP = 'data-overlay-press';

/**
 * Close a modal only when the user actually clicks the dimmed backdrop.
 * Selecting text inside the dialog and releasing the mouse outside must not close it.
 */
export const overlayDismissProps = (onClose: () => void) => ({
  onMouseDown: (event: MouseEvent<HTMLElement>) => {
    event.currentTarget.setAttribute(
      PRESS_ON_BACKDROP,
      event.target === event.currentTarget ? '1' : '0'
    );
  },
  onClick: (event: MouseEvent<HTMLElement>) => {
    const startedOnBackdrop = event.currentTarget.getAttribute(PRESS_ON_BACKDROP) === '1';
    event.currentTarget.removeAttribute(PRESS_ON_BACKDROP);
    if (startedOnBackdrop && event.target === event.currentTarget) {
      onClose();
    }
  },
});
