import { describe, expect, it } from 'vitest';
import { MENU_COPY, MENU_DOWNLOAD, MENU_PARENT, menuAction } from './menus';

describe('menuAction', () => {
  it('maps the child items to actions', () => {
    expect(menuAction(MENU_COPY)).toBe('copy');
    expect(menuAction(MENU_DOWNLOAD)).toBe('download');
  });

  it('ignores the parent and unknown ids', () => {
    expect(menuAction(MENU_PARENT)).toBeUndefined();
    expect(menuAction(42)).toBeUndefined();
  });
});
