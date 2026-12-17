import type React from 'react';

/**
 * Activates a clickable non-button container (e.g. a data row or card) on Enter or Space,
 * ignoring key presses originating from nested interactive controls.
 */
export function onKeyboardActivate(action: () => void): React.KeyboardEventHandler<HTMLElement> {
  return (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  };
}
